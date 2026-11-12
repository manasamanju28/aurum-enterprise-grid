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

export type FilterKind = 'text' | 'number' | 'date' | 'set' | 'boolean';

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
  filter?: FilterKind | boolean;
  filterParams?: { values?: unknown[]; textFormatter?: (v: string) => string };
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
  showRowGroup?: boolean;
  cellRendererSelector?: never;
}

export interface ColGroupDef<T = any> {
  groupId?: string;
  headerName: string;
  children: Array<ColDef<T> | ColGroupDef<T>>;
  headerClass?: string;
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
export type ColumnFilterModel = SimpleFilterModel | CombinedFilterModel;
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
  extra?: Record<string, unknown>;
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
  | 'loadError';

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
  /** Datasource for `rowModelType: 'serverSide'`: the server groups, sorts, filters and aggregates. */
  serverSideDatasource?: IServerSideDatasource<T>;
  /** Server-side model: how many leaf rows a group row holds (default: the row's `childCount` field). */
  getChildCount?: (data: T) => number | undefined;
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
  groupDisplayType?: 'singleColumn';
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

  theme?: string | Partial<ThemeTokens>;
  /** Show a compact status bar (rows / filtered / selected). Enterprise adds aggregations. */
  statusBar?: boolean;
  loading?: boolean;
  overlayNoRowsText?: string;
  overlayLoadingText?: string;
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
