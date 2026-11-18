import type { RowNode } from './row-node.js';
import type { ColumnVO, FilterModel, GridOptions, ServerSideTransaction, ServerSideTransactionResult, SortModelItem } from './types.js';

/** What the grid needs from any lazily loaded row model (infinite or server-side). */
export interface LazyRowModel<T = any> {
  getRowCount(): number;
  getRow(index: number): RowNode<T>;
  getLoadedNodes(): RowNode<T>[];
  isLastRowKnown(): boolean;
  /** api.setRowCount (infinite model). */
  setRowCount?(rowCount: number, maxRowFound?: boolean): void;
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
  /** Columns with `pivot: true`, when pivot mode is on. */
  getPivotCols(): ColumnVO[];
  isPivotMode(): boolean;
  /** The server returned pivot result fields (or null when pivoting stops). */
  onPivotResultFields(fields: string[] | null): void;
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
  applyTransaction(tx: ServerSideTransaction<T>): ServerSideTransactionResult<T>;
  /** Pivot mode or pivot columns changed. */
  resetPivot(): void;
  /** The grand total values the server sent with the top level (LoadSuccessParams.grandTotalData). */
  getGrandTotalData?(): Record<string, unknown> | null;
  /** The sort changed: reload (or sort in the browser) the levels it affects. */
  refreshAfterSort?(): void;
  /** The filter changed. */
  refreshAfterFilter?(): void;
  retryLoads?(): void;
  applyRowData?(params: { successParams: { rowData: T[]; rowCount?: number; groupLevelInfo?: unknown }; route?: string[]; startRow?: number }): void;
  getGroupLevelState?(): Array<{ route: string[]; rowCount: number; lastRowIndexKnown: boolean; info: unknown; maxBlocksInCache?: number; cacheBlockSize: number }>;
}

export type ServerSideModelFactory = <T>(host: ServerSideHost<T>) => ServerSideModel<T>;

/** What the grid gives the viewport row model (supplied by @aurum-grid/enterprise). */
export interface ViewportHost<T> {
  options: GridOptions<T>;
  /** Rows or the row count changed; `flash` highlights changed cells. */
  onChanged(opts: { flash: boolean; countChanged: boolean }): void;
}

export type ViewportModelFactory = <T>(host: ViewportHost<T>) => LazyRowModel<T>;
