/*
 * Aurum Grid Enterprise: server-side row model. Licensed under the Aurum Grid Enterprise licence.
 */
import {
  RowNode,
  type ColumnVO,
  type GridModule,
  type IServerSideDatasource,
  type IServerSideGetRowsRequest,
  type ServerSideHost,
  type ServerSideModel,
  type ServerSideTransaction,
  type ServerSideTransactionResult,
} from '@aurum-grid/core';

interface Block<T> {
  state: 'loading' | 'loaded' | 'failed';
  nodes: RowNode<T>[];
  /** Set while a loaded block is being reloaded in place: old rows stay on screen. */
  reloading?: boolean;
  error?: unknown;
}

/** One block cache: the top level, or the children of one expanded group. */
class Store<T> {
  blocks = new Map<number, Block<T>>();
  stubs = new Map<number, RowNode<T>>();
  generation = 0;
  lastRow: number | null = null;
  maxLoaded = 0;
  /** refreshServerSide is waiting on this store: storeRefreshed fires when its blocks are loaded */
  refreshing = false;

  constructor(
    readonly id: string,
    readonly level: number,
    readonly groupKeys: string[],
    readonly parentNode: RowNode<T>,
  ) {}

  rowCount(blockSize: number): number {
    if (this.lastRow != null) return this.lastRow;
    if (this.maxLoaded === 0) return this.level === 0 ? blockSize : 1;
    return this.maxLoaded + blockSize;
  }

  loadedNode(index: number, blockSize: number): RowNode<T> | undefined {
    const b = Math.floor(index / blockSize);
    const block = this.blocks.get(b);
    if (!block || (block.state !== 'loaded' && !block.reloading)) return undefined;
    return block.nodes[index - b * blockSize];
  }

  /** Loaded nodes in index order. */
  loaded(): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    for (const b of [...this.blocks.keys()].sort((a, c) => a - c)) {
      const block = this.blocks.get(b)!;
      if (block.state === 'loaded' || block.reloading) out.push(...block.nodes);
    }
    return out;
  }

  purge(): void {
    this.generation++;
    this.blocks.clear();
    this.stubs.clear();
    this.lastRow = null;
    this.maxLoaded = 0;
  }
}

interface Segment<T> {
  store: Store<T>;
  /** First and one-past-last index inside the store. */
  from: number;
  to: number;
  /** Display index of `from`. */
  start: number;
}

/**
 * Server-side row model (AG Grid compatible `rowModelType: 'serverSide'`).
 *
 * Rows are loaded in blocks from `serverSideDatasource.getRows()`. Grouping, sorting,
 * filtering and aggregation happen on the server: each request carries `rowGroupCols`,
 * `groupKeys` (the path of the group being opened), `sortModel` and `filterModel`.
 * Every expanded group gets its own block cache, loaded only when it is opened.
 * Display indexes are resolved through a list of segments and a binary search, so
 * the cost does not grow with the total number of rows on the server.
 */
export class ServerSideRowModel<T = any> implements ServerSideModel<T> {
  private root: Store<T>;
  private stores = new Map<string, Store<T>>();
  private expandedIds = new Set<string>();
  private segments: Segment<T>[] | null = null;
  private total = 0;
  private inFlight = 0;
  private queue: Array<{ store: Store<T>; block: number }> = [];
  private maxConcurrent = 2;
  private epoch = 0;

  constructor(private host: ServerSideHost<T>) {
    this.root = this.makeRoot();
  }

  private makeRoot(): Store<T> {
    const top = new RowNode<T>('ROOT_NODE_ID');
    top.level = -1;
    top.expanded = true;
    const s = new Store<T>('', 0, [], top);
    this.stores.set('', s);
    return s;
  }

  get blockSize(): number {
    return this.host.options.cacheBlockSize ?? 100;
  }

  get datasource(): IServerSideDatasource<T> | undefined {
    return this.host.options.serverSideDatasource;
  }

  /* ---------------- display index <-> node ---------------- */

  private build(): Segment<T>[] {
    if (this.segments) return this.segments;
    const out: Segment<T>[] = [];
    let pos = 0;
    const groupDepth = this.host.getRowGroupCols().length;
    const walk = (store: Store<T>) => {
      const count = store.rowCount(this.blockSize);
      let from = 0;
      if (store.level < groupDepth || this.treeMode()) {
        const open: Array<{ i: number; node: RowNode<T> }> = [];
        for (const [b, block] of store.blocks) {
          if (block.state !== 'loaded' && !block.reloading) continue;
          block.nodes.forEach((n, j) => {
            if (n.group && n.expanded) open.push({ i: b * this.blockSize + j, node: n });
          });
        }
        open.sort((a, c) => a.i - c.i);
        for (const { i, node } of open) {
          if (i >= count) break;
          out.push({ store, from, to: i + 1, start: pos });
          pos += i + 1 - from;
          from = i + 1;
          walk(this.childStore(node, store));
        }
      }
      if (count > from) {
        out.push({ store, from, to: count, start: pos });
        pos += count - from;
      }
    };
    walk(this.root);
    this.total = pos;
    this.segments = out;
    return out;
  }

  /** Server-side tree data: any row can be a group (isServerSideGroup), at any depth. */
  private treeMode(): boolean {
    const o = this.host.options;
    return !!o.treeData && typeof o.isServerSideGroup === 'function';
  }

  private pivotActive(): boolean {
    return this.host.isPivotMode() && this.host.getPivotCols().length > 0;
  }

  private invalidate(): void {
    this.segments = null;
  }

  getRowCount(): number {
    this.build();
    return this.total;
  }

  isLastRowKnown(): boolean {
    return this.root.lastRow != null;
  }

  getRow(index: number): RowNode<T> {
    const segs = this.build();
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segs[mid].start <= index) lo = mid;
      else hi = mid - 1;
    }
    const seg = segs[lo];
    const local = seg ? seg.from + (index - seg.start) : index;
    const store = seg?.store ?? this.root;
    const node = store.loadedNode(local, this.blockSize);
    const b = Math.floor(local / this.blockSize);
    if (!store.blocks.has(b)) this.request(store, b);
    if (node) {
      node.rowIndex = index;
      return node;
    }
    let stub = store.stubs.get(local);
    if (!stub) {
      stub = new RowNode<T>(`stub_${store.id}_${local}`);
      stub.stub = true;
      stub.level = store.level;
      stub.parent = store.parentNode;
      store.stubs.set(local, stub);
    }
    stub.failed = store.blocks.get(b)?.state === 'failed';
    stub.rowIndex = index;
    return stub;
  }

  /** All loaded rows (group and leaf) in display order, collapsed groups' cached children excluded. */
  getLoadedNodes(): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    const walk = (store: Store<T>) => {
      for (const n of store.loaded()) {
        out.push(n);
        if (n.group && n.expanded) {
          const child = this.stores.get(n.id);
          if (child) walk(child);
        }
      }
    };
    walk(this.root);
    return out;
  }

  getBlockStates(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const [k, v] of this.root.blocks) out[k] = v.state;
    return out;
  }

  /** Block states of every store, keyed by the store's route (`''` for the top level). */
  /** Grand total values from the server (top-level success({ grandTotalData })). */
  private grandTotal: Record<string, unknown> | null = null;

  getGrandTotalData(): Record<string, unknown> | null {
    return this.grandTotal;
  }

  getCacheState(): Array<{ route: string[]; rowCount: number; lastRowKnown: boolean; blocks: Record<number, string> }> {
    return [...this.stores.values()].map((s) => {
      const blocks: Record<number, string> = {};
      for (const [k, v] of s.blocks) blocks[k] = v.reloading ? 'reloading' : v.state;
      return { route: [...s.groupKeys], rowCount: s.rowCount(this.blockSize), lastRowKnown: s.lastRow != null, blocks };
    });
  }

  /* ---------------- groups ---------------- */

  private childStore(node: RowNode<T>, parent: Store<T>): Store<T> {
    let s = this.stores.get(node.id);
    if (!s) {
      s = new Store<T>(node.id, parent.level + 1, [...parent.groupKeys, node.key ?? ''], node);
      this.stores.set(node.id, s);
    }
    return s;
  }

  /** Call after a group node's `expanded` flag changes. */
  onExpandedChanged(node: RowNode<T>): void {
    if (node.expanded) this.expandedIds.add(node.id);
    else this.expandedIds.delete(node.id);
    this.invalidate();
  }

  /** Expand or collapse every loaded group. */
  setAllExpanded(expanded: boolean): void {
    for (const s of this.stores.values()) {
      for (const n of s.loaded()) {
        if (!n.group) continue;
        n.expanded = expanded;
        if (expanded) this.expandedIds.add(n.id);
        else this.expandedIds.delete(n.id);
      }
    }
    this.invalidate();
  }

  /** Find the store for a route of group keys (`[]` is the top level). */
  private storeFor(route: string[]): Store<T> | undefined {
    for (const s of this.stores.values()) {
      if (s.groupKeys.length === route.length && s.groupKeys.every((k, i) => k === route[i])) return s;
    }
    return undefined;
  }

  /* ---------------- loading ---------------- */

  private request(store: Store<T>, b: number): void {
    if (!this.datasource) return;
    store.blocks.set(b, { state: 'loading', nodes: [] });
    this.queue.push({ store, block: b });
    this.pump();
  }

  private pump(): void {
    while (this.inFlight < this.maxConcurrent && this.queue.length) {
      const { store, block } = this.queue.shift()!;
      this.load(store, block);
    }
  }

  private load(store: Store<T>, b: number): void {
    const ds = this.datasource;
    if (!ds) return;
    const gen = store.generation;
    const epoch = this.epoch;
    const startRow = b * this.blockSize;
    const endRow = startRow + this.blockSize;
    const rowGroupCols = this.treeMode() ? [] : this.host.getRowGroupCols();
    const pivot = !this.treeMode() && this.pivotActive();
    const request: IServerSideGetRowsRequest = {
      startRow,
      endRow,
      rowGroupCols,
      valueCols: this.host.getValueCols(),
      pivotCols: pivot ? this.host.getPivotCols() : [],
      pivotMode: pivot,
      groupKeys: [...store.groupKeys],
      filterModel: this.host.getFilterModel(),
      sortModel: this.host.getSortModel(),
    };
    let settled = false;
    this.inFlight++;
    const done = () => {
      settled = true;
      this.inFlight--;
      this.pump();
    };
    const stale = () => gen !== store.generation || epoch !== this.epoch;
    const fail = (err: unknown) => {
      if (settled) return;
      done();
      if (stale()) return;
      const prev = store.blocks.get(b);
      if (prev?.reloading) prev.reloading = false;
      else store.blocks.set(b, { state: 'failed', nodes: [], error: err });
      this.invalidate();
      this.host.onBlockFailed(err);
    };
    try {
      ds.getRows({
        request,
        parentNode: store.parentNode,
        api: this.host.api,
        success: ({ rowData, rowCount, pivotResultFields, grandTotalData }) => {
          if (settled) return;
          done();
          if (stale()) return;
          if (store.level === 0 && grandTotalData) this.grandTotal = grandTotalData as Record<string, unknown>;
          if (pivot && pivotResultFields) this.setPivotFields(pivotResultFields);
          const nodes = rowData.map((data, i) => this.makeNode(store, rowGroupCols, data, startRow + i));
          store.blocks.set(b, { state: 'loaded', nodes });
          for (let i = 0; i < rowData.length; i++) store.stubs.delete(startRow + i);
          store.maxLoaded = Math.max(store.maxLoaded, startRow + rowData.length);
          if (rowCount != null && rowCount >= 0) store.lastRow = rowCount;
          else if (rowData.length < this.blockSize) store.lastRow = startRow + rowData.length;
          this.invalidate();
          this.host.onBlockLoaded();
          if (store.refreshing && ![...store.blocks.values()].some((bl) => bl.state === 'loading')) {
            store.refreshing = false;
            (this.host.api as { dispatch?: (t: string, e: unknown) => void } | undefined)?.dispatch?.('storeRefreshed', { route: store.groupKeys, success: true });
          }
        },
        fail: () => fail(new Error('Server-side datasource failed to load rows')),
      });
    } catch (err) {
      fail(err);
    }
  }

  private makeNode(store: Store<T>, rowGroupCols: ColumnVO[], data: T, index: number): RowNode<T> {
    const o = this.host.options;
    if (this.treeMode()) return this.makeTreeNode(store, data, index);
    const isGroup = store.level < rowGroupCols.length;
    if (isGroup) {
      const col = rowGroupCols[store.level];
      const raw = (data as Record<string, unknown>)?.[col.field ?? col.id];
      const key = raw == null ? '' : String(raw);
      const id = [...store.groupKeys, key].map((k) => k.split('\u0001').join('')).join('\u0001') || `group_${index}`;
      const n = new RowNode<T>(`g\u0002${id}`);
      n.group = true;
      n.key = key;
      n.field = col.id;
      n.level = store.level;
      n.parent = store.parentNode;
      n.aggData = { ...(data as Record<string, unknown>) };
      n.sourceIndex = index;
      const cc = o.getChildCount ? o.getChildCount(data) : (data as Record<string, unknown>)?.childCount;
      n.serverChildCount = typeof cc === 'number' && Number.isFinite(cc) ? cc : null;
      // In pivot mode the deepest group level is the bottom of the report: it has no rows to open.
      if (this.pivotActive() && store.level === rowGroupCols.length - 1) n.leafGroup = true;
      const route = [...store.groupKeys, key];
      if (this.expandedIds.has(n.id)) n.expanded = true;
      else if (o.isServerSideGroupOpenByDefault?.({ data, rowNode: n, route })) {
        n.expanded = true;
        this.expandedIds.add(n.id);
      }
      return n;
    }
    const id = o.getRowId
      ? o.getRowId({ data, parentKeys: [...store.groupKeys], level: store.level })
      : `${store.id ? store.id + '\u0001' : ''}${index}`;
    const n = new RowNode<T>(id, data);
    n.level = store.level;
    n.parent = store.parentNode;
    n.sourceIndex = index;
    return n;
  }

  private makeTreeNode(store: Store<T>, data: T, index: number): RowNode<T> {
    const o = this.host.options;
    const isGroup = !!o.isServerSideGroup?.(data);
    const key = isGroup ? String(o.getServerSideGroupKey?.(data) ?? index) : undefined;
    const id = o.getRowId
      ? o.getRowId({ data, parentKeys: [...store.groupKeys], level: store.level })
      : `t\u0002${[...store.groupKeys, key ?? `#${index}`].join('\u0001')}`;
    const n = new RowNode<T>(id, data);
    n.level = store.level;
    n.parent = store.parentNode;
    n.sourceIndex = index;
    if (isGroup) {
      n.group = true;
      n.key = key!;
      const cc = o.getChildCount ? o.getChildCount(data) : (data as Record<string, unknown>)?.childCount;
      n.serverChildCount = typeof cc === 'number' && Number.isFinite(cc) ? cc : null;
      if (this.expandedIds.has(n.id)) n.expanded = true;
      else if (o.isServerSideGroupOpenByDefault?.({ data, rowNode: n, route: [...store.groupKeys, key!] })) {
        n.expanded = true;
        this.expandedIds.add(n.id);
      }
    } else {
      n.key = String(o.getServerSideGroupKey?.(data) ?? '');
    }
    return n;
  }

  /* ---------------- pivot ---------------- */

  private pivotFieldsKey = '';

  private setPivotFields(fields: string[]): void {
    const k = fields.join('\u0000');
    if (k === this.pivotFieldsKey) return;
    this.pivotFieldsKey = k;
    this.host.onPivotResultFields(fields);
  }

  /** Pivot mode or pivot columns changed: drop the result columns and reload. */
  resetPivot(): void {
    this.pivotFieldsKey = '';
    this.host.onPivotResultFields(null);
    this.expandedIds.clear();
    this.purge();
  }

  /* ---------------- transactions ---------------- */

  /**
   * AG Grid's applyServerSideTransaction: the server has already changed its data; this applies the
   * same change to the rows the browser holds, without reloading. Needs getRowId for update / remove.
   */
  applyTransaction(tx: ServerSideTransaction<T>): ServerSideTransactionResult<T> {
    const res: ServerSideTransactionResult<T> = { status: 'Success', add: [], update: [], remove: [] };
    const store = this.storeFor(tx.route ?? []);
    if (!store || (store.blocks.size === 0 && store.lastRow == null)) return { ...res, status: 'StoreNotFound' };
    if ([...store.blocks.values()].some((b) => b.state === 'loading' && !b.reloading)) return { ...res, status: 'StoreLoading' };
    const o = this.host.options;
    const idOf = (d: T) => o.getRowId?.({ data: d, parentKeys: [...store.groupKeys], level: store.level });
    // updates: in place
    if (tx.update?.length) {
      const byId = new Map<string, RowNode<T>>();
      for (const n of store.loaded()) byId.set(n.id, n);
      for (const d of tx.update) {
        const id = idOf(d);
        const n = id != null ? byId.get(id) : undefined;
        if (!n) continue;
        if (n.group && this.treeMode() === false) n.aggData = { ...(d as Record<string, unknown>) };
        else n.data = d;
        res.update.push(n);
      }
    }
    if (!tx.add?.length && !tx.remove?.length) {
      this.invalidate();
      return res;
    }
    // Adds and removes shift every index after them. Rebuild the loaded rows from the start of the
    // store (the run of loaded blocks from block 0), drop blocks past that run (they reload at their
    // new positions when scrolled to) and adjust the row count.
    const prefix: RowNode<T>[] = [];
    for (let b = 0; store.blocks.get(b)?.state === 'loaded'; b++) prefix.push(...store.blocks.get(b)!.nodes);
    const wasComplete = store.lastRow != null && prefix.length >= store.lastRow;
    const removeIds = new Set((tx.remove ?? []).map(idOf).filter((x): x is string => x != null));
    const rows = prefix.filter((n) => {
      if (!removeIds.has(n.id)) return true;
      res.remove.push(n);
      return false;
    });
    // Removes we could not see are further down; the server has removed them, so the count drops too.
    const unseenRemoves = wasComplete ? 0 : removeIds.size - res.remove.length;
    let added = 0;
    if (tx.add?.length) {
      const at = Math.max(0, tx.addIndex ?? (wasComplete ? rows.length : Number.POSITIVE_INFINITY));
      const nodes = tx.add.map((d, i) => this.makeNode(store, this.host.getRowGroupCols(), d, Math.min(at, rows.length) + i));
      added = nodes.length;
      res.add.push(...nodes);
      // Rows added past what is loaded are counted, and appear when that part loads.
      if (at <= rows.length) rows.splice(at, 0, ...nodes);
    }
    store.blocks.clear();
    store.stubs.clear();
    const bs = this.blockSize;
    const newTotal = store.lastRow != null ? Math.max(0, store.lastRow + added - res.remove.length - unseenRemoves) : null;
    for (let i = 0; i * bs < rows.length; i++) {
      const chunk = rows.slice(i * bs, (i + 1) * bs);
      const isLast = (i + 1) * bs >= rows.length;
      // A short final chunk is only kept when it really is the end of the data.
      if (isLast && chunk.length < bs && !(newTotal != null && i * bs + chunk.length >= newTotal)) break;
      store.blocks.set(i, { state: 'loaded', nodes: chunk });
      chunk.forEach((n, j) => { n.sourceIndex = i * bs + j; });
    }
    store.lastRow = newTotal;
    store.maxLoaded = [...store.blocks.values()].reduce((a, b) => a + b.nodes.length, 0);
    if (store.parentNode.serverChildCount != null) {
      store.parentNode.serverChildCount = Math.max(0, store.parentNode.serverChildCount + added - res.remove.length - unseenRemoves);
    }
    this.invalidate();
    return res;
  }

  /* ---------------- refresh ---------------- */

  /** Reload everything from the server (sort, filter or grouping changed). */
  purge(): void {
    this.epoch++;
    this.queue = [];
    for (const s of this.stores.values()) s.purge();
    this.stores.clear();
    this.root = this.makeRoot();
    this.invalidate();
  }

  /** Grouping changed: purge and forget which groups were open. */
  resetGrouping(): void {
    this.expandedIds.clear();
    this.purge();
  }

  /** Reload loaded blocks in place (old rows stay visible until new ones arrive); retry failed ones. */
  refresh(): void {
    this.refreshServerSide();
  }

  /**
   * AG Grid's `refreshServerSide({ route, purge })`. Without `route` the top level and every
   * open group reload; with `purge: true` the affected caches are emptied first (loading rows show).
   */
  refreshServerSide(params: { route?: string[]; purge?: boolean } = {}): void {
    const targets: Store<T>[] = [];
    if (params.route) {
      const s = this.storeFor(params.route);
      if (!s) return;
      const prefix = params.route;
      for (const st of this.stores.values()) {
        if (st.groupKeys.length >= prefix.length && prefix.every((k, i) => st.groupKeys[i] === k)) targets.push(st);
      }
    } else targets.push(...this.stores.values());
    for (const s of targets) {
      s.refreshing = true;
      if (params.purge) {
        s.purge();
        continue;
      }
      s.generation++;
      this.queue = this.queue.filter((q) => q.store !== s);
      for (const [b, block] of [...s.blocks]) {
        if (block.state === 'loaded') {
          block.reloading = true;
          block.state = 'loading';
          this.queue.push({ store: s, block: b });
        } else s.blocks.delete(b);
      }
    }
    this.invalidate();
    this.pump();
  }

  destroy(): void {
    this.epoch++;
    this.queue = [];
    this.datasource?.destroy?.();
  }
}

/** `rowModelType: 'serverSide'`. */
export const ServerSideRowModelModule: GridModule = {
  name: 'ServerSideRowModel',
  provides: { serverSideRowModel: <T>(host: ServerSideHost<T>) => new ServerSideRowModel<T>(host) },
  install() {},
};
