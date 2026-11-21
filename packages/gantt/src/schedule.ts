import { toCsv } from '@aurum-grid/core';


/** Math.min / Math.max over a list of any length (spreading a long list overflows the call stack). */
function minOf(xs: Iterable<number>): number {
  let m = Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x < m) m = x;
  }
  return m;
}
function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x > m) m = x;
  }
  return m;
}
/* Scheduling engine (pure, unit-tested). Dates are ISO YYYY-MM-DD, end-inclusive, UTC. */

export interface GanttTask {
  id: string;
  name: string;
  start: string;
  end: string;
  /** 0–100 */
  progress: number;
  /** Finish-to-start predecessors */
  dependencies?: string[];
  parent?: string;
  assignee?: string;
  milestone?: boolean;
}

const DAY = 86_400_000;

export function toTime(d: string): number {
  const t = Date.parse(`${d}T00:00:00Z`);
  if (Number.isNaN(t)) throw new Error(`Invalid date "${d}"`);
  return t;
}

export function toIso(t: number): string {
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export function addDays(d: string, n: number): string {
  return toIso(toTime(d) + n * DAY);
}

export function diffDays(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY);
}

export function duration(t: Pick<GanttTask, 'start' | 'end'>): number {
  return diffDays(t.start, t.end) + 1;
}

export interface ValidationIssue {
  taskId: string;
  message: string;
}

export function validateTasks(tasks: GanttTask[]): ValidationIssue[] {
  const ids = new Set(tasks.map((t) => t.id));
  const issues: ValidationIssue[] = [];
  for (const t of tasks) {
    try {
      if (toTime(t.end) < toTime(t.start)) issues.push({ taskId: t.id, message: 'End date is before start date' });
    } catch (e) {
      issues.push({ taskId: t.id, message: (e as Error).message });
    }
    for (const d of t.dependencies ?? []) {
      if (!ids.has(d)) issues.push({ taskId: t.id, message: `Unknown dependency "${d}"` });
      if (d === t.id) issues.push({ taskId: t.id, message: 'Task depends on itself' });
    }
    if (t.parent && !ids.has(t.parent)) issues.push({ taskId: t.id, message: `Unknown parent "${t.parent}"` });
  }
  const cycle = findCycle(tasks);
  if (cycle) issues.push({ taskId: cycle[0], message: `Dependency cycle: ${cycle.join(' → ')}` });
  return issues;
}

export function findCycle(tasks: GanttTask[]): string[] | null {
  const map = new Map(tasks.map((t) => [t.id, t]));
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 1);
    stack.push(id);
    for (const d of map.get(id)?.dependencies ?? []) {
      if (!map.has(d)) continue;
      const c = visit(d);
      if (c) return c;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const t of tasks) {
    const c = visit(t.id);
    if (c) return c;
  }
  return null;
}

/** Topological order (predecessors first). Throws on cycles. */
export function topoOrder(tasks: GanttTask[]): GanttTask[] {
  if (findCycle(tasks)) throw new Error('Dependency cycle');
  const map = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set<string>();
  const out: GanttTask[] = [];
  const visit = (t: GanttTask) => {
    if (done.has(t.id)) return;
    done.add(t.id);
    for (const d of t.dependencies ?? []) {
      const p = map.get(d);
      if (p) visit(p);
    }
    out.push(t);
  };
  tasks.forEach(visit);
  return out;
}

/**
 * Push successors so each task starts the day after all predecessors end,
 * preserving durations. Never pulls tasks earlier. Returns moved ids.
 */
export function autoSchedule(tasks: GanttTask[]): { tasks: GanttTask[]; moved: string[] } {
  const copy = tasks.map((t) => ({ ...t, dependencies: t.dependencies ? [...t.dependencies] : undefined }));
  const map = new Map(copy.map((t) => [t.id, t]));
  const moved: string[] = [];
  for (const t of topoOrder(copy)) {
    let earliest: string | null = null;
    for (const d of t.dependencies ?? []) {
      const p = map.get(d);
      if (!p) continue;
      const next = addDays(p.end, 1);
      if (!earliest || toTime(next) > toTime(earliest)) earliest = next;
    }
    if (earliest && toTime(t.start) < toTime(earliest)) {
      const dur = duration(t);
      t.start = earliest;
      t.end = addDays(earliest, dur - 1);
      moved.push(t.id);
    }
  }
  return { tasks: rollupParents(copy), moved };
}

/** Parent tasks span their children; progress is duration-weighted. */
export function rollupParents(tasks: GanttTask[]): GanttTask[] {
  const children = new Map<string, GanttTask[]>();
  for (const t of tasks) if (t.parent) {
    let arr = children.get(t.parent);
    if (!arr) children.set(t.parent, (arr = []));
    arr.push(t);
  }
  const map = new Map(tasks.map((t) => [t.id, t]));
  const visit = (id: string): GanttTask => {
    const t = map.get(id)!;
    const kids = children.get(id);
    if (!kids?.length) return t;
    const rolled = kids.map((k) => visit(k.id));
    t.start = toIso(minOf(rolled.map((k) => toTime(k.start))));
    t.end = toIso(maxOf(rolled.map((k) => toTime(k.end))));
    const totalDur = rolled.reduce((s, k) => s + duration(k), 0);
    t.progress = Math.round(rolled.reduce((s, k) => s + k.progress * duration(k), 0) / Math.max(1, totalDur));
    return t;
  };
  for (const t of tasks) if (!t.parent) visit(t.id);
  return tasks;
}

/** Longest chain (by finish date) through finish-to-start dependencies. */
export function criticalPath(tasks: GanttTask[]): string[] {
  if (findCycle(tasks)) return [];
  const leaves = tasks.filter((t) => !tasks.some((o) => o.parent === t.id));
  const map = new Map(leaves.map((t) => [t.id, t]));
  const memo = new Map<string, { len: number; path: string[] }>();
  const best = (t: GanttTask): { len: number; path: string[] } => {
    const hit = memo.get(t.id);
    if (hit) return hit;
    let res = { len: duration(t), path: [t.id] };
    for (const d of t.dependencies ?? []) {
      const p = map.get(d);
      if (!p) continue;
      const b = best(p);
      const len = b.len + duration(t) + Math.max(0, diffDays(p.end, t.start) - 1);
      if (len > res.len) res = { len, path: [...b.path, t.id] };
    }
    memo.set(t.id, res);
    return res;
  };
  let winner = { len: 0, path: [] as string[] };
  for (const t of leaves) {
    const b = best(t);
    if (b.len > winner.len || (b.len === winner.len && b.path.length > winner.path.length)) winner = b;
  }
  return winner.path;
}

export function moveTask(tasks: GanttTask[], id: string, days: number): { tasks: GanttTask[]; moved: string[] } {
  const next = tasks.map((t) => (t.id === id || isDescendant(tasks, t.id, id) ? { ...t, start: addDays(t.start, days), end: addDays(t.end, days) } : { ...t }));
  return autoSchedule(next);
}

export function resizeTask(tasks: GanttTask[], id: string, newEnd: string): { tasks: GanttTask[]; moved: string[] } {
  const next = tasks.map((t) => {
    if (t.id !== id) return { ...t };
    const end = toTime(newEnd) < toTime(t.start) ? t.start : newEnd;
    return { ...t, end };
  });
  return autoSchedule(next);
}

export function isDescendant(tasks: GanttTask[], id: string, ancestor: string): boolean {
  const map = new Map(tasks.map((t) => [t.id, t]));
  let cur = map.get(id)?.parent;
  while (cur) {
    if (cur === ancestor) return true;
    cur = map.get(cur)?.parent;
  }
  return false;
}

export function pathOf(tasks: GanttTask[], id: string): string[] {
  const map = new Map(tasks.map((t) => [t.id, t]));
  const out: string[] = [];
  let cur: GanttTask | undefined = map.get(id);
  const guard = new Set<string>();
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id);
    out.unshift(cur.id);
    cur = cur.parent ? map.get(cur.parent) : undefined;
  }
  return out;
}

export function tasksToCsv(tasks: GanttTask[]): string {
  const rows = [['ID', 'Name', 'Start', 'End', 'Duration (days)', 'Progress %', 'Depends on', 'Parent', 'Assignee']];
  for (const t of tasks) rows.push([t.id, t.name, t.start, t.end, String(duration(t)), String(t.progress), (t.dependencies ?? []).join(' '), t.parent ?? '', t.assignee ?? '']);
  // toCsv quotes as needed and neutralises spreadsheet formulas, even inside quoted cells
  return toCsv(rows);
}
