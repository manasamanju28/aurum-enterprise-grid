import type { RowNode } from './row-node.js';
import type { ColumnVO, FilterModel, GridOptions, SortModelItem } from './types.js';

/** What the grid needs from any lazily loaded row model (infinite or server-side). */
export interface LazyRowModel<T = any> {
  getRowCount(): number;
  getRow(index: number): RowNode<T>;
  getLoadedNodes(): RowNode<T>[];
  isLastRowKnown(): boolean;
  getBlockStates(): Record<number, string>;
  purge(): void;
  refresh(): void;
  destroy(): void;
}

/** What the grid gives the server-side row model (supplied by @aurum-grid/enterprise). */
export interface ServerSideHost<T> {
  options: GridOptions<T>;
  api: unknown;
  getSortModel(): SortModelItem[];
  getFilterModel(): FilterModel;
  getRowGroupCols(): ColumnVO[];
  getValueCols(): ColumnVO[];
  onBlockLoaded(): void;
  onBlockFailed(error: unknown): void;
}

export interface ServerSideCacheState {
  route: string[];
  rowCount: number;
  lastRowKnown: boolean;
  blocks: Record<number, string>;
}

/** The server-side row model as the grid uses it. */
export interface ServerSideModel<T = any> extends LazyRowModel<T> {
  onExpandedChanged(node: RowNode<T>): void;
  setAllExpanded(expanded: boolean): void;
  resetGrouping(): void;
  refreshServerSide(params?: { route?: string[]; purge?: boolean }): void;
  getCacheState(): ServerSideCacheState[];
}

export type ServerSideModelFactory = <T>(host: ServerSideHost<T>) => ServerSideModel<T>;
