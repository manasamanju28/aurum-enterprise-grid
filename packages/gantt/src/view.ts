import { createGrid, h, downloadText, ModuleRegistry, type Grid, type RowNode, type ThemeTokens } from '@aurum-grid/core';
import { RowGroupingModule, LicenseModule } from '@aurum-grid/enterprise';
import {
  type GanttTask, addDays, diffDays, duration, toTime, toIso, autoSchedule, moveTask, resizeTask, pathOf, criticalPath,
  validateTasks, tasksToCsv,
} from './schedule.js';

/** CSS.escape where the browser has it; otherwise escape the characters that end a quoted attribute value. */
const cssEscape = (s: string): string => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/["\\\n]/g, '\\$&'));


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

export type GanttZoom = 'day' | 'week' | 'month';

export interface GanttOptions {
  tasks: GanttTask[];
  zoom?: GanttZoom;
  theme?: string | Partial<ThemeTokens>;
  /** Called after any user change, with the full (auto-scheduled) task list. */
  onTasksChange?: (tasks: GanttTask[], info: { changed: string; moved: string[] }) => void;
  onSelect?: (task: GanttTask | null) => void;
  showCriticalPath?: boolean;
  /** Fixed "today" for deterministic demos/tests (ISO date). */
  today?: string;
  readOnly?: boolean;
}

const PX_PER_DAY: Record<GanttZoom, number> = { day: 34, week: 14, month: 4.2 };

export interface GanttApi {
  grid: Grid<GanttTask>;
  getTasks(): GanttTask[];
  setTasks(tasks: GanttTask[]): void;
  setZoom(z: GanttZoom): void;
  getZoom(): GanttZoom;
  setShowCriticalPath(on: boolean): void;
  selectTask(id: string | null): void;
  scrollToDate(date: string): void;
  exportCsv(fileName?: string): string;
  getIssues(): ReturnType<typeof validateTasks>;
  destroy(): void;
}

export function createGantt(container: HTMLElement, opts: GanttOptions): GanttApi {
  let tasks = autoSchedule(opts.tasks).tasks;
  let zoom: GanttZoom = opts.zoom ?? 'week';
  let showCritical = opts.showCriticalPath ?? true;
  let selected: string | null = null;
  let destroyed = false;
  const today = opts.today ?? toIso(Date.now());

  const root = h('div', { class: 'agg-root' });
  const gridHost = h('div', { class: 'agg-grid' });
  const splitter = h('div', { class: 'agg-splitter', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Resize task list', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '40' });
  const syncSplit = () => {
    const total = root.clientWidth || 1;
    splitter.setAttribute('aria-valuenow', String(Math.round(((gridHost.getBoundingClientRect().width || 0) / total) * 100)));
  };
  const timeline = h('div', { class: 'agg-timeline', role: 'region', 'aria-label': 'Timeline', tabindex: '-1' });
  const tHeader = h('div', { class: 'agg-t-header', 'aria-hidden': 'true' });
  const tBody = h('div', { class: 'agg-t-body', role: 'list', 'aria-label': 'Task bars' });
  const svgNs = 'http://www.w3.org/2000/svg';
  const links = document.createElementNS(svgNs, 'svg');
  links.setAttribute('class', 'agg-links');
  links.setAttribute('aria-hidden', 'true');
  tBody.append(links);
  timeline.append(tHeader, tBody);
  root.append(gridHost, splitter, timeline);
  container.append(root);

  const byId = () => new Map(tasks.map((t) => [t.id, t]));

  const commit = (next: GanttTask[], changed: string, moved: string[]) => {
    tasks = next;
    grid.setRowData(tasks.map((t) => ({ ...t })));
    opts.onTasksChange?.(tasks.map((t) => ({ ...t })), { changed, moved });
    if (moved.length) grid.announce(`${moved.length} dependent task${moved.length === 1 ? '' : 's'} rescheduled`);
  };

  // The task list is tree data (an Enterprise row feature), and Gantt is licensed with Enterprise.
  for (const m of [LicenseModule, RowGroupingModule]) if (!ModuleRegistry.isRegistered(m.name)) ModuleRegistry.register(m);
  const grid = createGrid<GanttTask>(gridHost, {
    theme: opts.theme,
    treeData: true,
    groupDefaultExpanded: -1,
    getDataPath: (d) => pathOf(tasks, d.id),
    getRowId: ({ data }) => data.id,
    rowSelection: 'single',
    ariaLabel: 'Tasks',
    autoGroupColumnDef: { headerName: 'Task', width: 220, minWidth: 160, valueFormatter: (p) => (p.data as GanttTask | undefined)?.name ?? String(p.value ?? '') },
    defaultColDef: { sortable: false, enableRowGroup: false },
    columnDefs: [
      { field: 'start', headerName: 'Start', width: 120, editable: !opts.readOnly, cellEditor: 'date', validator: (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? null : 'Use YYYY-MM-DD') },
      { field: 'end', headerName: 'End', width: 120, editable: !opts.readOnly, cellEditor: 'date', validator: (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? null : 'Use YYYY-MM-DD') },
      { colId: 'days', headerName: 'Days', width: 70, type: 'numericColumn', valueGetter: (p) => (p.data ? duration(p.data) : null) },
      { field: 'progress', headerName: '%', width: 70, type: 'numericColumn', editable: !opts.readOnly, validator: (v) => (typeof v === 'number' && v >= 0 && v <= 100 ? null : '0–100') },
      { field: 'assignee', headerName: 'Owner', width: 110, editable: !opts.readOnly },
      {
        colId: 'deps', headerName: 'Depends on', width: 120, editable: !opts.readOnly,
        valueGetter: (p) => (p.data?.dependencies ?? []).join(', '),
        valueSetter: (p) => {
          const ids = String(p.newValue ?? '').split(/[\s,]+/).filter(Boolean);
          const proposal = tasks.map((t) => (t.id === p.data!.id ? { ...t, dependencies: ids } : t));
          const issues = validateTasks(proposal).filter((i) => i.taskId === p.data!.id || i.message.startsWith('Dependency cycle'));
          if (issues.length) {
            grid.announce(issues[0].message);
            return false;
          }
          p.data!.dependencies = ids;
          return true;
        },
      },
    ],
    rowData: tasks.map((t) => ({ ...t })),
    onCellValueChanged: (e) => {
      const data = e.data as GanttTask;
      const next = tasks.map((t) => (t.id === data.id ? { ...t, start: data.start, end: data.end, progress: data.progress, assignee: data.assignee, dependencies: data.dependencies } : t));
      const fixed = next.map((t) => (toTime(t.end) < toTime(t.start) ? { ...t, end: t.start } : t));
      const res = autoSchedule(fixed);
      commit(res.tasks, data.id, res.moved);
    },
    onSelectionChanged: () => {
      const n = grid.getSelectedNodes()[0];
      selected = n?.data?.id ?? null;
      renderBars();
      opts.onSelect?.(selected ? byId().get(selected) ?? null : null);
    },
  });

  // scroll sync
  let syncing = false;
  const offScroll = grid.addEventListener('bodyScroll', () => {
    if (syncing) return;
    syncing = true;
    timeline.scrollTop = grid.eViewport.scrollTop;
    requestAnimationFrame(() => (syncing = false));
  });
  const onTimelineScroll = () => {
    if (syncing) return;
    syncing = true;
    grid.eViewport.scrollTop = timeline.scrollTop;
    requestAnimationFrame(() => (syncing = false));
  };
  timeline.addEventListener('scroll', onTimelineScroll);
  const offModel = grid.addEventListener('modelUpdated', () => queueRender());
  const offTheme = grid.addEventListener('themeChanged', () => queueRender());

  // splitter
  const onSplit = (e: PointerEvent) => {
    const startX = e.clientX;
    const startW = gridHost.getBoundingClientRect().width;
    const move = (ev: PointerEvent) => { gridHost.style.flexBasis = `${Math.max(240, Math.min(root.clientWidth - 200, startW + ev.clientX - startX))}px`; syncSplit(); };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  splitter.addEventListener('pointerdown', onSplit);
  splitter.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const w = gridHost.getBoundingClientRect().width || 500;
    gridHost.style.flexBasis = `${Math.max(240, w + (e.key === 'ArrowRight' ? 32 : -32))}px`;
    syncSplit();
  });

  let raf: number | null = null;
  const queueRender = () => {
    if (raf != null || destroyed) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      renderAll();
    });
  };

  const range = () => {
    const starts = tasks.map((t) => toTime(t.start));
    const ends = tasks.map((t) => toTime(t.end));
    const pad = zoom === 'month' ? 30 : zoom === 'week' ? 10 : 3;
    const min = starts.length ? Math.min(minOf(starts), toTime(today)) : toTime(today);
    const max = ends.length ? Math.max(maxOf(ends), toTime(today)) : toTime(today);
    let from = addDays(toIso(min), -pad);
    if (zoom !== 'day') {
      const d = new Date(toTime(from));
      from = zoom === 'month' ? toIso(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)) : addDays(from, -((d.getUTCDay() + 6) % 7));
    }
    return { from, to: addDays(toIso(max), pad) };
  };

  const renderAll = () => {
    renderHeader();
    renderBars();
  };

  const renderHeader = () => {
    const { from, to } = range();
    const ppd = PX_PER_DAY[zoom];
    const days = diffDays(from, to) + 1;
    const width = Math.ceil(days * ppd);
    const theme = grid.getTheme();
    const hh = theme.headerHeight;
    tHeader.style.height = `${hh}px`;
    tHeader.style.width = `${width}px`;
    tBody.style.width = `${width}px`;
    const top = h('div', { class: 'agg-t-row agg-t-row-top', style: `height:${Math.round(hh / 2)}px` });
    const bottom = h('div', { class: 'agg-t-row', style: `height:${hh - Math.round(hh / 2)}px` });
    const months = new Map<string, { x: number; w: number }>();
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const key = d.slice(0, 7);
      const m = months.get(key);
      if (m) m.w += ppd;
      else months.set(key, { x: i * ppd, w: ppd });
    }
    for (const [key, m] of months) {
      const label = new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined, { month: zoom === 'month' ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' });
      top.append(h('div', { class: 'agg-t-cell', style: `left:${m.x}px;width:${m.w}px`, text: m.w > 40 ? label : '' }));
    }
    if (zoom === 'day') {
      for (let i = 0; i < days; i++) {
        const d = new Date(toTime(addDays(from, i)));
        const wkend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
        bottom.append(h('div', { class: `agg-t-cell agg-t-day ${wkend ? 'agg-weekend' : ''}`, style: `left:${i * ppd}px;width:${ppd}px`, text: String(d.getUTCDate()) }));
      }
    } else if (zoom === 'week') {
      for (let i = 0; i < days; i += 7) {
        const d = addDays(from, i);
        bottom.append(h('div', { class: 'agg-t-cell', style: `left:${i * ppd}px;width:${7 * ppd}px`, text: new Date(toTime(d)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) }));
      }
    } else {
      for (const [key, m] of months) {
        bottom.append(h('div', { class: 'agg-t-cell', style: `left:${m.x}px;width:${m.w}px`, text: m.w > 26 ? key.slice(5) : '' }));
      }
    }
    tHeader.replaceChildren(top, bottom);
  };

  const renderBars = () => {
    const { from } = range();
    const ppd = PX_PER_DAY[zoom];
    const rowH = grid.baseRowHeight();
    const count = grid.getDisplayedRowCount();
    tBody.style.height = `${grid.rowTop(count)}px`;
    const map = byId();
    const crit = new Set(showCritical ? criticalPath(tasks) : []);
    const xOf = (d: string) => diffDays(from, d) * ppd;
    const els: Node[] = [];
    // weekend shading + today line
    const todayX = xOf(today);
    els.push(h('div', { class: 'agg-today', style: `left:${todayX}px`, title: `Today ${today}` }, [h('span', { class: 'agg-today-label', text: 'Today' })]));
    const positions = new Map<string, { x: number; y: number; w: number }>();
    for (let i = 0; i < count; i++) {
      const node = grid.getDisplayedRowAtIndex(i) as RowNode<GanttTask> | undefined;
      const t = node?.data ? map.get(node.data.id) : undefined;
      const y = grid.rowTop(i);
      els.push(h('div', { class: `agg-row-bg ${i % 2 ? 'agg-row-odd' : ''} ${t && t.id === selected ? 'agg-row-sel' : ''}`, style: `top:${y}px;height:${rowH}px` }));
      if (!t) continue;
      const isParent = tasks.some((c) => c.parent === t.id);
      const x = xOf(t.start);
      const w = Math.max(ppd, duration(t) * ppd);
      positions.set(t.id, { x, y: y + rowH / 2, w });
      const label = `${t.name}: ${t.start} to ${t.end}, ${duration(t)} days, ${t.progress}% complete${crit.has(t.id) ? ', on critical path' : ''}`;
      if (t.milestone) {
        const ms = h('div', { class: 'agg-milestone', role: 'listitem', tabindex: '0', 'aria-label': `Milestone ${t.name} on ${t.start}`, style: `left:${x + ppd / 2 - 8}px;top:${y + rowH / 2 - 8}px`, 'data-task-id': t.id });
        bindBar(ms, t, false);
        els.push(ms);
        continue;
      }
      const bar = h('div', {
        class: `agg-bar ${isParent ? 'agg-bar-parent' : ''} ${crit.has(t.id) ? 'agg-critical' : ''} ${t.id === selected ? 'agg-bar-selected' : ''}`,
        role: 'listitem', tabindex: '0', 'aria-label': label, title: label, 'data-task-id': t.id,
        style: `left:${x}px;top:${y + 5}px;width:${w}px;height:${rowH - 10}px`,
      }, [
        h('div', { class: 'agg-bar-progress', style: `width:${Math.max(0, Math.min(100, t.progress))}%` }),
        h('span', { class: 'agg-bar-label', text: w > 70 ? `${t.name} · ${t.progress}%` : '' }),
        !isParent && !opts.readOnly ? h('div', { class: 'agg-bar-resize', 'aria-hidden': 'true' }) : null,
      ]);
      if (w <= 70) els.push(h('span', { class: 'agg-bar-outside', style: `left:${x + w + 6}px;top:${y + rowH / 2 - 8}px`, text: t.name }));
      bindBar(bar, t, isParent);
      els.push(bar);
    }
    // dependency links
    links.setAttribute('width', tBody.style.width);
    links.setAttribute('height', tBody.style.height);
    links.replaceChildren();
    for (const t of tasks) for (const d of t.dependencies ?? []) {
      const a = positions.get(d);
      const b = positions.get(t.id);
      if (!a || !b) continue;
      const x1 = a.x + a.w;
      const x2 = b.x;
      const midX = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 8));
      const path = document.createElementNS(svgNs, 'path');
      const dPath = x2 - 10 > x1 ? `M${x1},${a.y}H${midX}V${b.y}H${x2 - 2}` : `M${x1},${a.y}H${x1 + 8}V${(a.y + b.y) / 2}H${x2 - 10}V${b.y}H${x2 - 2}`;
      path.setAttribute('d', dPath);
      path.setAttribute('class', `agg-link ${crit.has(t.id) && crit.has(d) ? 'agg-link-critical' : ''}`);
      const head = document.createElementNS(svgNs, 'path');
      head.setAttribute('d', `M${x2 - 7},${b.y - 4}L${x2 - 1},${b.y}L${x2 - 7},${b.y + 4}Z`);
      head.setAttribute('class', `agg-link-head ${crit.has(t.id) && crit.has(d) ? 'agg-link-critical' : ''}`);
      links.append(path, head);
    }
    tBody.replaceChildren(links, ...els);
  };

  const bindBar = (bar: HTMLElement, t: GanttTask, isParent: boolean) => {
    bar.addEventListener('click', () => api.selectTask(t.id));
    bar.addEventListener('keydown', (e) => {
      if (opts.readOnly) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        api.selectTask(t.id);
        return;
      }
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      const res = e.shiftKey && !isParent ? resizeTask(tasks, t.id, addDays(t.end, delta)) : moveTask(tasks, t.id, delta);
      commit(res.tasks, t.id, res.moved);
      requestAnimationFrame(() => (tBody.querySelector<HTMLElement>(`[data-task-id="${cssEscape(t.id)}"]`))?.focus());
    });
    if (opts.readOnly) return;
    bar.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const resize = (e.target as HTMLElement).classList.contains('agg-bar-resize');
      const startX = e.clientX;
      const ppd = PX_PER_DAY[zoom];
      const origLeft = bar.offsetLeft;
      const origW = bar.offsetWidth;
      let deltaDays = 0;
      bar.setPointerCapture?.(e.pointerId);
      bar.classList.add('agg-dragging');
      const move = (ev: PointerEvent) => {
        deltaDays = Math.round((ev.clientX - startX) / ppd);
        if (resize) bar.style.width = `${Math.max(ppd, origW + deltaDays * ppd)}px`;
        else bar.style.left = `${origLeft + deltaDays * ppd}px`;
        bar.dataset.delta = deltaDays ? `${deltaDays > 0 ? '+' : ''}${deltaDays}d` : '';
      };
      const up = () => {
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
        bar.classList.remove('agg-dragging');
        if (!deltaDays) return renderBars();
        const res = resize ? resizeTask(tasks, t.id, addDays(t.end, deltaDays)) : moveTask(tasks, t.id, deltaDays);
        commit(res.tasks, t.id, res.moved);
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });
  };

  const api: GanttApi = {
    grid,
    getTasks: () => tasks.map((t) => ({ ...t })),
    setTasks(next) {
      tasks = autoSchedule(next).tasks;
      grid.setRowData(tasks.map((t) => ({ ...t })));
    },
    setZoom(z) {
      zoom = z;
      renderAll();
    },
    getZoom: () => zoom,
    setShowCriticalPath(on) {
      showCritical = on;
      renderBars();
    },
    selectTask(id) {
      const node = id ? grid.getRowNode(id) : undefined;
      if (node) {
        grid.setNodesSelected({ nodes: [node], newValue: true });
        if (node.rowIndex != null) grid.ensureIndexVisible(node.rowIndex);
      } else grid.deselectAll();
    },
    scrollToDate(date) {
      const { from } = range();
      timeline.scrollLeft = Math.max(0, diffDays(from, date) * PX_PER_DAY[zoom] - timeline.clientWidth / 3);
    },
    exportCsv(fileName = 'gantt-tasks.csv') {
      const csv = tasksToCsv(tasks);
      downloadText(fileName, '﻿' + csv, 'text/csv');
      return csv;
    },
    getIssues: () => validateTasks(tasks),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf != null) cancelAnimationFrame(raf);
      offScroll();
      offModel();
      offTheme();
      timeline.removeEventListener('scroll', onTimelineScroll);
      grid.destroy();
      root.remove();
    },
  };
  renderAll();
  return api;
}
