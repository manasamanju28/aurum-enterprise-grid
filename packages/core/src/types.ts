/* Aurum Grid public types. Names intentionally mirror the AG Grid API so that
 * existing column definitions and grid options port with minimal change. */

import type { GridApi } from './api.js';
import type { RowNode } from './row-node.js';
import type { Column } from './column.js';

export type SortDirection = 'asc' | 'desc' | null;
export type PinnedSide = 'left' | 'right' | null;
export type AggFuncName = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'first' | 'last';
export type AggFunc = AggFuncName | ((values: unknown[]) => unknown);

export interface ValueGetterParams<T = any> {
  data: T | undefined;
  node: RowNode<T>;
  colDef: ColDef<T>;
  column: Column<T>;
  api: GridApi<T>;
  getValue: (field: string) => unknown;
}

export interface ValueFormatterParams<T = any> extends Omit<ValueGetterParams<T>, 'getValue'> {
  value: unknown;
}

export interface ValueSetterParams<T = any> extends Omit<ValueGetterParams<T>, 'getValue'> {
  oldValue: unknown;
  newValue: unknown;
}

export type ValueParserParams<T = any> = ValueSetterParams<T>;

export interface CellRendererParams<T = any> extends ValueFormatterParams<T> {
  valueFormatted: string;
  eGridCell: HTMLElement;
  /** Programmatically set this cell's value (goes through validation / undo). */
  setValue: (value: unknown) => void;
}

/** Imperative (class-style) cell renderer, AG Grid ICellRendererComp compatible. */
export interface ICellRendererComp<T = any> {
  init?(params: CellRendererParams<T>): void;
  getGui(): HTMLElement;
  refresh?(params: CellRendererParams<T>): boolean;
  destroy?(): void;
}

export interface FrameworkRendererResult {
  element: HTMLElement;
  /** Called by the grid when the cell is recycled or the grid is destroyed. */
  destroy?: () => void;
  update?: (params: CellRendererParams) => void;
}

export type CellRendererFunc<T = any> = (
  params: CellRendererParams<T>,
) => string | number | null | undefined | Node | FrameworkRendererResult;

export type CellRenderer<T = any> =
  | string
  | CellRendererFunc<T>
  | (new () => ICellRendererComp<T>);

export type CellEditorKind = 'text' | 'number' | 'date' | 'select' | 'checkbox' | 'largeText' | 'richSelect' | 'multiSelect';

/** One choice in a select/richSelect/multiSelect editor. */
export interface EditorOption { value: unknown; label: string }

/** Passed to custom cell editors (AG Grid ICellEditorParams compatible). */
export interface ICellEditorParams<T = any> extends ValueFormatterParams<T> {
  rowIndex: number;
  /** The key that started editing (e.g. a typed character), or null for double-click / F2 / Enter. */
  eventKey: string | null;
  /** True for the cell the user started editing (always true outside full-row editing). */
  cellStartedEdit: boolean;
  eGridCell: HTMLElement;
  /** The resolved cellEditorParams (static object or the result of the function form). */
  cellEditorParams: Record<string, unknown>;
  formatValue: (value: unknown) => string;
  parseValue: (text: string) => unknown;
  /** Finish editing: false saves (after validation), true cancels. */
  stopEditing: (cancel?: boolean) => void;
  /** For framework editors that report their value instead of implementing getValue(). */
  onValueChange: (value: unknown) => void;
}

/** Custom cell editor (AG Grid ICellEditor compatible). */
export interface ICellEditor<T = any> {
  init?(params: ICellEditorParams<T>): void;
  getGui(): HTMLElement;
  /** Called after the editor is in the DOM — focus your first field here. */
  afterGuiAttached?(): void;
  getValue(): unknown;
  /** true = show in a popup over the cell (use for forms and pickers). */
  isPopup?(): boolean;
  getPopupPosition?(): 'over' | 'under';
  /** Return true to refuse to start editing (e.g. key not allowed). */
  isCancelBeforeStart?(): boolean;
  /** Return true to discard the edit when editing stops. */
  isCancelAfterEnd?(): boolean;
  /** Full-row editing: called when this cell's editor gets focus. */
  focusIn?(): void;
  destroy?(): void;
}

export type CellEditorFactory<T = any> = (params: ICellEditorParams<T>) => ICellEditor<T>;
export type CellEditor<T = any> = CellEditorKind | (new () => ICellEditor<T>) | CellEditorFactory<T>;

export interface CellEditorParamsBase {
  /** Choices for select / richSelect / multiSelect: plain values or { value, label } pairs. */
  values?: unknown[];
  /** Label for each value in pickers. */
  formatValue?: (value: unknown) => string;
  min?: number;
  max?: number;
  [key: string]: unknown;
}

export interface CellEditorSelectorResult<T = any> {
  component?: CellEditor<T>;
  params?: Record<string, unknown>;
  popup?: boolean;
  popupPosition?: 'over' | 'under';
}

export type CellClassParams<T = any> = ValueFormatterParams<T>;

export type FilterKind = 'text' | 'number' | 'date' | 'set' | 'boolean' | 'multi' | 'custom';

export interface ColDef<T = any> {
  colId?: string;
  field?: string;
  headerName?: string;
  headerTooltip?: string;
  width?: number;
  /** Keep this column's width when the grid stretches columns to fit (autoSizeStrategy). */
  suppressSizeToFit?: boolean;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  hide?: boolean;
  pinned?: PinnedSide | boolean;
  lockPosition?: boolean;
  resizable?: boolean;
  sortable?: boolean;
  sort?: SortDirection;
  sortIndex?: number;
  comparator?: (a: unknown, b: unknown, nodeA: RowNode<T>, nodeB: RowNode<T>, isDescending: boolean) => number;
  /** A built-in filter ('text', 'number', 'date', 'set', 'boolean', 'multi'), or your own filter component (IFilter). */
  filter?: FilterKind | boolean | GridComponent<FilterComponentParams<T>>;
  filterParams?: FilterParams<T>;
  floatingFilter?: boolean;
  editable?: boolean | ((params: ValueFormatterParams<T>) => boolean);
  /** Built-in editor name, or a custom editor class / factory (see ICellEditor). */
  cellEditor?: CellEditor<T>;
  /** Options for the editor; a function receives the row so each row can get its own choices. */
  cellEditorParams?: CellEditorParamsBase | ((params: ValueFormatterParams<T>) => CellEditorParamsBase);
  /** Pick an editor per row, e.g. a date picker for some rows and a select for others. */
  cellEditorSelector?: (params: ValueFormatterParams<T> & { rowIndex: number }) => CellEditorSelectorResult<T> | undefined;
  /** Show the editor in a popup over the cell (forms, pickers, long text). */
  cellEditorPopup?: boolean;
  cellEditorPopupPosition?: 'over' | 'under';
  /** Map stored keys to display labels, e.g. { GB: 'United Kingdom' }; also used by select editors. */
  refData?: Record<string, string>;
  /** Return an error message to reject an edit, or null to accept. */
  validator?: (value: unknown, params: ValueSetterParams<T>) => string | null;
  valueGetter?: string | ((params: ValueGetterParams<T>) => unknown);
  valueFormatter?: (params: ValueFormatterParams<T>) => string;
  valueSetter?: (params: ValueSetterParams<T>) => boolean;
  valueParser?: (params: ValueParserParams<T>) => unknown;
  cellRenderer?: CellRenderer<T>;
  cellRendererParams?: Record<string, unknown>;
  /** In a column group: show this column only when the group is 'open' or only when it is 'closed'. */
  columnGroupShow?: 'open' | 'closed';
  /** Sort by absolute value (-50 sorts next to 50), like AG Grid's absolute sorting. */
  sortAbsolute?: boolean;
  /** Field whose value is shown as the cell tooltip. */
  tooltipField?: string;
  /** Tooltip text for a cell (return '' or null for none). */
  tooltipValueGetter?: (params: ValueFormatterParams<T>) => string | null | undefined;
  cellClass?: string | string[] | ((params: CellClassParams<T>) => string | string[] | undefined);
  cellClassRules?: Record<string, (params: CellClassParams<T>) => boolean>;
  cellStyle?: Partial<CSSStyleDeclaration> | ((params: CellClassParams<T>) => Partial<CSSStyleDeclaration> | undefined);
  headerClass?: string;
  type?: 'numericColumn' | 'rightAligned' | 'dateColumn' | string;
  aggFunc?: AggFunc;
  enableValue?: boolean;
  rowGroup?: boolean;
  rowGroupIndex?: number;
  enableRowGroup?: boolean;
  pivot?: boolean;
  /**
   * With gridOptions.enableCellSpan: merge this column's cell across consecutive rows with the same
   * value (or where your function returns true).
   */
  spanRows?: boolean | ((params: { valueA: unknown; valueB: unknown; nodeA: import('./row-node.js').RowNode<T>; nodeB: import('./row-node.js').RowNode<T>; column: unknown; colDef: unknown }) => boolean);
  enablePivot?: boolean;
  checkboxSelection?: boolean;
  headerCheckboxSelection?: boolean;
  rowDrag?: boolean;
  suppressMovable?: boolean;
  suppressMenu?: boolean;
  /**
   * Mask this column's values (PII, account numbers…). Masked values are hidden in cells, tooltips,
   * copy, every export format and the quick filter; sorting, filtering and editing are disabled while
   * masked. Reveal per column with `api.setColumnsUnmasked()` (e.g. for an authorised role).
   * Note: masking is a presentation control — mask server-side if a user must never receive the value.
   */
  mask?: MaskMode;
  /** Hide the funnel button in the header (the filter is still reachable from the column menu). */
  suppressHeaderFilterButton?: boolean;
  /** Spreadsheet-style formula evaluated per row, e.g. "=quantity*price". */
  formula?: string;
  showRowGroup?: boolean | string;
  /** Group (and pivot) a date column by 'year', 'quarter', 'month', 'week', 'day' or 'hour', or by your own key function. */
  groupInterval?: GroupInterval | ((value: unknown) => string | null);
  /** Edit the aggregated value on group rows: the change is spread over the rows in the group. */
  groupRowEditable?: boolean | ((params: { node: RowNode<T>; colDef: ColDef<T> }) => boolean);
  /** How an edit on a group row is spread over its rows (default: proportional for sum, the same value for the others). */
  groupRowValueSetter?: (params: { node: RowNode<T>; leaves: RowNode<T>[]; newValue: unknown; oldValue: unknown; colDef: ColDef<T>; aggFunc: AggFunc | null }) => Array<{ node: RowNode<T>; value: unknown }> | void;
  /** Show the value as a percentage: of the grand total, of its parent group, or of its row (pivot). */
  showValuesAs?: ShowValuesAs;
  /** Set on columns made with the calculated-column editor (they can be edited and removed there). */
  calculated?: boolean;
  /** Pick a renderer per row, e.g. a sparkline for some rows (return undefined for the default). */
  cellRendererSelector?: (params: CellRendererParams<T>) => { component: CellRenderer<T>; params?: Record<string, unknown> } | undefined;
  /** Wrap long text onto several lines instead of cutting it off with "…". */
  wrapText?: boolean;
  /** Grow the row to fit this cell's content (use with wrapText or multi-line renderers). */
  autoHeight?: boolean;
  /** Wrap the header label onto several lines. */
  wrapHeaderText?: boolean;
  /** Grow the header row to fit the wrapped label. */
  autoHeaderHeight?: boolean;
  /** Merge this cell with the cells to its right: return how many columns it covers (1 = no span). */
  colSpan?: (params: CellClassParams<T>) => number;
  /** Let users rename the column by double-clicking its header (headerName changes; the field doesn't). */
  editableHeader?: boolean;
  /** Your own header: a class/factory with getGui(), like AG Grid's IHeaderComp. */
  headerComponent?: GridComponent<HeaderComponentParams<T>>;
  headerComponentParams?: Record<string, unknown>;
  /** Your own floating filter (the box under the header). */
  floatingFilterComponent?: GridComponent<FloatingFilterComponentParams<T>>;
  floatingFilterComponentParams?: Record<string, unknown>;
  /** Your own tooltip for this column's cells. */
  tooltipComponent?: GridComponent<TooltipComponentParams<T>>;
  tooltipComponentParams?: Record<string, unknown>;
}

export interface ColGroupDef<T = any> {
  groupId?: string;
  headerName: string;
  children: Array<ColDef<T> | ColGroupDef<T>>;
  headerClass?: string;
  /** Open by default when children use columnGroupShow. */
  openByDefault?: boolean;
  /** Keep the children together: they can't be moved out of the group. */
  marryChildren?: boolean;
}

export type AnyColDef<T = any> = ColDef<T> | ColGroupDef<T>;

export interface RowTransaction<T = any> {
  add?: T[];
  addIndex?: number;
  update?: T[];
  remove?: Array<T | { id: string }>;
}

export interface RowTransactionResult<T = any> {
  add: RowNode<T>[];
  update: RowNode<T>[];
  remove: RowNode<T>[];
}

export interface SortModelItem {
  colId: string;
  sort: 'asc' | 'desc';
}

export type TextFilterType = 'contains' | 'notContains' | 'equals' | 'notEqual' | 'startsWith' | 'endsWith' | 'blank' | 'notBlank';
export type NumberFilterType = 'equals' | 'notEqual' | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual' | 'inRange' | 'blank' | 'notBlank';

export interface TextFilterModel {
  filterType: 'text';
  type: TextFilterType;
  filter?: string;
}
export interface NumberFilterModel {
  filterType: 'number';
  type: NumberFilterType;
  filter?: number;
  filterTo?: number;
}
export interface DateFilterModel {
  filterType: 'date';
  type: NumberFilterType;
  dateFrom?: string;
  dateTo?: string;
  /** A named range such as 'last7Days', worked out from today's date each time the filter runs. */
  namedRange?: string;
}
export interface SetFilterModel {
  filterType: 'set';
  values: unknown[];
}
export interface BooleanFilterModel {
  filterType: 'boolean';
  value: boolean | null;
}
export type SimpleFilterModel = TextFilterModel | NumberFilterModel | DateFilterModel | SetFilterModel | BooleanFilterModel;
export interface CombinedFilterModel {
  filterType: 'combined';
  operator: 'AND' | 'OR';
  conditions: SimpleFilterModel[];
}
/** filter: 'multi' — every sub-filter that is set must pass (e.g. a text rule AND a value list). */
export interface MultiFilterModel {
  filterType: 'multi';
  filterModels: Array<SimpleFilterModel | CombinedFilterModel | null>;
}
export type ColumnFilterModel = SimpleFilterModel | CombinedFilterModel | MultiFilterModel;
export type FilterModel = Record<string, ColumnFilterModel>;

export interface ColumnState {
  colId: string;
  width?: number;
  hide?: boolean;
  pinned?: PinnedSide;
  sort?: SortDirection;
  sortIndex?: number | null;
  rowGroup?: boolean;
  rowGroupIndex?: number | null;
  flex?: number | null;
  aggFunc?: AggFuncName | null;
  /** Show Values As (percent of total, parent or row); absent shows the values. */
  showValuesAs?: ShowValuesAs | null;
}

export interface ApplyColumnStateParams {
  state?: ColumnState[];
  applyOrder?: boolean;
  defaultState?: Partial<ColumnState>;
}

export interface GridState {
  version: 1;
  columnState: ColumnState[];
  filterModel: FilterModel;
  quickFilterText: string;
  pagination?: { page: number; pageSize: number };
  selectedRowIds: string[];
  expandedGroupIds: string[];
  focusedCell?: { rowIndex: number; colId: string } | null;
  viewMode?: string;
  /** Rows the user pinned (enableRowPinning). */
  pinnedRows?: { top: string[]; bottom: string[] };
  /** Cell notes (cellNotes). */
  cellNotes?: CellNote[];
  /** Columns selected with columnSelection. */
  selectedColumnIds?: string[];
  extra?: Record<string, unknown>;
}

/** A note attached to one cell (gridOptions.cellNotes). */
export interface CellNote {
  rowId: string;
  colId: string;
  text: string;
  author?: string;
  updatedAt: number;
}

export interface CellPosition {
  rowIndex: number;
  colId: string;
}

export interface IGetRowsParams<T = any> {
  startRow: number;
  endRow: number;
  sortModel: SortModelItem[];
  filterModel: FilterModel;
  quickFilterText: string;
  successCallback: (rows: T[], lastRow?: number) => void;
  failCallback: (error?: unknown) => void;
}

export interface IDatasource<T = any> {
  rowCount?: number;
  getRows(params: IGetRowsParams<T>): void;
  destroy?(): void;
}

/** AG Grid `IViewportDatasourceParams`: what the viewport datasource is given in init(). */
export interface IViewportDatasourceParams<T = any> {
  /** Total number of rows. Call again whenever it changes. */
  setRowCount(count: number, keepRenderedRows?: boolean): void;
  /** Row data by row index, e.g. `{ 40: {...}, 41: {...} }`. Changed cells flash. */
  setRowData(rowData: Record<number, T>): void;
  getRow(rowIndex: number): import('./row-node.js').RowNode<T>;
}

/** AG Grid `IViewportDatasource`: the server pushes only the rows in the visible range (e.g. live prices). */
export interface IViewportDatasource<T = any> {
  init(params: IViewportDatasourceParams<T>): void;
  /** The rows the grid now shows (inclusive), rounded out to viewportRowModelPageSize plus the buffer. */
  setViewportRange(firstRow: number, lastRow: number): void;
  destroy?(): void;
}

/** Column description sent to a server-side datasource (AG Grid `ColumnVO`). */
export interface ColumnVO {
  id: string;
  displayName: string;
  field?: string;
  aggFunc?: string;
}

/** The request part of a server-side `getRows` call (AG Grid `IServerSideGetRowsRequest`). */
export interface IServerSideGetRowsRequest {
  startRow: number;
  endRow: number;
  /** Columns the rows are grouped by, outermost first. */
  rowGroupCols: ColumnVO[];
  /** Columns with an aggregation function. */
  valueCols: ColumnVO[];
  pivotCols: ColumnVO[];
  pivotMode: boolean;
  /** Keys of the group being loaded, outermost first: `[]` for the top level. */
  groupKeys: string[];
  filterModel: FilterModel;
  sortModel: SortModelItem[];
}

export interface LoadSuccessParams<T = any> {
  rowData: T[];
  /** Total rows at this level, when known. Without it the end is found when a block comes back short. */
  rowCount?: number;
  /**
   * Server-side pivoting: the value fields your rows carry, e.g. `['2025_gold', '2025_silver', '2026_gold']`.
   * Each is split by `serverSidePivotResultFieldSeparator` (default `_`) into pivot keys + value column id,
   * and the grid builds the column groups from them.
   */
  pivotResultFields?: string[];
  /**
   * Top level only: the aggregated values for the grand total row (grandTotalRow), keyed by field, e.g.
   * `{ amount: 12345, qty: 678 }`. The server computes them over every row that matches the filters.
   */
  grandTotalData?: Partial<T> | Record<string, unknown>;
}

/** AG Grid `ServerSideTransaction`: changes the server has already made, applied to the loaded rows. */
export interface ServerSideTransaction<T = any> {
  /** Group path the rows belong to (`[]` or omitted: top level). */
  route?: string[];
  add?: T[];
  /** Where to insert `add` rows (default: the end of the loaded rows). */
  addIndex?: number;
  update?: T[];
  remove?: T[];
}

export interface ServerSideTransactionResult<T = any> {
  /** StoreNotFound: that group isn't open or loaded, so there is nothing to change (it will load fresh). */
  status: 'Success' | 'StoreNotFound' | 'StoreLoading';
  add: import('./row-node.js').RowNode<T>[];
  update: import('./row-node.js').RowNode<T>[];
  remove: import('./row-node.js').RowNode<T>[];
}

export interface IServerSideGetRowsParams<T = any> {
  request: IServerSideGetRowsRequest;
  /** The group being loaded (a root node with level -1 for the top level). */
  parentNode: import('./row-node.js').RowNode<T>;
  api: unknown;
  success(params: LoadSuccessParams<T>): void;
  fail(): void;
}

export interface IServerSideDatasource<T = any> {
  getRows(params: IServerSideGetRowsParams<T>): void;
  destroy?(): void;
}

export interface MenuItemDef {
  name: string;
  /** A stable id for code that looks items up (the name is translated). */
  key?: string;
  action?: () => void;
  disabled?: boolean;
  checked?: boolean;
  shortcut?: string;
  subMenu?: MenuItemDef[];
  /** Separator line */
  separator?: boolean;
  /** Icon name from the built-in set (shown in the leading column) */
  icon?: string;
  cssClasses?: string[];
}

export interface GetContextMenuItemsParams<T = any> {
  node: RowNode<T> | null;
  column: Column<T> | null;
  value: unknown;
  api: GridApi<T>;
  defaultItems: MenuItemDef[];
}

export interface ThemeTokens {
  name: string;
  label: string;
  scheme: 'light' | 'dark';
  bg: string;
  fg: string;
  muted: string;
  rowBg: string;
  rowAltBg: string;
  rowHoverBg: string;
  headerBg: string;
  headerFg: string;
  border: string;
  accent: string;
  accentFg: string;
  selectedBg: string;
  rangeBg: string;
  focus: string;
  danger: string;
  success: string;
  warning: string;
  popupBg: string;
  inputBg: string;
  font: string;
  fontSize: number;
  rowHeight: number;
  headerHeight: number;
  radius: number;
}

export type GridEventType =
  | 'gridReady'
  | 'gridPreDestroyed'
  | 'rowDataUpdated'
  | 'modelUpdated'
  | 'selectionChanged'
  | 'rowSelected'
  | 'cellValueChanged'
  | 'cellEditingStarted'
  | 'cellEditingStopped'
  | 'cellEditRejected'
  | 'sortChanged'
  | 'filterChanged'
  | 'columnResized'
  | 'columnMoved'
  | 'columnVisible'
  | 'columnPinned'
  | 'columnRowGroupChanged'
  | 'displayedColumnsChanged'
  | 'rowGroupOpened'
  | 'rowDragEnter'
  | 'rowDragMove'
  | 'rowDragEnd'
  | 'rowDragCancel'
  | 'cellClicked'
  | 'cellDoubleClicked'
  | 'cellContextMenu'
  | 'rowClicked'
  | 'cellFocused'
  | 'paginationChanged'
  | 'bodyScroll'
  | 'themeChanged'
  | 'undoRedoChanged'
  | 'pendingEditsChanged'
  | 'rowEditingStarted'
  | 'rowEditingStopped'
  | 'rowValueChanged'
  | 'viewportChanged'
  | 'rangeSelectionChanged'
  | 'stateUpdated'
  | 'loadError'
  | 'columnHeaderNameChanged'
  | 'pinnedRowDataChanged'
  | 'rowHeightChanged'
  | 'findChanged'
  | 'cellNoteChanged'
  | 'columnSelectionChanged'
  | 'columnValueChanged';

export interface GridEvent<T = any> {
  type: GridEventType;
  api: GridApi<T>;
  node?: RowNode<T> | null;
  data?: T;
  column?: Column<T> | null;
  colId?: string;
  value?: unknown;
  oldValue?: unknown;
  newValue?: unknown;
  rowIndex?: number | null;
  source?: string;
  event?: Event;
  overIndex?: number;
  [key: string]: unknown;
}

export type GridEventListener<T = any> = (event: GridEvent<T>) => void;

export interface GridOptions<T = any> {
  columnDefs?: AnyColDef<T>[];
  defaultColDef?: ColDef<T>;
  rowData?: T[] | null;
  getRowId?: (params: { data: T; parentKeys?: string[]; level?: number }) => string;
  rowModelType?: 'clientSide' | 'infinite' | 'serverSide' | 'viewport';
  datasource?: IDatasource<T>;
  /**
   * Enterprise (with range selection): drag the square at the corner of a selected range to fill
   * cells, like Excel. Numbers continue a series; text repeats. Alt while dragging copies instead.
   * Same as AG Grid's `cellSelection: { handle: { mode: 'fill' } }` (also accepted).
   */
  enableFillHandle?: boolean;
  /** AG Grid 32+ style: `{ handle: { mode: 'fill', direction?: 'x' | 'y' | 'xy' } }`. */
  cellSelection?: boolean | { handle?: { mode: 'fill' | 'range'; direction?: 'x' | 'y' | 'xy' } };
  /** Turn on row spanning for columns with `spanRows` (merged cells for repeated values). */
  enableCellSpan?: boolean;
  /** Right-to-left layout for Arabic, Hebrew, Persian and Urdu: columns start on the right, arrows follow. */
  enableRtl?: boolean;
  /** Datasource for `rowModelType: 'viewport'` (Enterprise). */
  viewportDatasource?: IViewportDatasource<T>;
  /** Viewport model: the range is rounded to this many rows (default 5). */
  viewportRowModelPageSize?: number;
  /** Viewport model: extra rows asked for above and below what is on screen (default 5). */
  viewportRowModelBufferSize?: number;
  /** Datasource for `rowModelType: 'serverSide'`: the server groups, sorts, filters and aggregates. */
  serverSideDatasource?: IServerSideDatasource<T>;
  /** Server-side model: how many leaf rows a group row holds (default: the row's `childCount` field). */
  getChildCount?: (data: T) => number | undefined;
  /** Server-side tree data (with treeData: true): does this row have children on the server? */
  isServerSideGroup?: (data: T) => boolean;
  /** Server-side tree data: the key sent in groupKeys when the row is opened. */
  getServerSideGroupKey?: (data: T) => string;
  /** Pivot mode: columns with `pivot: true` become column groups. With the server-side model the server does the pivoting. */
  pivotMode?: boolean;
  /** Separator in server-side `pivotResultFields` (default `_`). */
  serverSidePivotResultFieldSeparator?: string;
  /** Batch window for applyServerSideTransactionAsync, in ms (default 50). */
  asyncTransactionWaitMillis?: number;
  /** Server-side model: open these groups when they load. */
  isServerSideGroupOpenByDefault?: (params: { data: T; rowNode: import('./row-node.js').RowNode<T>; route: string[] }) => boolean;
  cacheBlockSize?: number;

  rowSelection?: 'single' | 'multiple';
  rowMultiSelectWithClick?: boolean;
  suppressRowClickSelection?: boolean;
  /**
   * Whether clicking a row (not its checkbox) selects it. Default: true, except in a
   * multi-select grid with checkbox columns, where ticks are the selection and a click
   * must not clear them. Set true to allow click selection alongside checkboxes.
   */
  enableClickSelection?: boolean;
  /**
   * Show "Chart" on the right-click menu (needs IntegratedChartsModule from @aurum-grid/charts
   * to be registered). Users tick rows or drag a range, right-click, and pick a chart type.
   */
  enableCharts?: boolean;
  /**
   * Fill the grid's width with its columns. 'fitGridWidth' stretches columns on first render and
   * whenever the grid is resized, never below each column's minWidth (or defaultMinWidth); when
   * they can't all fit, the grid scrolls sideways. Stops once the user drags a column's width.
   */
  autoSizeStrategy?: { type: 'fitGridWidth'; defaultMinWidth?: number };
  isRowSelectable?: (node: RowNode<T>) => boolean;

  rowHeight?: number;
  getRowHeight?: (params: { node: RowNode<T>; data: T | undefined }) => number | undefined;
  /** With no columnDefs, columns are built from the rowData keys and value types (set false to turn this off). */
  autoGenerateColumnDefs?: boolean;
  /**
   * Cell formulas: a cell whose value starts with "=" is worked out, e.g. "=price*qty" (same row) or
   * "=SUM(D1:D20)" (A1 references: columns in definition order, rows in rowData order). Typing "=" in a cell
   * opens the formula editor.
   */
  cellFormulas?: boolean;
  /** Let users add their own columns from a formula (column menu → Add calculated column…). */
  enableCalculatedColumns?: boolean;
  /** Find: highlight every cell containing this text; api.findNext() / findPrevious() move between them. */
  findSearchValue?: string;
  /** Show a find bar (also opened with Ctrl/Cmd+F inside the grid; F3 / Shift+F3 move between matches). */
  findBar?: boolean;
  /** A toolbar of one-click actions above the grid: true for the defaults, or choose the items (yours included). */
  quickAccessToolbar?: boolean | { items: Array<QuickAccessBuiltIn | QuickAccessItem<T>> };
  /** Cell notes: users add a note to any cell from the context menu; a corner mark shows it, hover reads it. */
  cellNotes?: boolean | { readOnly?: boolean; author?: string };
  /** Let users select whole columns (Ctrl+Space, Alt+click on a header, or the column menu); Ctrl+C copies them. */
  columnSelection?: boolean;
  /** Show a row-number column at the start edge (1, 2, 3…). Pass an object to configure it. */
  rowNumbers?: boolean | RowNumbersOptions;
  /** Rows to show as one full-width cell (e.g. section headings or notes). */
  isFullWidthRow?: (params: { rowNode: RowNode<T> }) => boolean;
  /** Renders full-width rows (see isFullWidthRow). */
  fullWidthCellRenderer?: GridComponent<FullWidthCellRendererParams<T>>;
  fullWidthCellRendererParams?: Record<string, unknown>;
  /** Rows pinned above the body (e.g. targets); they don't scroll, sort or filter. */
  pinnedTopRowData?: T[];
  /** Rows pinned below the body (e.g. totals you compute yourself). */
  pinnedBottomRowData?: T[];
  /** Let users pin rows to the top or bottom from the context menu. */
  enableRowPinning?: boolean | 'top' | 'bottom';
  /** Which rows users may pin (default: all). */
  isRowPinnable?: (node: RowNode<T>) => boolean;
  headerHeight?: number;
  floatingFiltersHeight?: number;

  quickFilterText?: string;
  isExternalFilterPresent?: () => boolean;
  doesExternalFilterPass?: (node: RowNode<T>) => boolean;

  pagination?: boolean;
  paginationPageSize?: number;
  paginationPageSizeSelector?: number[];

  treeData?: boolean;
  getDataPath?: (data: T) => string[];
  groupDefaultExpanded?: number;
  autoGroupColumnDef?: ColDef<T>;
  /**
   * How group rows are shown: 'singleColumn' (one "Group" column, the default), 'multipleColumns' (one
   * column per grouped field) or 'groupRows' (each group is a full-width row).
   */
  groupDisplayType?: 'singleColumn' | 'multipleColumns' | 'groupRows';
  /** Subtotal row under each open group ('bottom'), or totals on the group row itself ('top', the default). */
  groupTotalRow?: 'top' | 'bottom' | ((params: { node: RowNode<T> }) => 'top' | 'bottom' | undefined);
  /** @deprecated use groupTotalRow: 'bottom'. */
  groupIncludeFooter?: boolean;
  /** With groupDisplayType 'multipleColumns': hide an open group's own row and show its name on its first child. */
  groupHideOpenParents?: boolean;
  /** With row grouping: dragging rows (rowDrag) onto another group moves them there by changing the grouped values. */
  rowDragRegroup?: boolean;
  rowGroupPanelShow?: 'always' | 'never';
  suppressAggFuncInHeader?: boolean;
  /** @deprecated use grandTotalRow: 'bottom'. Kept working for compatibility. */
  groupIncludeTotalFooter?: boolean;
  /** Show a grand total row (aggregates of colDef.aggFunc over all filtered rows), pinned to the top or bottom. */
  grandTotalRow?: 'top' | 'bottom';
  /** Sort, filters, column order/width, selection… applied once when the grid is created. */
  initialState?: Partial<GridState>;
  /** Let users select cell text with the mouse and copy it (disables drag range selection). */
  enableCellTextSelection?: boolean;
  /** Ignore Ctrl/Cmd+V in the grid. */
  suppressClipboardPaste?: boolean;
  /** Change each cell's text as it is copied (AG Grid compatible). Return the text to copy. */
  processCellForClipboard?: (params: ProcessCellForClipboardParams<T>) => unknown;
  /** Change each pasted value before it is written (AG Grid compatible). Return the value to set. */
  processCellFromClipboard?: (params: ProcessCellForClipboardParams<T>) => unknown;
  /** Highlight the quick-filter text inside cells (plain text cells, not custom renderers). */
  highlightQuickFilterMatches?: boolean;
  /** Milliseconds before a tooltip appears (default 600) and hides after leaving (default 0). */
  tooltipShowDelay?: number;
  tooltipHideDelay?: number;
  /** 'whenTruncated' shows the cell text as a tooltip only when it is cut off with an ellipsis. */
  tooltipShowMode?: 'standard' | 'whenTruncated';

  masterDetail?: boolean;
  isRowMaster?: (data: T) => boolean;
  detailRowHeight?: number;
  detailCellRenderer?: (params: { data: T; node: RowNode<T>; api: GridApi<T> }) => Node | FrameworkRendererResult;

  rowDragManaged?: boolean;
  suppressMoveWhenRowDragging?: boolean;

  undoRedoCellEditing?: boolean;
  undoRedoCellEditingLimit?: number;
  /** Edits are held as pending (highlighted) until api.commitPendingEdits(). */
  batchEditing?: boolean;
  /** 'fullRow' opens every editable cell of the row together; Enter saves the row, Escape cancels. */
  editType?: 'cell' | 'fullRow';
  singleClickEdit?: boolean;
  stopEditingWhenCellsLoseFocus?: boolean;
  enableCellChangeFlash?: boolean;

  suppressRowVirtualisation?: boolean;
  suppressColumnVirtualisation?: boolean;
  rowBuffer?: number;
  animateRows?: boolean;

  components?: Record<string, CellRenderer<T>>;
  getRowClass?: (params: { node: RowNode<T>; data: T | undefined; rowIndex: number }) => string | string[] | undefined;
  rowClassRules?: Record<string, (params: { node: RowNode<T>; data: T | undefined }) => boolean>;

  getContextMenuItems?: (params: GetContextMenuItemsParams<T>) => MenuItemDef[];
  suppressContextMenu?: boolean;

  /** A built-in theme name, theme tokens, or a theme object (themeLight.withParams({ accentColor: '#e11d48' })). */
  theme?: string | Partial<ThemeTokens> | import('./themes.js').GridTheme;
  /** Show a compact status bar (rows / filtered / selected). Enterprise adds aggregations. */
  /** true for the built-in panels, or { statusPanels: [...] } to choose and order them (yours included). */
  statusBar?: boolean | { statusPanels: StatusPanelDef[] };
  loading?: boolean;
  overlayNoRowsText?: string;
  overlayLoadingText?: string;
  /** Your own "loading" overlay. */
  loadingOverlayComponent?: GridComponent<OverlayComponentParams<T>>;
  loadingOverlayComponentParams?: Record<string, unknown>;
  /** Your own "no rows" overlay. */
  noRowsOverlayComponent?: GridComponent<OverlayComponentParams<T>>;
  noRowsOverlayComponentParams?: Record<string, unknown>;
  /** Replace any built-in text (menus, filters, status bar, aria labels). Keys: see LOCALE_EN. */
  localeText?: Record<string, string>;
  /** Called for every built-in string: return your translation, or params.defaultValue. */
  getLocaleText?: (params: { key: string; defaultValue: string; variableValues?: string[] }) => string;
  ariaLabel?: string;
  /** Spreadsheet-like zebra striping */
  zebraRows?: boolean;
  /** Column ids whose `mask` is lifted at start-up (e.g. for an authorised role). */
  unmaskedColumns?: string[];
  domLayout?: 'normal' | 'autoHeight';
  licenseKey?: string;

  // Event callbacks (AG Grid style)
  onGridReady?: GridEventListener<T>;
  onRowDataUpdated?: GridEventListener<T>;
  onModelUpdated?: GridEventListener<T>;
  onSelectionChanged?: GridEventListener<T>;
  onRowSelected?: GridEventListener<T>;
  onCellValueChanged?: GridEventListener<T>;
  onCellEditingStarted?: GridEventListener<T>;
  onCellEditingStopped?: GridEventListener<T>;
  onSortChanged?: GridEventListener<T>;
  onFilterChanged?: GridEventListener<T>;
  onColumnResized?: GridEventListener<T>;
  onColumnMoved?: GridEventListener<T>;
  onRowGroupOpened?: GridEventListener<T>;
  onRowDragEnd?: GridEventListener<T>;
  onCellClicked?: GridEventListener<T>;
  onCellDoubleClicked?: GridEventListener<T>;
  onRowClicked?: GridEventListener<T>;
  onCellFocused?: GridEventListener<T>;
  onPaginationChanged?: GridEventListener<T>;
  onStateUpdated?: GridEventListener<T>;
}

/** Built-in masks, or a function that returns the masked text. */
/** 'pan' = card numbers: first 6 + last 4 digits only (PCI DSS 3.4.1). */
export type MaskMode = 'full' | 'last4' | 'email' | 'initials' | 'pan' | ((value: unknown) => string);

export interface ProcessCellForClipboardParams<T = any> {
  /** The formatted text (copy) or the pasted text (paste). */
  value: unknown;
  node: RowNode<T> | null;
  column: Column<T>;
  /** 'clipboard' when copying, 'paste' when pasting. */
  type: 'clipboard' | 'paste';
}

/* ---------------- custom components (AG Grid style) ---------------- */

/** A component the grid creates: a class with getGui(), or a function returning an element. */
export interface IComponent<P = any> {
  init?(params: P): void | Promise<void>;
  getGui(): HTMLElement;
  /** Return true if you updated yourself; false makes the grid recreate the component. */
  refresh?(params: P): boolean;
  destroy?(): void;
}
export type GridComponent<P = any> =
  | (new () => IComponent<P>)
  | ((params: P) => HTMLElement | IComponent<P> | { element: HTMLElement; destroy?: () => void });

export interface HeaderComponentParams<T = any> {
  column: Column<T>;
  displayName: string;
  enableSorting: boolean;
  enableMenu: boolean;
  /** Cycle the sort (multi = add to the existing sort). */
  progressSort(multiSort?: boolean): void;
  setSort(sort: 'asc' | 'desc' | null, multiSort?: boolean): void;
  showColumnMenu(source: HTMLElement): void;
  showFilter(source: HTMLElement): void;
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

/** Your own filter: the same contract as AG Grid's IFilter. */
export interface IFilter<T = any> extends IComponent<FilterComponentParams<T>> {
  isFilterActive(): boolean;
  doesFilterPass(params: { node: RowNode<T>; data: T | undefined }): boolean;
  getModel(): unknown;
  setModel(model: unknown): void | Promise<void>;
  /** Called after the filter popup opens. */
  afterGuiAttached?(): void;
}

export interface FilterComponentParams<T = any> {
  column: Column<T>;
  colDef: ColDef<T>;
  /** Call when your filter changes, so the grid re-filters. */
  filterChangedCallback(): void;
  /** The cell value for a row, after valueGetter. */
  getValue(node: RowNode<T>): unknown;
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

export interface FloatingFilterComponentParams<T = any> {
  column: Column<T>;
  /** The current model of this column's filter (null when none). */
  currentModel: unknown;
  /** Set this column's filter model (null clears it). */
  setModel(model: unknown): void;
  showParentFilter(): void;
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

export interface TooltipComponentParams<T = any> {
  value: unknown;
  valueFormatted: string;
  data: T | undefined;
  node: RowNode<T> | null;
  column: Column<T> | null;
  location: 'cell' | 'header';
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

export interface OverlayComponentParams<T = any> {
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

export interface StatusPanelParams<T = any> {
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

/** One entry in statusBar.statusPanels: a built-in panel name or your own component. */
export interface StatusPanelDef {
  statusPanel: 'agTotalRowCountComponent' | 'agFilteredRowCountComponent' | 'agTotalAndFilteredRowCountComponent' | 'agSelectedRowCountComponent' | 'agAggregationComponent' | GridComponent<StatusPanelParams>;
  statusPanelParams?: Record<string, unknown>;
  align?: 'left' | 'center' | 'right';
  key?: string;
}

/** Options for a column's filter. */
export interface FilterParams<T = any> {
  /** Set filter: the values to list (default: the column's distinct values). */
  values?: unknown[];
  textFormatter?: (v: string) => string;
  /** Multi filter: the filters shown together (default: the column's own filter + a set filter). */
  filters?: Array<{ filter: FilterKind | GridComponent<FilterComponentParams<T>>; filterParams?: FilterParams<T>; display?: 'inline' | 'subMenu' }>;
  /** Date filter: named ranges to offer (default: all built-in ones). */
  dateRanges?: Array<NamedDateRange | { key: string; label: string; range: () => { from: Date; to: Date } }>;
  /** Date filter: hide the named ranges. */
  suppressDateRanges?: boolean;
  [key: string]: unknown;
}

export type NamedDateRange = 'today' | 'yesterday' | 'tomorrow' | 'thisWeek' | 'lastWeek' | 'nextWeek' | 'thisMonth' | 'lastMonth' | 'nextMonth' | 'thisQuarter' | 'lastQuarter' | 'thisYear' | 'lastYear' | 'yearToDate' | 'last7Days' | 'last30Days' | 'last90Days';

export interface RowNumbersOptions {
  headerName?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  resizable?: boolean;
  /** Let users drag the bottom edge of a row number to change that row's height. */
  enableRowResizer?: boolean;
}

export interface FullWidthCellRendererParams<T = any> {
  data: T | undefined;
  node: RowNode<T>;
  rowIndex: number;
  api: import('./api.js').GridApi<T>;
  [key: string]: unknown;
}

export type GroupInterval = 'year' | 'quarter' | 'month' | 'week' | 'day' | 'hour';
export type ShowValuesAs = 'value' | 'percentOfGrandTotal' | 'percentOfParentTotal' | 'percentOfRowTotal';

export type QuickAccessBuiltIn = 'undo' | 'redo' | 'copy' | 'find' | 'clearFilters' | 'clearSort' | 'autosize' | 'exportCsv' | 'calculatedColumn' | 'density';
export interface QuickAccessItem<T = any> {
  key: string;
  label: string;
  /** A built-in icon name (e.g. 'download', 'filter', 'chart'); without one the label is shown. */
  icon?: string;
  shortcut?: string;
  action(api: import('./api.js').GridApi<T>): void;
  disabled?(api: import('./api.js').GridApi<T>): boolean;
}
