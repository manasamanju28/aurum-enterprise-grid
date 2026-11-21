import { type Datum, toNumber, aggregateBy } from './transform.js';
import { CHART_TYPES, createChart, type Chart, type ChartOptions, type ChartType, type PointEvent } from './chart.js';

export * from './transform.js';
export * from './chart.js';
export * from './smart.js';
export * from './sparkline.js';
export * from './studio.js';
export * from './integrated.js';
export * from './menu.js';
export * from './grid-charts.js';
export { chartTypeIcon } from './icons.js';

function div(cls: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  return d;
}

/* ------------------------------------------------------------------ *
 * Toolbar: "Chart: [type]" + actions, aligned and wrapping cleanly.
 * ------------------------------------------------------------------ */

export interface ChartToolbarOptions {
  types?: ChartType[];
  value: ChartType;
  onTypeChange: (t: ChartType) => void;
  actions?: Array<{ label: string; onClick: () => void; primary?: boolean; disabled?: boolean }>;
  id?: string;
}

export function createChartToolbar(container: HTMLElement, opts: ChartToolbarOptions): { el: HTMLElement; setValue: (t: ChartType) => void; destroy: () => void } {
  const bar = div('agc-toolbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Chart controls');
  const label = document.createElement('label');
  label.className = 'agc-field';
  const id = opts.id ?? `agc-type-${Math.random().toString(36).slice(2, 8)}`;
  label.htmlFor = id;
  const span = document.createElement('span');
  span.className = 'agc-field-label';
  span.textContent = 'Chart:';
  const sel = document.createElement('select');
  sel.id = id;
  sel.className = 'agc-control';
  for (const t of CHART_TYPES.filter((x) => !opts.types || opts.types.includes(x.value))) {
    const op = document.createElement('option');
    op.value = t.value;
    op.textContent = t.label;
    op.selected = t.value === opts.value;
    sel.append(op);
  }
  sel.addEventListener('change', () => opts.onTypeChange(sel.value as ChartType));
  label.append(span, sel);
  const group = div('agc-toolbar-group');
  group.append(label);
  const actions = div('agc-toolbar-group');
  for (const a of opts.actions ?? []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `agc-control agc-btn${a.primary ? ' agc-btn-primary' : ''}`;
    b.textContent = a.label;
    b.disabled = !!a.disabled;
    b.addEventListener('click', a.onClick);
    actions.append(b);
  }
  bar.append(group, actions);
  container.append(bar);
  return { el: bar, setValue: (t) => (sel.value = t), destroy: () => bar.remove() };
}

/* ------------------------------------------------------------------ *
 * Grid integration (structural typing — no hard dependency on core)
 * ------------------------------------------------------------------ */

interface GridLike {
  getSelectedNodes(): Array<{ data?: unknown }>;
  forEachNodeAfterFilterAndSort(cb: (n: { data?: unknown }) => void): void;
  getCellValue(node: any, colId: string): unknown;
  getColumn(colId: string): { headerName: string } | undefined;
  addEventListener(type: any, fn: () => void): () => void;
}

export interface GridChartOptions {
  categoryColId: string;
  valueColIds: string[];
  type?: ChartType;
  agg?: 'sum' | 'avg' | 'count' | 'min' | 'max';
  /** 'selection' charts selected rows if any, else all filtered rows. */
  source?: 'filtered' | 'selection';
  title?: string;
  height?: number;
  onPointClick?: (p: PointEvent) => void;
  limit?: number;
}

/** A chart that stays in sync with a grid's filtered / selected rows. */
export function createGridChart(grid: GridLike, container: HTMLElement, opts: GridChartOptions): Chart & { refresh: () => void; setOptions: (o: Partial<GridChartOptions>) => void } {
  let cfg = { ...opts };
  const build = () => {
    const nodes: any[] = [];
    const selected = cfg.source === 'selection' ? grid.getSelectedNodes() : [];
    if (selected.length) for (const s of selected) nodes.push(s);
    else grid.forEachNodeAfterFilterAndSort((n) => nodes.push(n));
    const rows = nodes.map((n) => {
      const r: Datum = { [cfg.categoryColId]: grid.getCellValue(n, cfg.categoryColId) };
      for (const c of cfg.valueColIds) r[c] = grid.getCellValue(n, c);
      return r;
    });
    let data = aggregateBy(rows, cfg.categoryColId, cfg.valueColIds.map((k) => ({ key: k, agg: cfg.agg ?? 'sum' })));
    data.sort((a, b) => toNumber(b[cfg.valueColIds[0]]) - toNumber(a[cfg.valueColIds[0]]));
    if (cfg.limit) data = data.slice(0, cfg.limit);
    return {
      type: cfg.type ?? 'column', data, categoryKey: cfg.categoryColId, title: cfg.title, height: cfg.height, onPointClick: cfg.onPointClick,
      series: cfg.valueColIds.map((k) => ({ key: k, name: grid.getColumn(k)?.headerName ?? k })),
      emptyText: selected.length === 0 && cfg.source === 'selection' ? 'Select rows to chart them' : undefined,
    } satisfies ChartOptions;
  };
  const chart = createChart(container, build()) as Chart & { refresh: () => void; setOptions: (o: Partial<GridChartOptions>) => void };
  let raf: number | null = null;
  const refresh = () => {
    if (raf != null) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      chart.update(build());
    });
  };
  const offs = ['modelUpdated', 'selectionChanged', 'cellValueChanged'].map((t) => grid.addEventListener(t, refresh));
  const destroy = chart.destroy.bind(chart);
  chart.refresh = () => chart.update(build());
  chart.setOptions = (o) => {
    cfg = { ...cfg, ...o };
    chart.update(build());
  };
  chart.destroy = () => {
    offs.forEach((f) => f());
    if (raf != null) cancelAnimationFrame(raf);
    destroy();
  };
  return chart;
}
