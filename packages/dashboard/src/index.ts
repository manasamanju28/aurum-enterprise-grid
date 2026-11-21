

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
/* Aurum Grid Dashboard — framework-agnostic engines (layout, query, KPI, cross-filter, state). */

export type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ *
 * Layout engine (12-column grid, vertical compaction)
 * ------------------------------------------------------------------ */

export interface LayoutItem {
  i: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minW?: number;
  minH?: number;
  maxW?: number;
  maxH?: number;
  static?: boolean;
}

export const DEFAULT_COLS = 12;

export function collides(a: LayoutItem, b: LayoutItem): boolean {
  if (a.i === b.i) return false;
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

const clone = (l: LayoutItem[]) => l.map((it) => ({ ...it }));

export function constrain(item: LayoutItem, cols = DEFAULT_COLS): LayoutItem {
  const w = Math.max(item.minW ?? 1, Math.min(item.maxW ?? cols, item.w, cols));
  const h = Math.max(item.minH ?? 1, Math.min(item.maxH ?? 1000, item.h));
  return { ...item, w, h, x: Math.max(0, Math.min(item.x, cols - w)), y: Math.max(0, item.y) };
}

/** Deterministic vertical compaction: items float up as far as possible (static items stay). */
export function compact(layout: LayoutItem[], cols = DEFAULT_COLS): LayoutItem[] {
  const sorted = clone(layout).map((it) => constrain(it, cols)).sort((a, b) => a.y - b.y || a.x - b.x || a.i.localeCompare(b.i));
  const placed: LayoutItem[] = sorted.filter((it) => it.static);
  for (const it of sorted) {
    if (it.static) continue;
    it.y = Math.min(it.y, placed.reduce((m, p) => Math.max(m, p.y + p.h), 0));
    while (it.y > 0 && !placed.some((p) => collides({ ...it, y: it.y - 1 }, p))) it.y--;
    while (placed.some((p) => collides(it, p))) it.y++;
    placed.push(it);
  }
  const order = new Map(layout.map((it, i) => [it.i, i]));
  return placed.sort((a, b) => (order.get(a.i) ?? 0) - (order.get(b.i) ?? 0));
}

/**
 * Move an item, pushing colliding items down. The moved item keeps its target
 * position (it is treated as fixed while everything else is compacted around it).
 */
export function moveItem(layout: LayoutItem[], id: string, x: number, y: number, cols = DEFAULT_COLS): LayoutItem[] {
  const l = clone(layout);
  const item = l.find((it) => it.i === id);
  if (!item || item.static) return compact(l, cols);
  Object.assign(item, constrain({ ...item, x, y }, cols));
  const push = (moving: LayoutItem) => {
    for (const other of l) {
      if (other === moving || other.static || !collides(moving, other)) continue;
      other.y = moving.y + moving.h;
      push(other);
    }
  };
  push(item);
  const wasStatic = item.static;
  item.static = true;
  const out = compact(l, cols);
  const moved = out.find((it) => it.i === id)!;
  if (!wasStatic) delete moved.static;
  return out;
}

export function resizeItem(layout: LayoutItem[], id: string, w: number, h: number, cols = DEFAULT_COLS): LayoutItem[] {
  const l = clone(layout);
  const item = l.find((it) => it.i === id);
  if (!item || item.static) return l;
  Object.assign(item, constrain({ ...item, w, h }, cols));
  const push = (moving: LayoutItem) => {
    for (const other of l) {
      if (other === moving || other.static || !collides(moving, other)) continue;
      other.y = moving.y + moving.h;
      push(other);
    }
  };
  push(item);
  return compact(l, cols);
}

/** First free position for a new w×h item (scanning rows top to bottom). */
export function findFreeSpot(layout: LayoutItem[], w: number, h: number, cols = DEFAULT_COLS): { x: number; y: number } {
  const ww = Math.min(w, cols);
  for (let y = 0; y < 1000; y++) {
    for (let x = 0; x <= cols - ww; x++) {
      const probe = { i: '__probe__', x, y, w: ww, h };
      if (!layout.some((it) => collides(probe, it))) return { x, y };
    }
  }
  return { x: 0, y: layout.reduce((m, it) => Math.max(m, it.y + it.h), 0) };
}

export function addItem(layout: LayoutItem[], item: Omit<LayoutItem, 'x' | 'y'> & Partial<Pick<LayoutItem, 'x' | 'y'>>, cols = DEFAULT_COLS): LayoutItem[] {
  const spot = item.x != null && item.y != null ? { x: item.x, y: item.y } : findFreeSpot(layout, item.w, item.h, cols);
  return compact([...clone(layout), constrain({ ...item, ...spot } as LayoutItem, cols)], cols);
}

/** Responsive stacking: single column in reading order. */
export function stackLayout(layout: LayoutItem[], cols = 1): LayoutItem[] {
  let y = 0;
  return clone(layout)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((it) => {
      const out = { ...it, x: 0, w: cols, y };
      y += it.h;
      return out;
    });
}

export function layoutHeight(layout: LayoutItem[]): number {
  return layout.reduce((m, it) => Math.max(m, it.y + it.h), 0);
}

/* ------------------------------------------------------------------ *
 * Query engine
 * ------------------------------------------------------------------ */

export type FilterOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'in' | 'contains' | 'between';
export type Agg = 'sum' | 'avg' | 'count' | 'min' | 'max' | 'distinct';

export interface QueryFilter {
  field: string;
  op: FilterOp;
  value: unknown;
}

export interface Query {
  filters?: QueryFilter[];
  groupBy?: string[];
  measures?: Array<{ field: string; agg: Agg; as?: string }>;
  sort?: Array<{ field: string; dir: 'asc' | 'desc' }>;
  limit?: number;
}

export function matchFilter(row: Row, f: QueryFilter): boolean {
  const v = row[f.field];
  switch (f.op) {
    case '=': return v === f.value || String(v) === String(f.value);
    case '!=': return String(v) !== String(f.value);
    case '>': return Number(v) > Number(f.value);
    case '>=': return Number(v) >= Number(f.value);
    case '<': return Number(v) < Number(f.value);
    case '<=': return Number(v) <= Number(f.value);
    case 'in': return Array.isArray(f.value) && f.value.map(String).includes(String(v));
    case 'contains': return String(v ?? '').toLowerCase().includes(String(f.value ?? '').toLowerCase());
    case 'between': {
      const [a, b] = f.value as [number, number];
      return Number(v) >= a && Number(v) <= b;
    }
  }
}

export function runQuery(rows: Row[], q: Query): Row[] {
  let data = q.filters?.length ? rows.filter((r) => q.filters!.every((f) => matchFilter(r, f))) : rows.slice();
  if (q.groupBy?.length || q.measures?.length) {
    const groups = new Map<string, Row[]>();
    const by = q.groupBy ?? [];
    for (const r of data) {
      const key = by.map((g) => String(r[g] ?? '(Blank)')).join('\u0001');
      let arr = groups.get(key);
      if (!arr) groups.set(key, (arr = []));
      arr.push(r);
    }
    data = [...groups.values()].map((list) => {
      const out: Row = {};
      for (const g of by) out[g] = list[0][g] ?? '(Blank)';
      for (const m of q.measures ?? []) {
        const name = m.as ?? (m.agg === 'count' ? 'count' : `${m.agg}_${m.field}`);
        const nums = list.map((r) => Number(r[m.field])).filter(Number.isFinite);
        out[name] =
          m.agg === 'count' ? list.length
            : m.agg === 'distinct' ? new Set(list.map((r) => String(r[m.field]))).size
              : m.agg === 'avg' ? (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null)
                : m.agg === 'min' ? (nums.length ? minOf(nums) : null)
                  : m.agg === 'max' ? (nums.length ? maxOf(nums) : null)
                    : nums.reduce((a, b) => a + b, 0);
      }
      return out;
    });
  }
  if (q.sort?.length) {
    data.sort((a, b) => {
      for (const s of q.sort!) {
        const x = a[s.field];
        const y = b[s.field];
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true });
        if (c) return s.dir === 'desc' ? -c : c;
      }
      return 0;
    });
  }
  return q.limit ? data.slice(0, q.limit) : data;
}

/* ------------------------------------------------------------------ *
 * KPI formatting
 * ------------------------------------------------------------------ */

export type KpiFormat = 'number' | 'compact' | 'currency' | 'percent';

export function formatKpi(value: number | null | undefined, format: KpiFormat = 'number', opts: { currency?: string; decimals?: number; locale?: string } = {}): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const locale = opts.locale;
  switch (format) {
    case 'compact':
      return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: opts.decimals ?? 1 }).format(value);
    case 'currency':
      return new Intl.NumberFormat(locale, { style: 'currency', currency: opts.currency ?? 'USD', notation: Math.abs(value) >= 1e6 ? 'compact' : 'standard', maximumFractionDigits: opts.decimals ?? (Math.abs(value) >= 1e6 ? 1 : 0) }).format(value);
    case 'percent':
      return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: opts.decimals ?? 1 }).format(value);
    default:
      return new Intl.NumberFormat(locale, { maximumFractionDigits: opts.decimals ?? 2 }).format(value);
  }
}

export interface KpiDelta {
  abs: number;
  pct: number | null;
  direction: 'up' | 'down' | 'flat';
  label: string;
}

export function kpiDelta(current: number, previous: number | null | undefined): KpiDelta | null {
  if (previous == null || !Number.isFinite(previous) || !Number.isFinite(current)) return null;
  const abs = current - previous;
  const pct = previous === 0 ? null : abs / Math.abs(previous);
  const direction = Math.abs(abs) < 1e-9 ? 'flat' : abs > 0 ? 'up' : 'down';
  const arrow = direction === 'up' ? '▲' : direction === 'down' ? '▼' : '■';
  const label = `${arrow} ${pct == null ? formatKpi(abs, 'compact') : formatKpi(Math.abs(pct), 'percent')}`;
  return { abs, pct, direction, label };
}

/* ------------------------------------------------------------------ *
 * Cross-filtering
 * ------------------------------------------------------------------ */

export interface CrossFilter {
  field: string;
  values: string[];
  source?: string;
}

export class CrossFilterState {
  private filters = new Map<string, CrossFilter>();
  private listeners = new Set<(f: CrossFilter[]) => void>();

  constructor(initial: CrossFilter[] = []) {
    for (const f of initial) if (f.values.length) this.filters.set(f.field, { ...f, values: [...f.values] });
  }

  list(): CrossFilter[] {
    return [...this.filters.values()].map((f) => ({ ...f, values: [...f.values] }));
  }

  /** Toggle a value; with `multi` false the field is set to just this value (or cleared if it was the only one). */
  toggle(field: string, value: string, source?: string, multi = false): void {
    const cur = this.filters.get(field);
    let values = cur ? [...cur.values] : [];
    if (values.includes(value)) values = values.filter((v) => v !== value);
    else values = multi ? [...values, value] : [value];
    if (values.length) this.filters.set(field, { field, values, source });
    else this.filters.delete(field);
    this.emit();
  }

  set(field: string, values: string[], source?: string): void {
    if (values.length) this.filters.set(field, { field, values: [...values], source });
    else this.filters.delete(field);
    this.emit();
  }

  remove(field: string, value?: string): void {
    const cur = this.filters.get(field);
    if (!cur) return;
    if (value == null) this.filters.delete(field);
    else {
      const values = cur.values.filter((v) => v !== value);
      if (values.length) this.filters.set(field, { ...cur, values });
      else this.filters.delete(field);
    }
    this.emit();
  }

  clear(): void {
    if (!this.filters.size) return;
    this.filters.clear();
    this.emit();
  }

  /** Rows passing all filters. `exceptSource` skips filters a widget created itself (so it keeps its context). */
  apply<T extends Row>(rows: T[], exceptSource?: string): T[] {
    const active = [...this.filters.values()].filter((f) => !exceptSource || f.source !== exceptSource);
    if (!active.length) return rows;
    return rows.filter((r) => active.every((f) => f.values.includes(String(r[f.field] ?? '(Blank)'))));
  }

  selectedFor(field: string): string[] {
    return this.filters.get(field)?.values ?? [];
  }

  subscribe(fn: (f: CrossFilter[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const l = this.list();
    this.listeners.forEach((fn) => fn(l));
  }
}

/* ------------------------------------------------------------------ *
 * Dashboard state (save / restore)
 * ------------------------------------------------------------------ */

export type WidgetType = 'kpi' | 'chart' | 'grid' | 'text' | 'insights' | 'explorer';

export interface WidgetConfig {
  id: string;
  type: WidgetType;
  title: string;
  /** Widget-specific settings (chart type, measure, dimension, etc.) */
  props?: Record<string, unknown>;
}

export interface DashboardState {
  version: 1;
  layout: LayoutItem[];
  widgets: WidgetConfig[];
  filters: CrossFilter[];
  globalFilters?: Record<string, string>;
}

export function serializeDashboard(state: DashboardState): string {
  return JSON.stringify(state);
}

/** Parse and validate persisted state; returns null for anything malformed. */
export function parseDashboard(json: string): DashboardState | null {
  try {
    const s = JSON.parse(json);
    if (!s || s.version !== 1 || !Array.isArray(s.layout) || !Array.isArray(s.widgets) || !Array.isArray(s.filters)) return null;
    const ids = new Set<string>();
    for (const w of s.widgets) {
      if (typeof w?.id !== 'string' || typeof w?.title !== 'string' || !['kpi', 'chart', 'grid', 'text', 'insights', 'explorer'].includes(w.type)) return null;
      ids.add(w.id);
    }
    const layout = (s.layout as LayoutItem[]).filter((l) => ids.has(l.i) && [l.x, l.y, l.w, l.h].every((n) => Number.isFinite(n)));
    const filters = (s.filters as CrossFilter[]).filter((f) => typeof f?.field === 'string' && Array.isArray(f.values));
    return { version: 1, layout: compact(layout), widgets: s.widgets, filters, globalFilters: s.globalFilters ?? {} };
  } catch {
    return null;
  }
}
export * from './studio.js';
