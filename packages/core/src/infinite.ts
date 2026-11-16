import { RowNode } from './row-node.js';
import type { FilterModel, GridOptions, IDatasource, SortModelItem } from './types.js';

interface Block<T> {
  state: 'loading' | 'loaded' | 'failed';
  nodes: RowNode<T>[];
  error?: unknown;
}

export interface InfiniteHost<T> {
  options: GridOptions<T>;
  getSortModel(): SortModelItem[];
  getFilterModel(): FilterModel;
  onBlockLoaded(): void;
  onBlockFailed(error: unknown): void;
}

/** Lazily loads blocks of rows from an IDatasource as the user scrolls. */
export class InfiniteRowModel<T = any> {
  private blocks = new Map<number, Block<T>>();
  private stubs = new Map<number, RowNode<T>>();
  private generation = 0;
  private lastRow: number | null = null;
  private maxLoaded = 0;
  private inFlight = 0;
  private queue: number[] = [];
  private lastUsed = new Map<number, number>();
  private useTick = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  /** gridOptions.maxConcurrentDatasourceRequests (default 2; -1 = no limit). */
  private get maxConcurrent(): number {
    const m = this.host.options.maxConcurrentDatasourceRequests ?? 2;
    return m < 0 ? Infinity : Math.max(1, m);
  }

  constructor(private host: InfiniteHost<T>) {}

  get blockSize(): number {
    return this.host.options.cacheBlockSize ?? 100;
  }

  get datasource(): IDatasource<T> | undefined {
    return this.host.options.datasource;
  }

  getRowCount(): number {
    if (this.lastRow != null) return this.lastRow;
    if (this.datasource?.rowCount != null) return this.datasource.rowCount;
    if (this.setCount != null) return this.setCount;
    // infiniteInitialRowCount (default 1) rows before anything loads; cacheOverflowSize extra rows past the loaded ones
    const initial = this.host.options.infiniteInitialRowCount ?? this.blockSize;
    if (!this.maxLoaded) return Math.max(1, initial);
    const overflow = this.host.options.cacheOverflowSize ?? 1;
    return this.maxLoaded + Math.max(1, overflow) * (this.host.options.cacheOverflowSize != null ? 1 : this.blockSize);
  }

  private setCount: number | null = null;

  /** api.setRowCount: the row count, and whether it is the last row. */
  setRowCount(rowCount: number, maxRowFound?: boolean): void {
    if (maxRowFound) this.lastRow = rowCount;
    else {
      this.lastRow = null;
      this.setCount = rowCount;
    }
  }

  isLastRowKnown(): boolean {
    return this.lastRow != null;
  }

  getRow(index: number): RowNode<T> {
    const b = Math.floor(index / this.blockSize);
    const block = this.blocks.get(b);
    this.lastUsed.set(b, ++this.useTick);
    if (!block) this.request(b);
    const node = block?.state === 'loaded' ? block.nodes[index - b * this.blockSize] : undefined;
    if (node) {
      node.rowIndex = index;
      return node;
    }
    let stub = this.stubs.get(index);
    if (!stub) {
      stub = new RowNode<T>(`stub_${index}`);
      stub.stub = true;
      this.stubs.set(index, stub);
    }
    stub.failed = block?.state === 'failed';
    stub.rowIndex = index;
    return stub;
  }

  getLoadedNodes(): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    for (const b of [...this.blocks.keys()].sort((a, c) => a - c)) {
      const block = this.blocks.get(b)!;
      if (block.state === 'loaded') out.push(...block.nodes);
    }
    return out;
  }

  getBlockStates(): Record<number, string> {
    const out: Record<number, string> = {};
    for (const [k, v] of this.blocks) out[k] = v.state;
    return out;
  }

  private request(b: number): void {
    if (!this.datasource) return;
    this.blocks.set(b, { state: 'loading', nodes: [] });
    this.queue.push(b);
    this.evict();
    // blockLoadDebounceMillis: wait while the user scrolls fast, then load
    const wait = this.host.options.blockLoadDebounceMillis ?? 0;
    if (wait > 0) {
      if (this.debounceTimer) clearTimeout(this.debounceTimer);
      this.debounceTimer = setTimeout(() => {
        this.debounceTimer = null;
        this.pump();
      }, wait);
    } else this.pump();
  }

  /** maxBlocksInCache: drop the least recently used loaded blocks beyond the limit. */
  private evict(): void {
    const max = this.host.options.maxBlocksInCache;
    if (max == null || max < 1) return;
    const loaded = [...this.blocks.entries()].filter(([, v]) => v.state !== 'loading');
    if (this.blocks.size <= max) return;
    loaded.sort((a, c) => (this.lastUsed.get(a[0]) ?? 0) - (this.lastUsed.get(c[0]) ?? 0));
    for (const [b] of loaded.slice(0, this.blocks.size - max)) {
      this.blocks.delete(b);
      this.lastUsed.delete(b);
    }
  }

  private pump(): void {
    while (this.inFlight < this.maxConcurrent && this.queue.length) {
      const b = this.queue.shift()!;
      this.load(b);
    }
  }

  private load(b: number): void {
    const ds = this.datasource;
    if (!ds) return;
    const gen = this.generation;
    const startRow = b * this.blockSize;
    const endRow = startRow + this.blockSize;
    let settled = false;
    this.inFlight++;
    const done = () => {
      settled = true;
      this.inFlight--;
      this.pump();
    };
    try {
      ds.getRows({
        startRow,
        endRow,
        sortModel: this.host.getSortModel(),
        filterModel: this.host.getFilterModel(),
        quickFilterText: this.host.options.quickFilterText ?? '',
        successCallback: (rows, lastRow) => {
          if (settled) return;
          done();
          if (gen !== this.generation) return;
          const getRowId = this.host.options.getRowId;
          const nodes = rows.map((data, i) => {
            const n = new RowNode<T>(getRowId ? getRowId({ data }) : String(startRow + i), data);
            n.rowIndex = startRow + i;
            n.sourceIndex = startRow + i;
            return n;
          });
          this.blocks.set(b, { state: 'loaded', nodes });
          this.maxLoaded = Math.max(this.maxLoaded, startRow + rows.length);
          if (lastRow != null && lastRow >= 0) this.lastRow = lastRow;
          else if (rows.length < this.blockSize) this.lastRow = startRow + rows.length;
          this.host.onBlockLoaded();
        },
        failCallback: (err) => {
          if (settled) return;
          done();
          if (gen !== this.generation) return;
          this.blocks.set(b, { state: 'failed', nodes: [], error: err });
          this.host.onBlockFailed(err);
        },
      });
    } catch (err) {
      if (!settled) {
        done();
        this.blocks.set(b, { state: 'failed', nodes: [], error: err });
        this.host.onBlockFailed(err);
      }
    }
  }

  /** Reload everything (e.g. after sort / filter change). */
  purge(): void {
    this.generation++;
    this.blocks.clear();
    this.stubs.clear();
    this.queue = [];
    this.lastRow = null;
    this.setCount = null;
    this.maxLoaded = 0;
  }

  /** Retry failed blocks and reload loaded ones in place. */
  refresh(): void {
    for (const [b, block] of this.blocks) {
      if (block.state !== 'loading') this.blocks.delete(b);
    }
  }

  destroy(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.generation++;
    this.queue = [];
    this.datasource?.destroy?.();
  }
}
