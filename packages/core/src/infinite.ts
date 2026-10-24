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
  private maxConcurrent = 2;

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
    return Math.max(this.blockSize, this.maxLoaded + this.blockSize);
  }

  isLastRowKnown(): boolean {
    return this.lastRow != null;
  }

  getRow(index: number): RowNode<T> {
    const b = Math.floor(index / this.blockSize);
    const block = this.blocks.get(b);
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
    this.pump();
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
    this.maxLoaded = 0;
  }

  /** Retry failed blocks and reload loaded ones in place. */
  refresh(): void {
    for (const [b, block] of this.blocks) {
      if (block.state !== 'loading') this.blocks.delete(b);
    }
  }

  destroy(): void {
    this.generation++;
    this.queue = [];
    this.datasource?.destroy?.();
  }
}
