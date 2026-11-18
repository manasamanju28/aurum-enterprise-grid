/**
 * Integrated charts: a chart window that opens on top of the grid (modal), charts the selected
 * rows or cell range, and stays linked to the grid as the selection, filters or values change.
 *
 *   onChartRequest: ({ api, chartType }) => openIntegratedChart(api, { chartType })
 *
 * The right-hand panel (toggled with the arrow) has three tabs:
 *   Chart     — every chart type, grouped (Column, Bar, Pie, Line & area, X Y, Polar, …)
 *   Set up    — category, series, aggregation, data source, live link
 *   Customize — title, palette, legend, labels, trend, forecast, highlights
 */
import { Chart, CHART_GROUPS, CHART_TYPES, PALETTES, type ChartOptions, type ChartType } from './chart.js';
import { aggregateBy, toNumber, type Datum } from './transform.js';
import { chartTypeIcon } from './icons.js';

/** The grid surface the integrated chart needs (structural, so charts never depends on core). */
export interface IntegratedGrid {
  getSelectedNodes(): Array<{ data?: unknown }>;
  forEachNodeAfterFilterAndSort(cb: (n: any) => void): void;
  getCellValue(node: any, colId: string): unknown;
  getColumn(colId: string): { colId: string; colDef: { headerName?: string; field?: string; type?: string | string[] }; visible?: boolean } | undefined;
  getAllDisplayedColumns(): Array<{ colId: string; colDef: { headerName?: string; field?: string; type?: string | string[]; checkboxSelection?: unknown; cellRenderer?: unknown } }>;
  getRootElement(): HTMLElement;
  getDisplayedRowAtIndex?(i: number): any;
  getCellRanges?(): Array<{ startRow: number; endRow: number; columns: string[] }>;
  addEventListener(type: any, fn: () => void): () => void;
  /** Every column (for includeHiddenColumnsInCharts). */
  getColumns?(): Array<{ colId: string; visible?: boolean; colDef: { headerName?: string; field?: string; type?: string | string[]; checkboxSelection?: unknown } }>;
  /** Every row, filtered out or not (cross-filter charts). */
  forEachLeafNode?(cb: (n: any) => void): void;
  getDisplayedRowCount?(): number;
  dispatch?(type: string, event: Record<string, unknown>): void;
  options?: Record<string, any>;
}

export type ChartAgg = 'sum' | 'avg' | 'count' | 'min' | 'max' | 'none';

export interface IntegratedChartOptions {
  chartType?: ChartType;
  /** Category column (x axis / slices). Defaults to the first text column in the range or grid. */
  categoryColId?: string;
  /** Numeric columns to plot. Defaults to the numeric columns in the range, else the first numeric column. */
  valueColIds?: string[];
  agg?: ChartAgg;
  title?: string;
  /** Where the rows come from. 'auto' = cell range, else selected rows, else filtered rows. */
  source?: 'auto' | 'range' | 'selection' | 'filtered';
  /** Keep the chart in sync with the grid (default true). */
  linked?: boolean;
  /** Start with the settings panel open (default true). */
  panelOpen?: boolean;
  valueFormat?: (v: number) => string;
  /** Hand files to the user (defaults to an <a download> click). */
  download?: (fileName: string, blob: Blob) => void | Promise<void>;
  onClose?: () => void;
  /** Chart these displayed rows (inclusive), instead of the selection (createRangeChart cellRange). */
  rows?: { start: number; end: number };
  /** Chart these columns (createRangeChart cellRange.columns): category first, then series. */
  columns?: string[];
  /** Draw the chart inside this element instead of a window over the grid. */
  container?: HTMLElement | null;
  /** Build the window but don't attach it (gridOptions.createChartContainer puts it somewhere). */
  detached?: boolean;
  /** Keep other open charts (several charts at once). */
  multiple?: boolean;
  /** Pivot chart: the top group rows are the categories, the value / pivot result columns the series. */
  pivot?: boolean;
  /** Cross-filter chart: every row is charted, and clicking a category filters the grid by it. */
  crossFilter?: boolean;
  /** A colour list for the series (chart themes). */
  palette?: string[] | null;
  /** The chart theme's name (shown in the chart model). */
  themeName?: string;
  /** Which settings tabs show ('chart' types, 'setup' data, 'customize' format) and which opens first. */
  panels?: Array<'chart' | 'setup' | 'customize'>;
  defaultPanel?: 'chart' | 'setup' | 'customize';
  /** The toolbar buttons: 'download', 'link' (link / unlink), 'edit' (settings panel), 'maximise', 'close'. */
  toolbarItems?: Array<'download' | 'link' | 'edit' | 'maximise' | 'close'>;
  /** Offer hidden columns too. */
  includeHiddenColumns?: boolean;
  /** Legend on or off, data labels (chart theme overrides). */
  legend?: boolean;
  dataLabels?: boolean;
  /** Told about chart events: 'chartCreated', 'chartRangeSelectionChanged', 'chartOptionsChanged', 'chartDestroyed'. */
  onEvent?: (type: string, event: Record<string, unknown>) => void;
  /** Your id for the chart (default: generated). */
  chartId?: string;
}

/** What a chart is built from and how it looks (AG Grid ChartModel). */
export interface IntegratedChartModel {
  version: string;
  modelType: 'range' | 'pivot' | 'crossFilter';
  chartId: string;
  chartType: ChartType;
  chartThemeName?: string;
  chartOptions: { title?: string; palette?: string; legend?: boolean; dataLabels?: boolean };
  cellRange: { rowStartIndex: number | null; rowEndIndex: number | null; columns: string[] };
  aggFunc?: string;
  unlinkChart: boolean;
  suppressChartRanges?: boolean;
}

export interface IntegratedChartHandle {
  readonly chart: Chart;
  readonly chartId: string;
  setChartType(t: ChartType): void;
  update(o: Partial<IntegratedChartOptions>): void;
  close(): void;
  readonly element: HTMLElement;
  /** The chart model (getChartModels). */
  getModel(): IntegratedChartModel;
  /** Open / close the settings panel, optionally on a tab. */
  openPanel(tab?: 'chart' | 'setup' | 'customize'): void;
  closePanel(): void;
  focus(): void;
  /** The chart image: SVG straight away; PNG / JPEG from the last drawing (made in the background), or null. */
  imageDataUrl(format?: string): string | null;
  /** The chart image as a data URL, waiting for PNG / JPEG. */
  imageDataUrlAsync(format?: string, dimensions?: { width: number; height: number }): Promise<string>;
}

const handles = new Map<string, IntegratedChartHandle>();
/** Every open integrated chart, by id. */
export function getIntegratedCharts(): IntegratedChartHandle[] {
  return [...handles.values()];
}

const RAW_TYPES = new Set<ChartType>(['boxPlot', 'rangeBar', 'histogram', 'scatter', 'bubble']);
let openHandle: IntegratedChartHandle | null = null;
let seq = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function headerOf(grid: IntegratedGrid, colId: string): string {
  const c = grid.getColumn(colId) as { headerName?: string; colDef: { headerName?: string; field?: string } } | undefined;
  return c?.headerName ?? c?.colDef.headerName ?? c?.colDef.field ?? colId;
}

/** colDef.chartDataType (AG Grid): 'category' | 'time' | 'series' | 'excluded'. */
function chartTypeOf(grid: IntegratedGrid, colId: string): string | undefined {
  return (grid.getColumn(colId)?.colDef as { chartDataType?: string } | undefined)?.chartDataType;
}

function isNumericCol(grid: IntegratedGrid, colId: string, nodes: any[]): boolean {
  const ct = chartTypeOf(grid, colId);
  if (ct === 'series') return true;
  if (ct === 'category' || ct === 'time' || ct === 'excluded') return false;
  const t = grid.getColumn(colId)?.colDef.type;
  if (t === 'numericColumn' || (Array.isArray(t) && t.includes('numericColumn'))) return true;
  let nums = 0;
  let seen = 0;
  for (const n of nodes.slice(0, 40)) {
    const v = grid.getCellValue(n, colId);
    if (v == null || v === '') continue;
    seen++;
    if (typeof v === 'number' && Number.isFinite(v)) nums++;
  }
  return seen > 0 && nums / seen > 0.9;
}

function downloadDefault(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = el('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Open (or replace) the integrated chart window over the grid. */
export function openIntegratedChart(grid: IntegratedGrid, opts: IntegratedChartOptions = {}): IntegratedChartHandle {
  if (!opts.multiple && !opts.container && !opts.detached) openHandle?.close();
  const id = `agc-ic-${++seq}`;
  const chartId = opts.chartId ?? `id-${seq}-${Math.random().toString(36).slice(2, 8)}`;
  const embedded = !!opts.container || !!opts.detached;
  const emit = (type: string, extra: Record<string, unknown> = {}) => {
    const ev = { chartId, ...extra };
    try {
      opts.onEvent?.(type, ev);
    } catch (err) {
      console.error('Aurum Grid: chart event handler threw', err);
    }
  };
  let cfg: Required<Pick<IntegratedChartOptions, 'agg' | 'source' | 'linked'>> & IntegratedChartOptions = {
    agg: 'sum', source: 'auto', linked: true, panelOpen: true, ...opts,
  };
  let type: ChartType = opts.chartType ?? 'column';
  const look = { title: opts.title ?? '', palette: 'theme', legend: opts.legend ?? true, labels: opts.dataLabels ?? false, trend: false, forecast: false, highlights: false };
  const gridRoot = grid.getRootElement();
  const prevFocus = document.activeElement as HTMLElement | null;

  /* ---------- data ---------- */
  const collect = () => {
    // pivot chart: the top group rows
    if (cfg.pivot && grid.getDisplayedRowAtIndex && grid.getDisplayedRowCount) {
      const nodes: any[] = [];
      const n = grid.getDisplayedRowCount();
      for (let i = 0; i < n; i++) {
        const r = grid.getDisplayedRowAtIndex(i);
        if (r?.group && r.data === undefined && !r.footer && (r.level ?? 0) === 0) nodes.push(r);
      }
      return { nodes, label: `${nodes.length} groups (pivot)`, rangeCols: cfg.columns ?? [] };
    }
    // cross-filter chart: every row
    if (cfg.crossFilter && grid.forEachLeafNode) {
      const nodes: any[] = [];
      grid.forEachLeafNode((r) => r.data && nodes.push(r));
      return { nodes, label: `${nodes.length.toLocaleString()} rows (click a category to filter)`, rangeCols: cfg.columns ?? [] };
    }
    // createRangeChart: the rows and columns given
    if (cfg.rows && grid.getDisplayedRowAtIndex) {
      const nodes: any[] = [];
      const lo = Math.min(cfg.rows.start, cfg.rows.end);
      const hi = Math.max(cfg.rows.start, cfg.rows.end);
      for (let i = lo; i <= hi; i++) {
        const r = grid.getDisplayedRowAtIndex(i);
        if (r?.data) nodes.push(r);
      }
      return { nodes, label: `${nodes.length} rows in the chart range`, rangeCols: cfg.columns ?? [] };
    }
    if (cfg.columns?.length && !cfg.rows) {
      const nodes: any[] = [];
      grid.forEachNodeAfterFilterAndSort((r) => r.data && nodes.push(r));
      return { nodes, label: `${nodes.length.toLocaleString()} rows in view`, rangeCols: cfg.columns };
    }
    const ranges = cfg.source === 'auto' || cfg.source === 'range' ? grid.getCellRanges?.() ?? [] : [];
    const usableRange = ranges.find((r) => r.endRow > r.startRow || r.columns.length > 1);
    let nodes: any[] = [];
    let label = '';
    let rangeCols: string[] = [];
    if (usableRange && grid.getDisplayedRowAtIndex && (cfg.source === 'auto' || cfg.source === 'range')) {
      const lo = Math.min(usableRange.startRow, usableRange.endRow);
      const hi = Math.max(usableRange.startRow, usableRange.endRow);
      for (let i = lo; i <= hi; i++) {
        const n = grid.getDisplayedRowAtIndex(i);
        if (n?.data) nodes.push(n);
      }
      rangeCols = usableRange.columns;
      label = `${nodes.length} rows in the selected range`;
    }
    if (!nodes.length && cfg.source !== 'filtered') {
      nodes = grid.getSelectedNodes().filter((n) => n.data);
      if (nodes.length) label = `${nodes.length} selected row${nodes.length === 1 ? '' : 's'}`;
    }
    if (!nodes.length) {
      grid.forEachNodeAfterFilterAndSort((n) => n.data && nodes.push(n));
      label = `${nodes.length.toLocaleString()} rows in view (nothing selected)`;
    }
    return { nodes, label, rangeCols };
  };

  const columns = () => {
    // includeHiddenColumnsInCharts: hidden columns can be charted too
    const all = cfg.includeHiddenColumns && grid.getColumns ? grid.getColumns() : grid.getAllDisplayedColumns();
    return all.filter((c) => (!c.colDef.checkboxSelection || c.colDef.field) && chartTypeOf(grid, c.colId) !== 'excluded');
  };
  const pickDefaults = (nodes: any[], rangeCols: string[]) => {
    const pool = (rangeCols.length ? rangeCols : columns().map((c) => c.colId)).filter((id) => grid.getColumn(id) && chartTypeOf(grid, id) !== 'excluded');
    const numeric = pool.filter((id) => isNumericCol(grid, id, nodes));
    const text = pool.filter((id) => !numeric.includes(id) && !Array.isArray(grid.getCellValue(nodes[0], id)));
    // pivot charts: the group column is the category; cross-filter / range charts: the first non-numeric column given
    if (cfg.pivot && (!cfg.categoryColId || !grid.getColumn(cfg.categoryColId))) {
      const auto = grid.getAllDisplayedColumns().find((c) => /^ag-Grid-AutoColumn/.test(c.colId));
      if (auto) cfg.categoryColId = auto.colId;
      if (!cfg.valueColIds?.length) cfg.valueColIds = grid.getAllDisplayedColumns().filter((c) => !/^ag-Grid-AutoColumn/.test(c.colId) && isNumericCol(grid, c.colId, nodes)).map((c) => c.colId);
    }
    if (!cfg.categoryColId || !grid.getColumn(cfg.categoryColId)) {
      // a column marked chartDataType 'category' / 'time' wins; otherwise prefer a column with repeated values (desk, region) over a unique id
      const repeated = text.find((id) => new Set(nodes.slice(0, 200).map((n) => String(grid.getCellValue(n, id)))).size < Math.min(nodes.length, 200) * 0.6);
      const marked = pool.find((id) => chartTypeOf(grid, id) === 'category' || chartTypeOf(grid, id) === 'time');
      cfg.categoryColId = marked ?? repeated ?? text[0] ?? pool[0];
    }
    if (!cfg.valueColIds?.length) {
      const pnl = numeric.find((id) => /p&?n?l|profit/i.test(id));
      cfg.valueColIds = rangeCols.length ? numeric.slice(0, 4) : [pnl ?? numeric[0]].filter(Boolean) as string[];
    }
  };

  /** Cross-filter: the category the grid is filtered on (from this chart's column filter), if any. */
  const crossFilterValue = (): string | null => {
    const g = grid as unknown as { getColumnFilterModel?(id: string): { filterType?: string; values?: unknown[]; filter?: unknown } | undefined };
    const m = cfg.categoryColId ? g.getColumnFilterModel?.(cfg.categoryColId) : undefined;
    if (!m) return null;
    if (m.filterType === 'set' && m.values?.length === 1) return String(m.values[0]);
    if (m.filterType === 'text' && m.filter != null) return String(m.filter);
    return null;
  };
  const toggleCrossFilter = (category: string) => {
    const g = grid as unknown as { setColumnFilterModel?(id: string, m: unknown): void; getColumn(id: string): { colDef: { filter?: unknown } } | undefined };
    const col = cfg.categoryColId;
    if (!col || !g.setColumnFilterModel) return;
    const same = crossFilterValue() === category;
    const setFilter = g.getColumn(col)?.colDef.filter === 'set' || g.getColumn(col)?.colDef.filter === true;
    g.setColumnFilterModel(col, same ? null : setFilter ? { filterType: 'set', values: [category] } : { filterType: 'text', type: 'equals', filter: category });
    emit('chartRangeSelectionChanged', { category: same ? null : category });
  };

  const build = (): { options: ChartOptions; label: string; count: number; titleText: string } => {
    const { nodes, label, rangeCols } = collect();
    pickDefaults(nodes, rangeCols);
    const cat = cfg.categoryColId!;
    const vals = (cfg.valueColIds ?? []).filter((v) => grid.getColumn(v));
    const rows: Datum[] = nodes.map((n) => {
      const r: Datum = { [cat]: String(grid.getCellValue(n, cat) ?? '(blank)') };
      for (const v of vals) r[v] = toNumber(grid.getCellValue(n, v));
      return r;
    });
    const series = vals.map((v) => ({ key: v, name: headerOf(grid, v) }));
    let data: Datum[];
    if (RAW_TYPES.has(type)) data = rows;
    else if (cfg.agg === 'none') data = rows.slice(0, 200);
    else {
      data = aggregateBy(rows, cat, vals.map((k) => ({ key: k, agg: cfg.agg === 'none' ? 'sum' : cfg.agg })));
      if (!['line', 'area', 'stackedArea', 'normalizedArea', 'funnel'].includes(type)) data.sort((a, b) => toNumber(b[vals[0]]) - toNumber(a[vals[0]]));
      if (['pie', 'donut', 'nightingale', 'radialBar', 'pyramid'].includes(type)) data = data.slice(0, 12);
      if (type === 'gauge') data = [{ [cat]: 'Total', ...Object.fromEntries(vals.map((v) => [v, data.reduce((s, d) => s + toNumber(d[v]), 0)])) }];
    }
    const aggLabel = cfg.agg === 'none' ? '' : `${cfg.agg === 'avg' ? 'Average ' : cfg.agg === 'count' ? 'Count of ' : cfg.agg === 'sum' ? '' : `${cfg.agg} `}`;
    const autoTitle = `${aggLabel}${series.map((s) => s.name).join(', ')} by ${headerOf(grid, cat)}`;
    const pal = look.palette === 'theme' && cfg.palette ? cfg.palette : PALETTES[look.palette] ?? null;
    return {
      label,
      count: nodes.length,
      titleText: look.title || autoTitle,
      options: {
        type, data, categoryKey: cat, series, height: 'fill', legend: look.legend, dataLabels: look.labels, trendline: look.trend,
        forecast: look.forecast ? 3 : undefined, highlights: look.highlights, palette: pal, valueFormat: cfg.valueFormat,
        xKey: type === 'scatter' || type === 'bubble' ? vals[0] : undefined, yKey: type === 'scatter' || type === 'bubble' ? vals[1] ?? vals[0] : undefined,
        title: undefined, emptyText: vals.length ? 'No rows to chart' : 'Pick at least one numeric series in Set up',
        ariaLabel: look.title || autoTitle,
        ...(cfg.crossFilter ? { selectedCategory: crossFilterValue(), onPointClick: (pt: { category: string }) => toggleCrossFilter(pt.category) } : {}),
      },
    };
  };

  /* ---------- DOM ---------- */
  const backdrop = el('div', 'agc-ic-backdrop');
  const dlg = el('div', embedded ? 'agc-ic agc-ic-embedded' : 'agc-ic');
  dlg.setAttribute('role', embedded ? 'region' : 'dialog');
  if (!embedded) dlg.setAttribute('aria-modal', 'true');
  dlg.dataset.chartId = chartId;
  dlg.setAttribute('aria-labelledby', `${id}-title`);
  dlg.tabIndex = -1;
  // carry the grid's theme (CSS variables + theme name) into the dialog
  const themed = gridRoot.closest('[data-agr-theme]') ?? gridRoot;
  const themeName = themed.getAttribute('data-agr-theme');
  if (themeName) dlg.setAttribute('data-agr-theme', themeName);
  for (const src of [document.documentElement, themed as HTMLElement]) {
    for (let i = 0; i < src.style.length; i++) {
      const p = src.style[i];
      if (p.startsWith('--agr-') || p.startsWith('--agc-')) dlg.style.setProperty(p, src.style.getPropertyValue(p));
    }
  }

  const head = el('div', 'agc-ic-head');
  const titleEl = el('h2', 'agc-ic-title');
  titleEl.id = `${id}-title`;
  const subEl = el('span', 'agc-ic-sub');
  subEl.setAttribute('role', 'status');
  const titleWrap = el('div', 'agc-ic-titles');
  titleWrap.append(titleEl, subEl);
  const mkBtn = (label: string, text: string, cls = '') => {
    const b = el('button', `agc-ic-btn ${cls}`, text);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    return b;
  };
  const pngBtn = mkBtn('Download PNG', 'PNG', 'agc-ic-text');
  const svgBtn = mkBtn('Download SVG', 'SVG', 'agc-ic-text');
  const linkBtn = mkBtn('Unlink from grid', '⛓', 'agc-ic-link');
  const editBtn = mkBtn('Chart settings', '⚙', 'agc-ic-edit');
  const maxBtn = mkBtn('Maximise', '⤢');
  const closeBtn = mkBtn('Close chart', '×', 'agc-ic-close');
  const tools = el('div', 'agc-ic-tools');
  // chartMenuItems: which toolbar buttons show (default: download, link, maximise, close)
  const items = new Set(opts.toolbarItems ?? ['download', 'link', 'maximise', 'close']);
  if (items.has('download')) tools.append(pngBtn, svgBtn);
  if (items.has('link')) tools.append(linkBtn);
  if (items.has('edit')) tools.append(editBtn);
  if (items.has('maximise') && !embedded) tools.append(maxBtn);
  if (items.has('close')) tools.append(closeBtn);
  head.append(titleWrap, tools);

  const body = el('div', 'agc-ic-body');
  const chartHost = el('div', 'agc-ic-chart');
  const panel = el('aside', 'agc-ic-panel');
  panel.id = `${id}-panel`;
  panel.setAttribute('aria-label', 'Chart settings');
  const toggle = el('button', 'agc-ic-toggle');
  toggle.type = 'button';
  toggle.setAttribute('aria-controls', panel.id);
  body.append(chartHost, toggle, panel);
  dlg.append(head, body);
  backdrop.append(dlg);

  /* tabs */
  const tabs = el('div', 'agc-ic-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Chart settings');
  const panes: Record<string, HTMLElement> = {};
  const tabBtns: Record<string, HTMLButtonElement> = {};
  for (const [key, label] of [['chart', 'Chart'], ['setup', 'Set up'], ['customize', 'Customize']] as const) {
    const b = el('button', 'agc-ic-tab', label);
    b.type = 'button';
    b.id = `${id}-tab-${key}`;
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', `${id}-pane-${key}`);
    tabBtns[key] = b;
    const pane = el('div', 'agc-ic-pane');
    pane.id = `${id}-pane-${key}`;
    pane.setAttribute('role', 'tabpanel');
    pane.setAttribute('aria-labelledby', b.id);
    panes[key] = pane;
    tabs.append(b);
  }
  panel.append(tabs, panes.chart, panes.setup, panes.customize);
  // chartToolPanelsDef.panels: only these tabs
  const allowed = new Set<string>(opts.panels?.length ? opts.panels : ['chart', 'setup', 'customize']);
  for (const k of Object.keys(tabBtns)) if (!allowed.has(k)) {
    tabBtns[k].remove();
    panes[k].remove();
    delete tabBtns[k];
  }
  let activeTab = opts.defaultPanel && allowed.has(opts.defaultPanel) ? opts.defaultPanel : [...allowed][0] ?? 'chart';
  const showTab = (k: string, focus = false) => {
    activeTab = k;
    for (const [key, b] of Object.entries(tabBtns)) {
      const on = key === k;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      panes[key].hidden = !on;
    }
    if (focus) tabBtns[k]?.focus();
  };
  tabs.addEventListener('keydown', (e) => {
    const keys = Object.keys(tabBtns);
    const i = keys.indexOf(activeTab);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      showTab(keys[(i + (e.key === 'ArrowRight' ? 1 : -1) + keys.length) % keys.length], true);
    }
  });
  for (const [k, b] of Object.entries(tabBtns)) b.addEventListener('click', () => showTab(k));

  /* Chart tab: grouped gallery */
  const typeBtns = new Map<ChartType, HTMLButtonElement>();
  for (const grp of CHART_GROUPS) {
    const sec = el('section', 'agc-ic-group');
    const h = el('h3', 'agc-ic-group-title', grp.group);
    const list = el('div', 'agc-ic-types');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', grp.group);
    for (const t of grp.types) {
      const label = CHART_TYPES.find((x) => x.value === t)?.label ?? t;
      const b = el('button', 'agc-ic-type');
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.dataset.type = t;
      b.append(chartTypeIcon(t), el('span', 'agc-ic-type-label', label));
      b.addEventListener('click', () => handle.setChartType(t));
      typeBtns.set(t, b);
      list.append(b);
    }
    sec.append(h, list);
    panes.chart.append(sec);
  }

  /* Set up tab */
  const field = (labelText: string, control: HTMLElement) => {
    const l = el('label', 'agc-ic-field');
    l.append(el('span', 'agc-ic-label', labelText), control);
    return l;
  };
  const catSel = el('select', 'agc-control');
  const aggSel = el('select', 'agc-control');
  for (const [v, t] of [['sum', 'Sum'], ['avg', 'Average'], ['count', 'Count'], ['min', 'Minimum'], ['max', 'Maximum'], ['none', 'None (one point per row)']]) {
    const op = el('option', '', t);
    op.value = v;
    aggSel.append(op);
  }
  const srcSel = el('select', 'agc-control');
  for (const [v, t] of [['auto', 'Range, else selection, else rows in view'], ['selection', 'Selected rows'], ['filtered', 'All rows in view']]) {
    const op = el('option', '', t);
    op.value = v;
    srcSel.append(op);
  }
  const seriesBox = el('fieldset', 'agc-ic-series');
  seriesBox.append(el('legend', 'agc-ic-label', 'Series'));
  const linkLbl = el('label', 'agc-check');
  const linkChk = el('input');
  linkChk.type = 'checkbox';
  linkLbl.append(linkChk, document.createTextNode(' Link to grid (updates live)'));
  const srcNote = el('p', 'agc-ic-note');
  panes.setup.append(field('Category', catSel), seriesBox, field('Aggregation', aggSel), field('Rows', srcSel), linkLbl, srcNote);

  /* Customize tab */
  const titleIn = el('input', 'agc-control');
  titleIn.placeholder = 'Automatic title';
  titleIn.maxLength = 120;
  const palSel = el('select', 'agc-control');
  for (const p of Object.keys(PALETTES)) {
    const op = el('option', '', p === 'theme' ? 'Theme colours' : p[0].toUpperCase() + p.slice(1));
    op.value = p;
    palSel.append(op);
  }
  const checks: Record<string, HTMLInputElement> = {};
  const checkWrap = el('div', 'agc-ic-checks');
  for (const [k, t] of [['legend', 'Legend'], ['labels', 'Data labels'], ['trend', 'Trend line'], ['forecast', 'Forecast (3 periods)'], ['highlights', 'Highlight high / low']] as const) {
    const l = el('label', 'agc-check');
    const c = el('input');
    c.type = 'checkbox';
    c.checked = (look as Record<string, unknown>)[k] as boolean;
    c.addEventListener('change', () => {
      (look as Record<string, unknown>)[k] = c.checked;
      render();
    });
    checks[k] = c;
    l.append(c, document.createTextNode(` ${t}`));
    checkWrap.append(l);
  }
  panes.customize.append(field('Title', titleIn), field('Palette', palSel), checkWrap);

  /* ---------- behaviour ---------- */
  const chart = new Chart(chartHost, build().options);
  let lastPng: { format: string; url: string } | null = null;
  let pngTimer: ReturnType<typeof setTimeout> | null = null;
  /** Keep a PNG of the chart for getChartImageDataURL (which answers straight away). */
  const refreshPng = () => {
    if (pngTimer) clearTimeout(pngTimer);
    pngTimer = setTimeout(async () => {
      pngTimer = null;
      try {
        const blob = await chart.toPngBlob(1);
        const url = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(blob);
        });
        lastPng = { format: 'image/png', url };
      } catch {
        /* no canvas here (e.g. a test environment): the SVG image still works */
      }
    }, 120);
  };
  let lastOptionsKey = '';
  const render = () => {
    const b = build();
    chart.update(b.options);
    refreshPng();
    const optionsKey = JSON.stringify([type, look, cfg.agg]);
    if (lastOptionsKey && optionsKey !== lastOptionsKey) emit('chartOptionsChanged', { chartType: type, chartThemeName: cfg.themeName, chartOptions: { ...look } });
    lastOptionsKey = optionsKey;
    titleEl.textContent = b.titleText;
    subEl.textContent = `${CHART_TYPES.find((t) => t.value === type)?.label ?? type} · ${b.label}${cfg.linked ? ' · live' : ''}`;
    for (const [t, btn] of typeBtns) btn.setAttribute('aria-pressed', String(t === type));
    // set up controls reflect state
    const cols = columns();
    catSel.replaceChildren(...cols.map((c) => {
      const op = el('option', '', headerOf(grid, c.colId));
      op.value = c.colId;
      return op;
    }));
    catSel.value = cfg.categoryColId ?? '';
    const sample = collect().nodes;
    const numericCols = cols.filter((c) => c.colId !== cfg.categoryColId && isNumericCol(grid, c.colId, sample));
    seriesBox.querySelectorAll('label').forEach((l) => l.remove());
    for (const c of numericCols) {
      const l = el('label', 'agc-check');
      const chk = el('input');
      chk.type = 'checkbox';
      chk.checked = cfg.valueColIds?.includes(c.colId) ?? false;
      chk.addEventListener('change', () => {
        const set = new Set(cfg.valueColIds);
        if (chk.checked) set.add(c.colId);
        else set.delete(c.colId);
        cfg.valueColIds = numericCols.map((x) => x.colId).filter((x) => set.has(x));
        render();
        emit('chartRangeSelectionChanged', { cellRange: model().cellRange });
      });
      l.append(chk, document.createTextNode(` ${headerOf(grid, c.colId)}`));
      seriesBox.append(l);
    }
    if (!numericCols.length) seriesBox.append(Object.assign(el('label', 'agc-ic-note'), { textContent: 'No numeric columns to plot.' }));
    aggSel.value = cfg.agg;
    aggSel.disabled = RAW_TYPES.has(type);
    srcSel.value = cfg.source === 'range' ? 'auto' : cfg.source;
    linkChk.checked = cfg.linked;
    srcNote.textContent = RAW_TYPES.has(type)
      ? `${CHART_TYPES.find((t) => t.value === type)?.label} uses every row individually, so aggregation is off.`
      : `Charting ${b.label}.`;
  };

  catSel.addEventListener('change', () => {
    cfg.categoryColId = catSel.value;
    cfg.valueColIds = (cfg.valueColIds ?? []).filter((v) => v !== catSel.value);
    render();
    emit('chartRangeSelectionChanged', { cellRange: model().cellRange });
  });
  aggSel.addEventListener('change', () => {
    cfg.agg = aggSel.value as ChartAgg;
    render();
  });
  srcSel.addEventListener('change', () => {
    cfg.source = srcSel.value as IntegratedChartOptions['source'] & string;
    render();
  });
  linkChk.addEventListener('change', () => {
    cfg.linked = linkChk.checked;
    render();
  });
  let titleTimer: ReturnType<typeof setTimeout> | undefined;
  titleIn.addEventListener('input', () => {
    clearTimeout(titleTimer);
    titleTimer = setTimeout(() => {
      look.title = titleIn.value.trim();
      render();
    }, 200);
  });
  palSel.addEventListener('change', () => {
    look.palette = palSel.value;
    render();
  });

  let panelOpen = cfg.panelOpen !== false;
  const setPanel = (open: boolean) => {
    panelOpen = open;
    dlg.classList.toggle('agc-ic-panel-closed', !open);
    panel.hidden = !open;
    toggle.textContent = open ? '›' : '‹';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Hide chart settings' : 'Show chart settings');
    toggle.title = open ? 'Hide chart settings' : 'Show chart types and settings';
    requestAnimationFrame(() => chart.render());
  };
  toggle.addEventListener('click', () => setPanel(!panelOpen));
  editBtn.addEventListener('click', () => setPanel(!panelOpen));
  const syncLink = () => {
    linkBtn.textContent = cfg.linked ? '⛓' : '⛓\u0338';
    linkBtn.setAttribute('aria-label', cfg.linked ? 'Unlink from grid' : 'Link to grid');
    linkBtn.title = linkBtn.getAttribute('aria-label')!;
    linkBtn.setAttribute('aria-pressed', String(cfg.linked));
  };
  linkBtn.addEventListener('click', () => {
    cfg.linked = !cfg.linked;
    syncLink();
    render();
  });
  syncLink();

  // position over the grid, clamped to the viewport
  const place = () => {
    if (embedded) return;
    if (dlg.classList.contains('agc-ic-max')) {
      dlg.style.cssText += ';left:12px;top:12px;width:calc(100vw - 24px);height:calc(100vh - 24px)';
      return;
    }
    const r = gridRoot.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = Math.min(vw - 16, Math.max(Math.min(980, vw - 16), Math.min(r.width * 0.94, 1180)));
    const h = Math.min(vh - 16, Math.max(460, Math.min(r.height * 0.94, 680)));
    const visTop = Math.max(8, r.top);
    const visBottom = Math.min(vh - 8, r.bottom);
    let top = visBottom - visTop > h ? visTop + (visBottom - visTop - h) / 2 : (vh - h) / 2;
    let left = r.left + (r.width - w) / 2;
    left = Math.max(8, Math.min(vw - w - 8, left));
    top = Math.max(8, Math.min(vh - h - 8, top));
    dlg.style.left = `${left}px`;
    dlg.style.top = `${top}px`;
    dlg.style.width = `${w}px`;
    dlg.style.height = `${h}px`;
  };

  // drag by header
  head.addEventListener('pointerdown', (e) => {
    if (embedded || (e.target as HTMLElement).closest('button') || e.button !== 0 || dlg.classList.contains('agc-ic-max')) return;
    const sx = e.clientX - dlg.offsetLeft;
    const sy = e.clientY - dlg.offsetTop;
    const move = (ev: PointerEvent) => {
      dlg.style.left = `${Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - sx))}px`;
      dlg.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, ev.clientY - sy))}px`;
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  });

  maxBtn.addEventListener('click', () => {
    const on = !dlg.classList.contains('agc-ic-max');
    dlg.classList.toggle('agc-ic-max', on);
    maxBtn.textContent = on ? '⤡' : '⤢';
    maxBtn.setAttribute('aria-label', on ? 'Restore size' : 'Maximise');
    maxBtn.title = maxBtn.getAttribute('aria-label')!;
    place();
    requestAnimationFrame(() => chart.render());
  });
  closeBtn.addEventListener('click', () => handle.close());
  const save = (name: string, blob: Blob) => (cfg.download ?? downloadDefault)(name, blob);
  const fileBase = () => (titleEl.textContent || 'chart').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'chart';
  svgBtn.addEventListener('click', () => save(`${fileBase()}.svg`, new Blob([chart.toSvgString()], { type: 'image/svg+xml' })));
  pngBtn.addEventListener('click', async () => {
    try {
      save(`${fileBase()}.png`, await chart.toPngBlob(2));
    } catch {
      subEl.textContent = 'PNG export is not available in this browser; use SVG.';
    }
  });

  // live link
  let raf: number | null = null;
  const onGrid = () => {
    if (!cfg.linked || raf != null) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      render();
    });
  };
  const offs = ['selectionChanged', 'modelUpdated', 'cellValueChanged', 'rangeSelectionChanged', 'rowDataUpdated'].map((t) => grid.addEventListener(t, onGrid));

  // focus management: trap Tab, Escape closes
  const focusables = () => [...dlg.querySelectorAll<HTMLElement>('button, select, input, [tabindex="0"]')].filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null);
  dlg.addEventListener('keydown', (e) => {
    if (embedded) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handle.close();
    } else if (e.key === 'Tab') {
      const f = focusables();
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop) handle.close();
  });
  const onResize = () => {
    place();
    chart.render();
  };
  window.addEventListener('resize', onResize);

  const model = (): IntegratedChartModel => ({
    version: '36.3.0',
    modelType: cfg.pivot ? 'pivot' : cfg.crossFilter ? 'crossFilter' : 'range',
    chartId,
    chartType: type,
    chartThemeName: cfg.themeName,
    chartOptions: { title: look.title || undefined, palette: look.palette, legend: look.legend, dataLabels: look.labels },
    cellRange: {
      rowStartIndex: cfg.rows ? Math.min(cfg.rows.start, cfg.rows.end) : null,
      rowEndIndex: cfg.rows ? Math.max(cfg.rows.start, cfg.rows.end) : null,
      columns: [cfg.categoryColId, ...(cfg.valueColIds ?? [])].filter((c): c is string => !!c),
    },
    aggFunc: cfg.agg,
    unlinkChart: !cfg.linked,
  });
  const svgUrl = () => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(chart.toSvgString())))}`;

  let closed = false;
  const handle: IntegratedChartHandle = {
    chart,
    chartId,
    element: dlg,
    setChartType(t) {
      type = t;
      render();
    },
    update(o) {
      cfg = { ...cfg, ...o };
      if (o.chartType) type = o.chartType;
      if (o.title != null) look.title = o.title;
      if (o.legend != null) look.legend = o.legend;
      if (o.dataLabels != null) look.labels = o.dataLabels;
      syncLink();
      render();
    },
    getModel: model,
    openPanel(tab) {
      if (tab && tabBtns[tab]) showTab(tab);
      setPanel(true);
    },
    closePanel() {
      setPanel(false);
    },
    focus() {
      dlg.focus({ preventScroll: true });
    },
    imageDataUrl(format = 'image/png') {
      if (format === 'image/svg+xml') return svgUrl();
      return lastPng && lastPng.format === format ? lastPng.url : lastPng && format === 'image/png' ? lastPng.url : null;
    },
    async imageDataUrlAsync(format = 'image/png', dimensions) {
      if (format === 'image/svg+xml') return svgUrl();
      const blob = await chart.toPngBlob(dimensions ? Math.max(1, dimensions.width / Math.max(1, chartHost.clientWidth || dimensions.width)) : 2);
      return new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
    },
    close() {
      if (closed) return;
      closed = true;
      offs.forEach((f) => f());
      window.removeEventListener('resize', onResize);
      if (raf != null) cancelAnimationFrame(raf);
      if (pngTimer) clearTimeout(pngTimer);
      chart.destroy();
      if (embedded) dlg.remove();
      else backdrop.remove();
      if (openHandle === handle) openHandle = null;
      handles.delete(chartId);
      if (!embedded) prevFocus?.focus?.({ preventScroll: true });
      emit('chartDestroyed');
      cfg.onClose?.();
    },
  };
  if (!embedded) openHandle = handle;
  handles.set(chartId, handle);

  if (opts.container) opts.container.append(dlg);
  else if (!opts.detached) document.body.append(backdrop);
  showTab(activeTab);
  setPanel(panelOpen);
  place();
  render();
  requestAnimationFrame(() => {
    chart.render();
    if (!embedded) (typeBtns.get(type) ?? closeBtn).focus({ preventScroll: true });
  });
  emit('chartCreated');
  return handle;
}

/** The integrated chart currently open, if any. */
export function getOpenIntegratedChart(): IntegratedChartHandle | null {
  return openHandle;
}
