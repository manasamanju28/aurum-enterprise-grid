import type { Grid, GridModule, GridState, IDatasource, MenuItemDef, RowTransaction, FilterModel, SortModelItem } from '@a-grid/core';

/* ------------------------------------------------------------------ *
 * Context menu
 * ------------------------------------------------------------------ */

declare module '@a-grid/core' {
  interface GridOptions<T> {
    /** Called by the context menu "Chart" action with the current range/selection. */
    onChartRequest?: (params: { api: Grid<T>; source: 'range' | 'selection' }) => void;
    /** Storage key for saved views (defaults to "default"). */
    gridKey?: string;
    viewStorage?: Pick<Storage, 'getItem' | 'setItem'>;
  }
  interface Grid<T> {
    saveView(name: string): SavedView;
    listViews(): SavedView[];
    applyView(name: string): boolean;
    deleteView(name: string): boolean;
  }
}

export const ContextMenuModule: GridModule = {
  name: 'ContextMenuModule',
  install(grid: Grid<any>) {
    const provider = (params: { defaultItems: MenuItemDef[] }): MenuItemDef[] => {
      const g = grid as any;
      // Excel and PDF join the core "Export" submenu so related actions stay together.
      const exportMenu = params.defaultItems.find((i) => i.name === 'Export' && i.subMenu);
      if (exportMenu?.subMenu) {
        if (typeof g.exportDataAsExcel === 'function') exportMenu.subMenu.splice(1, 0, { name: 'Excel (.xlsx)', action: () => g.exportDataAsExcel() });
        if (typeof g.exportDataAsPdf === 'function') exportMenu.subMenu.push({ name: '', separator: true }, { name: 'Print / Save as PDF', action: () => g.exportDataAsPdf() });
      }
      const items: MenuItemDef[] = [];
      if (grid.options.onChartRequest) {
        const ranged = typeof g.getCellRanges === 'function' && g.getCellRanges().length > 0;
        items.push({
          name: ranged ? 'Chart selected range' : 'Chart selected rows', icon: 'chart',
          disabled: !ranged && !grid.getSelectedNodes().length,
          action: () => grid.options.onChartRequest!({ api: grid, source: ranged ? 'range' : 'selection' }),
        });
      }
      const view: MenuItemDef[] = [];
      if (grid.getRowGroupColumns().length || grid.options.treeData) {
        view.push({ name: 'Expand all', icon: 'expand', action: () => grid.expandAll() }, { name: 'Collapse all', icon: 'collapse', action: () => grid.collapseAll() });
      }
      view.push({ name: 'Autosize all columns', action: () => grid.autoSizeAllColumns() }, { name: 'Size columns to fit', action: () => grid.sizeColumnsToFit() });
      items.push({ name: 'View', icon: 'columns', subMenu: view });
      if (grid.getCurrentUndoSize()) items.push({ name: 'Undo edit', icon: 'undo', shortcut: 'Ctrl+Z', action: () => grid.undoCellEditing() });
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
    const key = () => `a-grid.views.${grid.options.gridKey ?? 'default'}`;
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
        console.warn('A Grid: could not persist saved views', err);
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
        grid.announce(`Saved view "${clean}"`);
        return view;
      },
      listViews: () => read(),
      applyView(name: string) {
        const v = read().find((x) => x.name === name);
        if (!v) return false;
        grid.setState(v.state);
        grid.announce(`Applied view "${name}"`);
        return true;
      },
      deleteView(name: string) {
        const views = read();
        const next = views.filter((v) => v.name !== name);
        write(next);
        return next.length !== views.length;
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
