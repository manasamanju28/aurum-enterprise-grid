import type { Grid, GridModule, GridState, IDatasource, MenuItemDef, RowTransaction, FilterModel, SortModelItem } from '@aurum-grid/core';

/* ------------------------------------------------------------------ *
 * Context menu
 * ------------------------------------------------------------------ */

declare module '@aurum-grid/core' {
  interface GridOptions<T> {
    /** Called by the context menu "Chart" action with the current range/selection. */
    /**
     * Called by the context menu chart actions with the current range/selection.
     * `chartType` is set when the user picked a type from the "Chart" submenu.
     * Typical use: `onChartRequest: ({ api, chartType }) => openIntegratedChart(api, { chartType })`.
     */
    onChartRequest?: (params: { api: Grid<T>; source: 'range' | 'selection' | 'rows'; chartType?: string }) => void;
    /** Storage key for saved views (defaults to "default"). */
    gridKey?: string;
    viewStorage?: Pick<Storage, 'getItem' | 'setItem'>;
  }
  interface Grid<T> {
    saveView(name: string): SavedView;
    listViews(): SavedView[];
    applyView(name: string): boolean;
    deleteView(name: string): boolean;
    /** A saved view as a compact text token (base64url JSON) to send to a colleague or put in a link. */
    exportView(name: string): string;
    /** Save a view from `exportView()` text. Returns the saved view, or throws if the text is not a view. */
    importView(text: string, opts?: { name?: string; apply?: boolean }): SavedView;
  }
}

export const ContextMenuModule: GridModule = {
  name: 'ContextMenuModule',
  install(grid: Grid<any>) {
    const provider = (params: { defaultItems: MenuItemDef[] }): MenuItemDef[] => {
      const g = grid as any;
      // Excel and PDF join the core "Export" submenu so related actions stay together.
      const exportMenu = params.defaultItems.find((i) => (i.key === 'export' || i.name === 'Export') && i.subMenu);
      if (exportMenu?.subMenu) {
        if (typeof g.exportDataAsExcel === 'function') exportMenu.subMenu.splice(1, 0, { name: grid.t('excelXlsx', 'Excel (.xlsx)'), action: () => g.exportDataAsExcel() });
        if (typeof g.exportDataAsPdf === 'function') exportMenu.subMenu.push({ name: '', separator: true }, { name: grid.t('printPdf', 'Print / Save as PDF'), action: () => g.exportDataAsPdf() });
      }
      const items: MenuItemDef[] = [];
      if (grid.options.onChartRequest) {
        const ranged = typeof g.getCellRanges === 'function' && g.getCellRanges().some((r: { startRow: number; endRow: number; columns: string[] }) => r.endRow !== r.startRow || r.columns.length > 1);
        const selected = grid.getSelectedNodes().length;
        const source: 'range' | 'selection' | 'rows' = ranged ? 'range' : selected ? 'selection' : 'rows';
        const req = (chartType?: string) => () => grid.options.onChartRequest!({ api: grid, source, chartType });
        const sub = (pairs: Array<[string, string]>): MenuItemDef[] => pairs.map(([name, t]) => ({ name: grid.t(`chart_${t}`, name), action: req(t) }));
        items.push({
          name: ranged ? grid.t('chartRange', 'Chart range') : selected ? (selected === 1 ? grid.t('chartOneSelectedRow', 'Chart 1 selected row') : grid.t('chartSelectedRows', 'Chart {0} selected rows', [selected])) : grid.t('chartRowsInView', 'Chart rows in view'), icon: 'chart',
          subMenu: [
            { name: grid.t('openIntegratedChart', 'Open integrated chart…'), icon: 'chart', action: req() },
            { name: '', separator: true },
            { name: grid.t('chartGroup_column', 'Column'), subMenu: sub([['Grouped', 'column'], ['Stacked', 'stackedColumn'], ['100% stacked', 'normalizedColumn']]) },
            { name: grid.t('chartGroup_bar', 'Bar'), subMenu: sub([['Grouped', 'bar'], ['Stacked', 'stackedBar'], ['100% stacked', 'normalizedBar']]) },
            { name: grid.t('chartGroup_pie', 'Pie'), subMenu: sub([['Pie', 'pie'], ['Donut', 'donut'], ['Nightingale rose', 'nightingale']]) },
            { name: grid.t('chart_line', 'Line'), action: req('line') },
            { name: grid.t('chartGroup_area', 'Area'), subMenu: sub([['Area', 'area'], ['Stacked', 'stackedArea'], ['100% stacked', 'normalizedArea']]) },
            { name: grid.t('chartGroup_xy', 'X Y (scatter)'), subMenu: sub([['Scatter', 'scatter'], ['Bubble', 'bubble']]) },
            { name: grid.t('chartGroup_polar', 'Polar'), subMenu: sub([['Radar line', 'radar'], ['Radar area', 'radarArea'], ['Radial bar', 'radialBar']]) },
            { name: grid.t('chartGroup_statistical', 'Statistical'), subMenu: sub([['Histogram', 'histogram'], ['Box plot', 'boxPlot'], ['Range bar', 'rangeBar']]) },
            { name: grid.t('chartGroup_hierarchical', 'Hierarchical'), subMenu: sub([['Treemap', 'treemap'], ['Sunburst', 'sunburst']]) },
            { name: grid.t('chartGroup_specialized', 'Specialized'), subMenu: sub([['Heatmap', 'heatmap'], ['Waterfall', 'waterfall'], ['Gauge', 'gauge']]) },
            { name: grid.t('chartGroup_funnel', 'Funnel'), subMenu: sub([['Funnel', 'funnel'], ['Pyramid', 'pyramid']]) },
            { name: grid.t('chart_combo', 'Combination'), action: req('combo') },
          ],
        });
      }
      const view: MenuItemDef[] = [];
      if (grid.getRowGroupColumns().length || grid.options.treeData) {
        view.push({ name: grid.t('expandAll', 'Expand all'), icon: 'expand', action: () => grid.expandAll() }, { name: grid.t('collapseAll', 'Collapse all'), icon: 'collapse', action: () => grid.collapseAll() });
      }
      view.push({ name: grid.t('autosizeAllColumns', 'Autosize all columns'), action: () => grid.autoSizeAllColumns() }, { name: grid.t('sizeColumnsToFit', 'Size columns to fit'), action: () => grid.sizeColumnsToFit() });
      items.push({ name: grid.t('view', 'View'), icon: 'columns', subMenu: view });
      if (grid.getCurrentUndoSize()) items.push({ name: grid.t('undoEdit', 'Undo edit'), icon: 'undo', shortcut: 'Ctrl+Z', action: () => grid.undoCellEditing() });
      return items.length ? [{ name: '', separator: true }, ...items] : [];
    };
    grid.hooks.contextMenuItems.add(provider);
    return () => grid.hooks.contextMenuItems.delete(provider);
  },
};

/* ------------------------------------------------------------------ *
 * Saved views
 * ------------------------------------------------------------------ */

export interface SavedView {
  name: string;
  savedAt: string;
  state: GridState;
}

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

const VIEW_PREFIX = 'agv1.';
const MAX_VIEW_TOKEN = 64 * 1024;

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(token: string): string {
  const b64 = token.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Decode and check a token from exportView(). Only plain data is accepted; nothing is executed. */
export function parseViewToken(text: string): { name: string; state: GridState } {
  const token = text.trim();
  if (!token.startsWith(VIEW_PREFIX) || token.length > MAX_VIEW_TOKEN) throw new Error('This is not a saved-view link.');
  let data: unknown;
  try {
    data = JSON.parse(fromBase64Url(token.slice(VIEW_PREFIX.length)));
  } catch {
    throw new Error('This saved-view link is damaged.');
  }
  const d = data as { name?: unknown; state?: Partial<GridState> };
  const st = d?.state;
  if (!st || typeof st !== 'object' || st.version !== 1 || !Array.isArray(st.columnState) || (st.filterModel != null && typeof st.filterModel !== 'object')) {
    throw new Error('This saved-view link is damaged.');
  }
  const state: GridState = {
    version: 1,
    columnState: st.columnState.filter((c) => c && typeof c === 'object' && typeof (c as { colId?: unknown }).colId === 'string'),
    filterModel: (st.filterModel ?? {}) as FilterModel,
    quickFilterText: typeof st.quickFilterText === 'string' ? st.quickFilterText.slice(0, 500) : '',
    selectedRowIds: [],
    expandedGroupIds: Array.isArray(st.expandedGroupIds) ? st.expandedGroupIds.filter((x): x is string => typeof x === 'string') : [],
    focusedCell: null,
    ...(st.pagination && typeof st.pagination === 'object' ? { pagination: st.pagination } : {}),
    ...(typeof st.viewMode === 'string' ? { viewMode: st.viewMode } : {}),
  };
  return { name: typeof d.name === 'string' ? d.name : 'Imported view', state };
}

export const SavedViewsModule: GridModule = {
  name: 'SavedViewsModule',
  install(grid: Grid<any>) {
    let storage: Pick<Storage, 'getItem' | 'setItem'>;
    try {
      storage = grid.options.viewStorage ?? globalThis.localStorage ?? memoryStorage();
      storage.getItem('__probe__');
    } catch {
      storage = memoryStorage();
    }
    const key = () => `aurum-grid.views.${grid.options.gridKey ?? 'default'}`;
    const read = (): SavedView[] => {
      try {
        const raw = storage.getItem(key());
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((v) => v && typeof v.name === 'string' && v.state) : [];
      } catch {
        return [];
      }
    };
    const write = (views: SavedView[]) => {
      try {
        storage.setItem(key(), JSON.stringify(views));
      } catch (err) {
        console.warn('Aurum Grid: could not persist saved views', err);
      }
    };
    const api = {
      saveView(name: string): SavedView {
        const clean = name.trim().slice(0, 80);
        if (!clean) throw new Error('View name is required');
        const state = grid.getState();
        state.selectedRowIds = [];
        state.focusedCell = null;
        const view: SavedView = { name: clean, savedAt: new Date().toISOString(), state };
        write([...read().filter((v) => v.name !== clean), view]);
        grid.announce(grid.t('savedView', 'Saved view "{0}"', [clean]));
        return view;
      },
      listViews: () => read(),
      applyView(name: string) {
        const v = read().find((x) => x.name === name);
        if (!v) return false;
        grid.setState(v.state);
        grid.announce(grid.t('appliedView', 'Applied view "{0}"', [name]));
        return true;
      },
      deleteView(name: string) {
        const views = read();
        const next = views.filter((v) => v.name !== name);
        write(next);
        return next.length !== views.length;
      },
      exportView(name: string): string {
        const v = read().find((x) => x.name === name);
        if (!v) throw new Error(`No saved view called "${name}"`);
        return VIEW_PREFIX + toBase64Url(JSON.stringify({ name: v.name, state: v.state }));
      },
      importView(text: string, opts: { name?: string; apply?: boolean } = {}): SavedView {
        const parsed = parseViewToken(text);
        const clean = (opts.name ?? parsed.name).trim().slice(0, 80) || 'Imported view';
        const view: SavedView = { name: clean, savedAt: new Date().toISOString(), state: parsed.state };
        write([...read().filter((v) => v.name !== clean), view]);
        if (opts.apply) grid.setState(view.state);
        grid.announce(grid.t('importedView', 'Imported view "{0}"', [clean]));
        return view;
      },
    };
    Object.assign(grid, api);
    return () => {
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};

/* ------------------------------------------------------------------ *
 * Streaming helpers
 * ------------------------------------------------------------------ */

export interface StreamMessage<T> {
  add?: T[];
  update?: T[];
  remove?: Array<{ id: string } | T>;
  /** upsert: update if the id exists, otherwise add */
  upsert?: T[];
}

/**
 * Batches high-frequency updates into async transactions.
 * `push` accepts upserts; call `dispose` when done.
 */
export function createStreamBuffer<T>(grid: Grid<T>, opts: { getId: (row: T) => string; maxBatch?: number } ) {
  let pending: StreamMessage<T> = { add: [], update: [], remove: [] };
  let disposed = false;
  let received = 0;
  const flush = () => {
    if (disposed) return;
    const tx: RowTransaction<T> = { add: pending.add, update: pending.update, remove: pending.remove };
    pending = { add: [], update: [], remove: [] };
    if (tx.add!.length || tx.update!.length || tx.remove!.length) grid.applyTransactionAsync(tx);
  };
  return {
    push(msg: StreamMessage<T>) {
      if (disposed) return;
      received++;
      for (const row of msg.upsert ?? []) {
        if (grid.getRowNode(opts.getId(row))) pending.update!.push(row);
        else pending.add!.push(row);
      }
      pending.add!.push(...(msg.add ?? []));
      pending.update!.push(...(msg.update ?? []));
      pending.remove!.push(...(msg.remove ?? []));
      if ((pending.update!.length + pending.add!.length) >= (opts.maxBatch ?? 500)) flush();
      else queueMicrotask(flush);
    },
    get received() {
      return received;
    },
    dispose() {
      disposed = true;
    },
  };
}

export type StreamStatus = 'connecting' | 'live' | 'disconnected' | 'error';

/** wss:// is required; ws:// is accepted only for localhost development. */
export function validateStreamUrl(raw: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, error: 'Enter a full WebSocket URL, e.g. wss://feed.example.com/trades.' };
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password) return { ok: false, error: 'Remove credentials from the URL.' };
  if (url.protocol === 'ws:' && !local) return { ok: false, error: 'Insecure endpoint: use wss:// (ws:// is only allowed for localhost).' };
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') return { ok: false, error: 'WebSocket URLs must start with wss://.' };
  return { ok: true, url };
}

/**
 * Connect a grid to a WebSocket that sends JSON StreamMessage payloads.
 * Only ws:// or wss:// URLs are accepted. Messages that fail to parse are counted and dropped.
 */
export function connectWebSocketStream<T>(
  grid: Grid<T>,
  url: string,
  opts: { getId: (row: T) => string; onStatus?: (s: StreamStatus, detail?: string) => void; parse?: (raw: string) => StreamMessage<T> },
): { close: () => void; stats: () => { messages: number; errors: number } } {
  const check = validateStreamUrl(url);
  if (!check.ok) {
    opts.onStatus?.('error', check.error);
    return { close: () => {}, stats: () => ({ messages: 0, errors: 0 }) };
  }
  const parsed = check.url;
  const buf = createStreamBuffer(grid, { getId: opts.getId });
  let errors = 0;
  opts.onStatus?.('connecting');
  const ws = new WebSocket(parsed.toString());
  ws.onopen = () => opts.onStatus?.('live');
  ws.onerror = () => opts.onStatus?.('error', 'Connection error');
  ws.onclose = () => opts.onStatus?.('disconnected');
  ws.onmessage = (ev) => {
    if (typeof ev.data !== 'string' || ev.data.length > 5_000_000) {
      errors++;
      return;
    }
    try {
      const msg = opts.parse ? opts.parse(String(ev.data)) : (JSON.parse(String(ev.data)) as StreamMessage<T>);
      buf.push(msg);
    } catch {
      errors++;
    }
  };
  return {
    close: () => {
      buf.dispose();
      ws.close();
    },
    stats: () => ({ messages: buf.received, errors }),
  };
}

/* ------------------------------------------------------------------ *
 * Server-side datasource helper
 * ------------------------------------------------------------------ */

export interface ServerRequest {
  startRow: number;
  endRow: number;
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  quickFilterText: string;
  signal: AbortSignal;
}

/**
 * Builds an infinite-row-model datasource from an async fetcher. The fetcher
 * receives sort/filter state so the server can do the heavy lifting.
 */
export function createServerSideDatasource<T>(fetcher: (req: ServerRequest) => Promise<{ rows: T[]; lastRow?: number }>, opts: { timeoutMs?: number } = {}): IDatasource<T> {
  const controllers = new Set<AbortController>();
  return {
    getRows(p) {
      const ctrl = new AbortController();
      controllers.add(ctrl);
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
      fetcher({ startRow: p.startRow, endRow: p.endRow, sortModel: p.sortModel, filterModel: p.filterModel, quickFilterText: p.quickFilterText, signal: ctrl.signal })
        .then((res) => p.successCallback(res.rows, res.lastRow))
        .catch((err) => p.failCallback(ctrl.signal.aborted ? new Error('Request timed out') : err))
        .finally(() => {
          clearTimeout(timer);
          controllers.delete(ctrl);
        });
    },
    destroy() {
      for (const c of controllers) c.abort();
      controllers.clear();
    },
  };
}
