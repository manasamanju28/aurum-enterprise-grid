import type { RowNode } from './row-node.js';
import type { Column } from './column.js';
import type { ColumnGroup } from './column-group.js';
import type {
  ServerSideTransaction,
  ServerSideTransactionResult,
  AnyColDef,
  ApplyColumnStateParams,
  CellPosition,
  ColDef,
  ColumnFilterModel,
  ColumnState,
  FilterModel,
  GridEventListener,
  GridEventType,
  GridOptions,
  GridState,
  RowTransaction,
  RowTransactionResult,
  SortModelItem,
  ThemeTokens,
} from './types.js';

/** A custom cell (AG Grid CsvCell / ExcelCell shape: { data: { value, type }, mergeAcross }). */
export interface ExportCustomCell {
  data: { value: string | null; type?: string };
  mergeAcross?: number;
  styleId?: string | string[];
}

/** What every export takes (AG Grid BaseExportParams + ExportParams). */
export interface BaseExportParams<T = any> {
  /** The file name, or a function returning it. */
  fileName?: string | ((params: { api: GridApi<T>; context: unknown }) => string);
  /** Export every column, hidden ones too (default: the columns shown). */
  allColumns?: boolean;
  /** Only these columns, in this order. */
  columnKeys?: Array<string | Column<T>>;
  /** Only these rows (AG Grid rowPositions: { rowIndex, rowPinned }). */
  rowPositions?: Array<{ rowIndex: number; rowPinned?: 'top' | 'bottom' | null }>;
  /** Only selected rows (that pass the filters). */
  onlySelected?: boolean;
  /** Only selected rows, on every page, filtered out or not. */
  onlySelectedAllPages?: boolean;
  skipPinnedTop?: boolean;
  skipPinnedBottom?: boolean;
  /** Return true to leave a row out. */
  shouldRowBeSkipped?: (params: { node: RowNode<T>; api: GridApi<T>; context: unknown }) => boolean;
  /** 'filteredAndSorted' (default) or 'all' rows, in data order. */
  exportedRows?: 'all' | 'filteredAndSorted';
  /** Export the row number column too. */
  exportRowNumbers?: boolean;
  skipColumnGroupHeaders?: boolean;
  skipColumnHeaders?: boolean;
  /** Leave out group rows. */
  skipRowGroups?: boolean;
  /** Rows to put before / after the data. */
  prependContent?: ExportCustomCell[][] | string | unknown;
  appendContent?: ExportCustomCell[][] | string | unknown;
  /** Rows to put under a row. */
  getCustomContentBelowRow?: (params: { node: RowNode<T>; api: GridApi<T>; context: unknown }) => ExportCustomCell[][] | string | unknown;
  /** The text of a cell. */
  processCellCallback?: (params: {
    value: unknown; accumulatedRowIndex: number; node: RowNode<T>; column: Column<T>; type: string;
    parseValue: (v: string) => unknown; formatValue: (v: unknown) => string; api: GridApi<T>; context: unknown;
  }) => string;
  /** The text of a column header. */
  processHeaderCallback?: (params: { column: Column<T>; api: GridApi<T>; context: unknown }) => string;
  /** The text of a column group header. */
  processGroupHeaderCallback?: (params: { columnGroup: { groupId: string; headerName: string }; api: GridApi<T>; context: unknown }) => string;
  /** The text of a group row's group cell. */
  processRowGroupCallback?: (params: { node: RowNode<T>; column: Column<T>; api: GridApi<T>; context: unknown }) => string;
}

export interface CsvExportParams<T = any> extends BaseExportParams<T> {
  /** Column separator (default ','). */
  columnSeparator?: string;
  /** Don't put values in quotes. */
  suppressQuotes?: boolean;
  /** Aurum: keep cells starting with = + - @ as they are (by default they get a leading ' so spreadsheets don't run them). */
  suppressFormulaEscape?: boolean;
  /** @deprecated use skipColumnHeaders */
  skipHeader?: boolean;
  /** Use valueFormatter output instead of raw values. Default true. */
  useFormatted?: boolean;
  /** @deprecated use columnSeparator */
  separator?: string;
  /** Return the string instead of triggering a download. */
  returnOnly?: boolean;
}

export interface AuditEntry {
  at: number;
  action: 'edit' | 'undo' | 'redo' | 'transaction' | 'rowMove' | 'commit' | 'cancel' | 'submit' | 'approve' | 'reject' | 'export' | 'comment' | 'bulk' | 'rename' | 'note';
  rowId?: string;
  colId?: string;
  oldValue?: unknown;
  newValue?: unknown;
  detail?: string;
}

/**
 * The public grid API. Method names follow AG Grid's GridApi where an
 * equivalent exists. Enterprise modules add methods via interface merging.
 */
export interface GridApi<T = any> {
  // lifecycle & options
  readonly gridId: string;
  getGridOption<K extends keyof GridOptions<T>>(key: K): GridOptions<T>[K];
  setGridOption<K extends keyof GridOptions<T>>(key: K, value: GridOptions<T>[K]): void;
  updateGridOptions(options: Partial<GridOptions<T>>): void;
  addEventListener(type: GridEventType | '*', listener: GridEventListener<T>): () => void;
  removeEventListener(type: GridEventType | '*', listener: GridEventListener<T>): void;
  isDestroyed(): boolean;
  destroy(): void;
  getRootElement(): HTMLElement;

  // columns
  setColumnDefs(defs: AnyColDef<T>[]): void;
  getColumnDefs(): AnyColDef<T>[];
  getColumns(): Column<T>[];
  getAllDisplayedColumns(): Column<T>[];
  getColumn(colId: string): Column<T> | undefined;
  setColumnsVisible(colIds: string[], visible: boolean): void;
  setColumnsPinned(colIds: string[], pinned: 'left' | 'right' | null): void;
  setColumnWidths(widths: Array<{ key: string; newWidth: number }>): void;
  moveColumns(colIds: string[], toIndex: number): void;
  autoSizeColumns(colIds?: string[]): void;
  autoSizeAllColumns(): void;
  sizeColumnsToFit(): void;
  getColumnState(): ColumnState[];
  applyColumnState(params: ApplyColumnStateParams): boolean;
  resetColumnState(): void;

  // rows
  setRowData(rows: T[]): void;
  applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T>;
  applyTransactionAsync(tx: RowTransaction<T>, callback?: (res: RowTransactionResult<T>) => void): void;
  flushAsyncTransactions(): void;
  getRowNode(id: string): RowNode<T> | undefined;
  forEachNode(cb: (node: RowNode<T>, index: number) => void): void;
  forEachNodeAfterFilterAndSort(cb: (node: RowNode<T>, index: number) => void): void;
  forEachLeafNode(cb: (node: RowNode<T>) => void): void;
  getDisplayedRowCount(): number;
  getDisplayedRowAtIndex(index: number): RowNode<T> | undefined;
  getRowData(): T[];
  refreshCells(params?: { rowNodes?: RowNode<T>[]; columns?: string[]; force?: boolean }): void;
  redrawRows(): void;
  resetRowHeights(): void;
  onRowHeightChanged(): void;

  // selection
  /** Select every row ('all'), the rows passing the filters ('filtered') or the current page ('currentPage'). */
  selectAll(mode?: 'all' | 'filtered' | 'currentPage', source?: string): void;
  deselectAll(mode?: 'all' | 'filtered' | 'currentPage', source?: string): void;
  selectAllFiltered(): void;
  setNodesSelected(params: { nodes: RowNode<T>[]; newValue: boolean }): void;
  getSelectedNodes(): RowNode<T>[];
  getSelectedRows(): T[];

  // sort & filter
  getSortModel(): SortModelItem[];
  setSortModel(model: SortModelItem[]): void;
  getFilterModel(): FilterModel;
  setFilterModel(model: FilterModel | null): void;
  setColumnFilterModel(colId: string, model: ColumnFilterModel | null): void;
  /** Open the Excel-style filter popup for a column. */
  openFilterPopup(colId: string): void;
  /** Lift or re-apply `colDef.mask` on columns (e.g. for an authorised role). */
  setColumnsUnmasked(colIds: string[], unmasked?: boolean): void;
  isColumnMasked(colId: string): boolean;
  isAnyFilterPresent(): boolean;
  onFilterChanged(): void;
  setQuickFilter(text: string): void;
  addFilterHook(id: string, fn: ((node: RowNode<T>) => boolean) | null): void;

  // grouping
  setRowGroupColumns(colIds: string[]): void;
  getRowGroupColumns(): Column<T>[];
  setRowNodeExpanded(node: RowNode<T>, expanded: boolean): void;
  expandAll(): void;
  collapseAll(): void;

  // editing
  startEditingCell(params: { rowIndex: number; colKey: string; key?: string }): void;
  stopEditing(cancel?: boolean): void;
  /** Full-row editing: open every editable cell of a row. */
  startEditingRow(rowIndex: number, focusColId?: string): boolean;
  /** Validate and save the row being edited; returns false (and shows errors) if any value is invalid. */
  saveRowEdit(): boolean;
  cancelRowEdit(): void;
  isRowEditing(node?: RowNode<T> | null): boolean;
  getEditingRow(): RowNode<T> | null;
  getEditingCells(): CellPosition[];
  setCellValue(node: RowNode<T>, colId: string, value: unknown, source?: string): boolean;
  undoCellEditing(): void;
  redoCellEditing(): void;
  getCurrentUndoSize(): number;
  getCurrentRedoSize(): number;
  getPendingEdits(): Array<{ rowId: string; colId: string; value: unknown }>;
  commitPendingEdits(): number;
  cancelPendingEdits(): number;

  // navigation
  setFocusedCell(rowIndex: number, colKey: string): void;
  getFocusedCell(): CellPosition | null;
  clearFocusedCell(): void;
  ensureIndexVisible(index: number, position?: 'top' | 'middle' | 'bottom'): void;
  ensureColumnVisible(colId: string): void;
  getVerticalPixelRange(): { top: number; bottom: number };
  getRenderedRange(): { first: number; last: number };

  // pagination
  paginationGetCurrentPage(): number;
  paginationGetTotalPages(): number;
  paginationGetPageSize(): number;
  paginationGoToPage(page: number): void;
  paginationGoToNextPage(): void;
  paginationGoToPreviousPage(): void;
  paginationGoToFirstPage(): void;
  paginationGoToLastPage(): void;
  setPaginationPageSize(size: number): void;

  // export & clipboard
  getDataAsCsv(params?: CsvExportParams): string;
  exportDataAsCsv(params?: CsvExportParams): string;
  getDataAsJson(params?: { onlySelected?: boolean }): string;
  getDataAsXml(params?: { onlySelected?: boolean; rootTag?: string; rowTag?: string }): string;
  copySelectedRowsToClipboard(params?: { includeHeaders?: boolean }): Promise<string>;
  copyFocusedCellToClipboard(): Promise<string>;
  pasteFromText(text: string): number;

  // infinite / server
  refreshInfiniteCache(): void;
  purgeInfiniteCache(): void;
  setDatasource(ds: GridOptions<T>['datasource']): void;
  setServerSideDatasource(ds: GridOptions<T>['serverSideDatasource']): void;
  /** Server-side model: reload from the server; `route` limits it to one group, `purge` empties caches first. */
  refreshServerSide(params?: { route?: string[]; purge?: boolean }): void;
  isServerSide(): boolean;
  /** Server-side model: apply changes the server already made to the loaded rows (needs getRowId). */
  applyServerSideTransaction(tx: ServerSideTransaction<T>): ServerSideTransactionResult<T> | null;
  /** Like applyServerSideTransaction, batched into one redraw every asyncTransactionWaitMillis. */
  applyServerSideTransactionAsync(tx: ServerSideTransaction<T>, callback?: (r: ServerSideTransactionResult<T> | null) => void): void;
  flushServerSideTransactions(): void;

  // theme, state, views, audit
  setTheme(theme: string | Partial<ThemeTokens> | import('./themes.js').GridTheme): void;
  getTheme(): ThemeTokens;
  getState(): GridState;
  setState(state: Partial<GridState>): void;
  setViewMode(mode: string): void;
  getViewMode(): string;
  getAuditLog(): AuditEntry[];
  showLoadingOverlay(): void;
  showNoRowsOverlay(): void;
  hideOverlay(): void;
  announce(message: string): void;

  /** Used by modules: computed formatted value for a cell. */
  getCellFormatted(node: RowNode<T>, colId: string): string;
  getCellValue(params: RowNode<T> | { rowNode: RowNode<T>; colKey: string | Column<T>; useFormatter?: boolean; from?: 'edit' | 'data' | 'batch' }, colId?: string): unknown;
  /** Write several cells as one undo step (paste, fill, scripts). Goes through parsers, validators and editable rules; with batchEditing the values wait for approval. */
  setCellValues(changes: Array<{ node: RowNode<T>; colId: string; value: unknown }>, source?: string): { applied: number; rejected: number; unchanged: number };
  /** Copy what Ctrl/Cmd+C would copy: the cell range, the selected rows or the focused cell. */
  copyToClipboard(): Promise<string>;
  /** Set one column on many rows (default: selected rows), with validation, undo, audit and `batchEditing` support. */
  bulkUpdate(params: {
    colId: string;
    value: unknown | ((p: { node: RowNode<T>; data: T; oldValue: unknown }) => unknown);
    nodes?: RowNode<T>[];
  }): { updated: number; unchanged: number; skipped: number; rejected: Array<{ rowId: string; message: string }> };
  defaultColDef(): ColDef<T>;

  // pinned rows (pinnedTopRowData / pinnedBottomRowData / enableRowPinning)
  getPinnedTopRowCount(): number;
  getPinnedBottomRowCount(): number;
  getPinnedTopRow(index: number): RowNode<T> | undefined;
  getPinnedBottomRow(index: number): RowNode<T> | undefined;
  /** Pin a body row to the top or bottom; null unpins it. */
  setRowPinned(node: RowNode<T>, where: 'top' | 'bottom' | null): void;
  isRowPinned(node: RowNode<T>): 'top' | 'bottom' | null;

  // row heights
  /** Forget heights set with node.setRowHeight / the row resizer / autoHeight, and lay the rows out again. */
  resetRowHeights(): void;
  /** Lay the rows out again after node.setRowHeight(). */
  onRowHeightChanged(): void;

  // custom filters, localisation, headers
  /** The custom filter component of a column (colDef.filter = your IFilter), created on first use. */
  getColumnFilterInstance(colId: string): import('./types.js').IFilter<T> | null;
  getToolbarItemInstance<I = unknown>(key: string): I | undefined;
  refreshFormulas(rowNode?: RowNode<T> | string): boolean;
  getStructuredSchema(params?: { exclude?: Array<'aggregation' | 'filter' | 'sort' | 'pivot' | 'columnVisibility' | 'columnSizing' | 'rowGroup'>; columns?: Record<string, { description?: string; includeSetValues?: boolean }> }): Record<string, unknown>;
  // integrated charts (added by @aurum-grid/charts IntegratedChartsModule)
  createRangeChart?(params: { cellRange: { rowStartIndex?: number | null; rowEndIndex?: number | null; columns?: Array<string | Column<T>>; columnStart?: string | Column<T>; columnEnd?: string | Column<T> }; chartType: string; chartThemeName?: string; chartContainer?: HTMLElement; chartThemeOverrides?: Record<string, unknown>; unlinkChart?: boolean; suppressChartRanges?: boolean; aggFunc?: string }): import('./types.js').ChartRef | undefined;
  createPivotChart?(params: { chartType: string; chartThemeName?: string; chartContainer?: HTMLElement; chartThemeOverrides?: Record<string, unknown>; unlinkChart?: boolean }): import('./types.js').ChartRef | undefined;
  createCrossFilterChart?(params: { cellRange: { columns?: Array<string | Column<T>>; columnStart?: string | Column<T>; columnEnd?: string | Column<T> }; chartType: string; chartThemeName?: string; chartContainer?: HTMLElement; chartThemeOverrides?: Record<string, unknown>; aggFunc?: string }): import('./types.js').ChartRef | undefined;
  getChartModels?(): Array<Record<string, unknown>>;
  getChartRef?(chartId: string): import('./types.js').ChartRef | undefined;
  getChartImageDataURL?(params: { chartId: string; fileFormat?: string }): string | undefined;
  downloadChart?(params: { chartId: string; fileName?: string; fileFormat?: string; dimensions?: { width: number; height: number } }): void | Promise<void>;
  openChartToolPanel?(params: { chartId: string; panel?: 'settings' | 'data' | 'format' }): void;
  closeChartToolPanel?(params: { chartId: string }): void;
  updateChart?(params: { type: 'rangeChartUpdate' | 'pivotChartUpdate' | 'crossFilterChartUpdate'; chartId: string; chartType?: string; chartThemeName?: string; chartThemeOverrides?: Record<string, unknown>; cellRange?: Record<string, unknown>; aggFunc?: string; unlinkChart?: boolean; suppressChartRanges?: boolean }): void;
  restoreChart?(chartModel: Record<string, unknown>, chartContainer?: HTMLElement): import('./types.js').ChartRef | undefined;
  // row drop zones and the drop indicator
  addRowDropZone(params: import('./row-drag.js').RowDropZoneParams): void;
  removeRowDropZone(params: import('./row-drag.js').RowDropZoneParams): void;
  getRowDropZoneParams(events?: Partial<Omit<import('./row-drag.js').RowDropZoneParams, 'getContainer'>>): import('./row-drag.js').RowDropZoneParams;
  getRowDropPositionIndicator(): import('./types.js').RowDropPositionIndicator<T>;
  setRowDropPositionIndicator(params: { row: RowNode<T> | null | undefined; dropIndicatorPosition: import('./types.js').RowDropPosition | null | false }): void;
  /** The column's filter handler: yours (colDef.filter = { handler | doesFilterPass }) or one wrapping a built-in filter. */
  getColumnFilterHandler(colKey: string | import('./column.js').Column<T>): import('./types.js').FilterHandler<T> | undefined;
  /** Run a filter button's action ('apply', 'clear', 'reset', 'cancel') for one, some or all columns. */
  doFilterAction(params: { colId?: string | string[]; action: import('./types.js').FilterAction | 'clearPreservedValues' | 'clearUnselectedPreservedValues' }): void;
  isColumnFilterActive(colId: string): boolean;
  /** Show a column's values as a percentage of the grand total, parent group or row ('value' shows the values). */
  setColumnShowValuesAs(colId: string, mode: import('./types.js').ShowValuesAs | null): void;
  // column selection (gridOptions.columnSelection)
  setColumnsSelected(colIds: string[], selected: boolean, clearOthers?: boolean): void;
  getSelectedColumns(): Column<T>[];
  clearColumnSelection(): void;
  /** Rename a column in place (colDef.editableHeader). */
  startHeaderEdit(col: Column<T>): void;
  // find (findSearchValue / findBar)
  findNext(): void;
  findPrevious(): void;
  findGoTo(n: number): void;
  findClearActive(): void;
  findGetTotalMatches(): number;
  findGetActiveMatch(): { node: RowNode<T>; column: Column<T>; rowIndex: number; numInMatch: number } | null;
  openFindBar(focus?: boolean): void;
  closeFindBar(): void;

  // cell notes (cellNotes)
  setCellNote(rowNodeOrId: RowNode<T> | string, colId: string, text: string | null): void;
  getCellNote(rowId: string, colId: string): import('./types.js').CellNote | null;
  getCellNotes(): import('./types.js').CellNote[];
  showCellNoteEditor(node: RowNode<T>, colId: string, anchor?: HTMLElement | { x: number; y: number }): void;

  // formulas and calculated columns
  isFormulaCell(node: RowNode<T>, colId: string): boolean;
  getCellFormula(node: RowNode<T>, colId: string): string | null;
  getCellAddress(node: RowNode<T>, colId: string): string | null;
  addCalculatedColumn(def: { headerName: string; formula: string; colId?: string; type?: string }): string;
  updateCalculatedColumn(colId: string, patch: { headerName?: string; formula?: string }): boolean;
  removeCalculatedColumn(colId: string): boolean;
  showCalculatedColumnEditor(colId?: string, anchor?: HTMLElement): void;

  /** A built-in string in the user's language (localeText / getLocaleText). */
  t(key: string, defaultValue: string, vars?: Array<string | number>): string;

  // column groups
  setColumnGroupOpened(group: ColumnGroup<T> | string, newValue: boolean): void;
  getColumnGroup(name: string, instanceId?: number): ColumnGroup<T> | null;
  getProvidedColumnGroup(name: string): ColumnGroup<T> | null;
  getDisplayNameForColumnGroup(columnGroup: ColumnGroup<T>, location: string | null): string;
  getColumnGroupState(): Array<{ groupId: string; open: boolean }>;
  setColumnGroupState(stateItems: Array<{ groupId: string; open: boolean | undefined }>): void;
  resetColumnGroupState(): void;
  getLeftDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>>;
  getCenterDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>>;
  getRightDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>>;
  getAllDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>>;
  getColumnFilterModel(colId: string): import('./types.js').ColumnFilterModel | undefined;
  getCacheBlockState(): unknown;

  // notes (AG Grid names)
  getNote(params: { rowNode: RowNode<T>; column: string | Column<T>; location?: 'cell' }): import('./types.js').Note | undefined;
  setNote(params: { rowNode: RowNode<T>; column: string | Column<T>; location?: 'cell'; note: import('./types.js').Note | undefined }): void;
  refreshNotes(params?: { rowNodes?: RowNode<T>[]; columns?: Array<string | Column<T>> }): void;
}
