/* Aurum Grid public types. Names intentionally mirror the AG Grid API so that
 * existing column definitions and grid options port with minimal change. */

import type { GridApi } from './api.js';
import type { RowNode } from './row-node.js';
import type { Column } from './column.js';

export type SortDirection = 'asc' | 'desc' | null;
export type PinnedSide = 'left' | 'right' | null;
export type AggFuncName = 'sum' | 'avg' | 'min' | 'max' | 'count' | 'first' | 'last';
export type AggFunc = AggFuncName | (string & {}) | ((values: unknown[] & AggFuncParams) => unknown);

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
  /** Header tooltip: text, true (the header name) or a function. */
  headerTooltip?: TooltipDefinition<T>;
  /** @deprecated AG Grid: use headerTooltip. */
  headerTooltipValueGetter?: (params: { value: unknown; colDef: unknown; column?: unknown; columnGroup?: unknown; location: string; api: GridApi<T> }) => string | null | undefined;
  width?: number;
  /** Keep this column's width when the grid stretches columns to fit (autoSizeStrategy). */
  suppressSizeToFit?: boolean;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  hide?: boolean;
  pinned?: PinnedSide | boolean;
  /** Keep the column in place; 'left' / 'right' keep it at that edge. */
  lockPosition?: boolean | 'left' | 'right';
  resizable?: boolean;
  sortable?: boolean;
  /** 'asc' / 'desc', or { direction, type: 'absolute' } to sort by absolute value. */
  sort?: SortDirection | SortDef;
  sortIndex?: number;
  /** Sort comparator: one function, or one per sort type ({ default, absolute }). */
  comparator?: SortComparatorFn<T> | Partial<Record<'default' | 'absolute', SortComparatorFn<T>>>;
  /** A built-in filter ('text', 'number', 'date', 'set', 'boolean', 'multi'), or your own filter component (IFilter). */
  filter?: FilterKind | boolean | GridComponent<FilterComponentParams<T>> | ColumnFilterDef<T> | (string & {});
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
  /** A function, or an expression string such as "'£' + x" (x = the value). */
  valueFormatter?: ((params: ValueFormatterParams<T>) => string) | string;
  /** A function, or an expression string such as "data.qty = Number(newValue)". */
  valueSetter?: ((params: ValueSetterParams<T>) => boolean) | string;
  /** A function, or an expression string such as "Number(newValue)". */
  valueParser?: ((params: ValueParserParams<T>) => unknown) | string;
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
  headerClass?: string | string[] | ((params: { colDef: ColDef<T>; column: Column<T> | null; api: GridApi<T> }) => string | string[] | undefined);
  /** One or more column types: built-in ('numericColumn', 'rightAligned', 'dateColumn') or from gridOptions.columnTypes. */
  type?: 'numericColumn' | 'rightAligned' | 'dateColumn' | string | string[];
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
  checkboxSelection?: boolean | ((params: CellClassParams<T>) => boolean);
  headerCheckboxSelection?: boolean;
  rowDrag?: boolean | ((params: CellClassParams<T>) => boolean);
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
  /**
   * How an edit on a group row is spread over its rows (AG Grid): true (built-in defaults: sum → 'uniform',
   * avg / no aggFunc → 'overwrite'), false (not editable), a strategy object, or your function.
   */
  groupRowValueSetter?: boolean | null | GroupRowValueSetterOptions<T> | ((params: GroupRowValueSetterParams<T>) => void | boolean | undefined | Array<{ node: RowNode<T>; value: unknown }>);
  /** Show the value as a percentage: of the grand total, of its parent group, or of its row (pivot). */
  /** Show the values as a share of a total: a mode name, or { type, params, precision }. */
  showValuesAs?: ShowValuesAs | { type: ShowValuesAs; params?: unknown; precision?: number } | null;
  /** Set on columns made with the calculated-column editor (they can be edited and removed there). */
  calculated?: boolean;

  /* ---- AG Grid 36 column properties ---- */
  /** The data type: 'text' | 'number' | 'bigint' | 'boolean' | 'date' | 'dateString' | 'dateTime' | 'dateTimeString' | 'object' | your own (dataTypeDefinitions); true (default) infers it from the data; false turns it off. */
  cellDataType?: string | boolean;
  /** Cells in this column may hold formulas ("=…"). */
  allowFormula?: boolean;
  /** A calculated column's expression (calculatedColumns), e.g. "price * qty". */
  calculatedExpression?: string;
  calculatedColumnReadOnly?: boolean;
  /** The key used to group, set-filter and pivot complex values. */
  keyCreator?: (params: { value: unknown; data: T | undefined; node: RowNode<T> | null; colDef: ColDef<T>; column: Column<T>; api: GridApi<T> }) => string;
  /** How two values are compared for changes (cell flash, undo). */
  equals?: (a: unknown, b: unknown) => boolean;
  /** Cell tooltip: text, true (the value) or a function. */
  tooltip?: TooltipDefinition<T>;
  tooltipComponentSelector?: (params: TooltipComponentParams<T>) => { component: GridComponent<TooltipComponentParams<T>>; params?: Record<string, unknown> } | undefined;
  /** Icons for this column, by name (e.g. sortAscending: '<svg…>' or an element factory). */
  icons?: Record<string, string | (() => string | HTMLElement)>;
  /** Keyboard navigation skips this cell. */
  suppressNavigable?: boolean | ((params: CellClassParams<T>) => boolean);
  /** No note actions for these cells. */
  suppressNoteActions?: boolean | ((params: CellClassParams<T>) => boolean);
  /** Return true to let the browser handle a key in this column instead of the grid. */
  suppressKeyboardEvent?: (params: { event: KeyboardEvent; editing: boolean; node: RowNode<T>; data: T | undefined; column: Column<T>; colDef: ColDef<T>; api: GridApi<T> }) => boolean;
  suppressPaste?: boolean | ((params: CellClassParams<T>) => boolean);
  suppressFillHandle?: boolean;
  initialHide?: boolean;
  /** Users can't hide or show the column (menus, tool panel). */
  lockVisible?: boolean;
  /** Exports use the valueFormatter (default true). */
  useValueFormatterForExport?: boolean;
  /** Edit with one click in this column. */
  singleClickEdit?: boolean;
  /** Imported / pasted text goes through the valueParser (default true). */
  useValueParserForImport?: boolean;
  onCellValueChanged?: (event: GridEvent<T>) => void;
  onCellClicked?: (event: GridEvent<T>) => void;
  onCellDoubleClicked?: (event: GridEvent<T>) => void;
  onCellContextMenu?: (event: GridEvent<T>) => void;
  /** The text the quick filter searches in this column. */
  getQuickFilterText?: (params: { value: unknown; node: RowNode<T>; data: T | undefined; column: Column<T>; colDef: ColDef<T>; api: GridApi<T> }) => string;
  /** The value the column filter tests (instead of the cell value). */
  filterValueGetter?: string | ((params: { data: T | undefined; node: RowNode<T>; colDef: ColDef<T>; column: Column<T>; api: GridApi<T>; getValue: (field: string) => unknown }) => unknown);
  suppressFloatingFilterButton?: boolean;
  /** Your own date picker for date filters. */
  dateComponent?: GridComponent<Record<string, unknown>>;
  dateComponentParams?: Record<string, unknown>;
  /** The text Find searches in this column. */
  getFindText?: (params: { value: unknown; node: RowNode<T>; data: T | undefined; column: Column<T>; colDef: ColDef<T>; api: GridApi<T> }) => string | null;
  /** Legacy tabbed column menu: which tabs to show. */
  menuTabs?: Array<'filterMenuTab' | 'generalMenuTab' | 'columnsMenuTab'>;
  columnChooserParams?: { suppressColumnFilter?: boolean; suppressColumnSelectAll?: boolean; suppressColumnExpandAll?: boolean; suppressSyncLayoutWithGrid?: boolean };
  /** No menu button in this header. */
  suppressHeaderMenuButton?: boolean;
  /** Column menu items: names of built-in items and your own, or a function. */
  mainMenuItems?: Array<string | MenuItemDef> | ((params: { column: Column<T>; defaultItems: string[]; api: GridApi<T> }) => Array<string | MenuItemDef>);
  columnMenuItems?: Array<string | MenuItemDef> | ((params: { column: Column<T>; defaultItems: string[]; api: GridApi<T> }) => Array<string | MenuItemDef>);
  contextMenuItems?: Array<string | MenuItemDef> | ((params: GetContextMenuItemsParams<T>) => Array<string | MenuItemDef>);
  /** How integrated charts use the column. */
  chartDataType?: 'category' | 'series' | 'time' | 'excluded';
  initialPinned?: boolean | 'left' | 'right';
  /** Users can't change the pinning. */
  lockPinned?: boolean;
  initialPivot?: boolean;
  pivotIndex?: number | null;
  initialPivotIndex?: number;
  pivotComparator?: (a: string, b: string) => number;
  pivotSort?: SortDirection;
  initialPivotSort?: SortDirection;
  /** What a row still loading (infinite / server-side) shows in this column. */
  loadingCellRenderer?: GridComponent<Record<string, unknown>>;
  loadingCellRendererParams?: Record<string, unknown>;
  loadingCellRendererSelector?: (params: { node: RowNode<T> }) => { component: GridComponent<Record<string, unknown>>; params?: Record<string, unknown> } | undefined;
  /** Flash cells in this column when their value changes. */
  enableCellChangeFlash?: boolean;
  /** The text shown while dragging a row by this column's handle. */
  rowDragText?: (params: { rowNode: RowNode<T>; rowNodes?: RowNode<T>[]; columns?: Column<T>[]; defaultTextValue: string }, dragItemCount: number) => string;
  /** Drag rows out of the grid by this cell (HTML drag and drop). */
  dndSource?: boolean | ((params: CellClassParams<T>) => boolean);
  dndSourceOnRowDrag?: (params: { rowNode: RowNode<T>; dragEvent: DragEvent }) => void;
  initialRowGroup?: boolean;
  initialRowGroupIndex?: number;
  initialAggFunc?: AggFunc;
  valueIndex?: number | null;
  initialValueIndex?: number;
  /** The aggregation used when the column becomes a value column (default 'sum'). */
  defaultAggFunc?: string;
  /** The aggregations users may pick for this column. */
  /** @deprecated use rowSelection.hideDisabledCheckboxes (legacy rowSelection: show disabled checkboxes) */
  showDisabledCheckboxes?: boolean;
  /** @deprecated use rowSelection.selectAll: 'filtered' */
  headerCheckboxSelectionFilteredOnly?: boolean;
  /** @deprecated use rowSelection.selectAll: 'currentPage' */
  headerCheckboxSelectionCurrentPageOnly?: boolean;
  /** @deprecated use groupHierarchy */
  rowGroupingHierarchy?: ColDef<T>['groupHierarchy'];
  allowedAggFuncs?: string[];
  initialShowValuesAs?: ShowValuesAs | { type: ShowValuesAs; params?: unknown; precision?: number } | null;
  /** Show Values As settings: precision (default 2), suppressHeaderIndicator, and your own modes. */
  showValuesAsDef?: import('./show-values-as.js').ShowValuesAsDef | null;
  /** Users can choose Show Values As for this column (column menu). */
  enableShowValuesAs?: boolean;
  /** Group by parts of a date column: ['year', 'month'] (or your own column definitions). */
  groupHierarchy?: Array<string | ColDef<T>>;
  initialSort?: SortDirection | SortDef;
  initialSortIndex?: number;
  /** The order clicking the header steps through, e.g. ['desc', 'asc', null]. */
  sortingOrder?: Array<SortDirection | SortDef>;
  /** Show the "not sorted" icon on sortable columns. */
  unSortIcon?: boolean;
  /** How many rows this cell spans (AG Grid rowSpan). */
  rowSpan?: (params: CellClassParams<T>) => number;
  initialWidth?: number;
  initialFlex?: number;
  /** Auto-size leaves this column alone. */
  suppressAutoSize?: boolean;
  /** Pivot result columns: the value column they show. */
  pivotValueColumn?: Column<T> | null;
  pivotTotalColumnIds?: string[];
  /** Don't stretch this header up through empty group rows. */
  suppressSpanHeaderHeight?: boolean;
  /** Users can rename the column from its header (editableHeader is the same). */
  headerNameEditable?: boolean;
  /** The header text from a function or expression. */
  headerValueGetter?: string | ((params: { colDef: ColDef<T>; column: Column<T> | null; location: string | null; api: GridApi<T> }) => string);
  headerStyle?: Partial<CSSStyleDeclaration> | ((params: { colDef: ColDef<T>; column: Column<T> | null; api: GridApi<T> }) => Partial<CSSStyleDeclaration> | undefined);
  /** Return true to let the browser handle a key on this header. */
  suppressHeaderKeyboardEvent?: (params: { event: KeyboardEvent; column: Column<T>; colDef: ColDef<T>; api: GridApi<T> }) => boolean;
  toolPanelClass?: string | string[] | ((params: { colDef: ColDef<T>; column: Column<T> | null; api: GridApi<T> }) => string | string[] | undefined);
  /** Hide from the columns tool panel. */
  suppressColumnsToolPanel?: boolean;
  /** Hide from the filters tool panel. */
  suppressFiltersToolPanel?: boolean;
  pivotKeys?: string[];
  /** ARIA role of the cells (default 'gridcell'). */
  cellAriaRole?: string;
  /** Anything you want to keep with the column. */
  context?: unknown;
  /** No context menu on this header. */
  suppressHeaderContextMenu?: boolean;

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
  headerName?: string;
  children: Array<ColDef<T> | ColGroupDef<T>>;
  headerClass?: string | string[];
  /** Show this group only when its parent group is 'open' or 'closed'. */
  columnGroupShow?: 'open' | 'closed';
  /** Don't keep the group's label in view while scrolling sideways. */
  suppressStickyLabel?: boolean;
  /** Your own group header component. */
  headerGroupComponent?: GridComponent<HeaderGroupComponentParams<T>>;
  headerGroupComponentParams?: Record<string, unknown>;
  mainMenuItems?: Array<string | MenuItemDef> | ((params: { columnGroup: unknown; defaultItems: string[]; api: GridApi<T> }) => Array<string | MenuItemDef>);
  columnMenuItems?: Array<string | MenuItemDef> | ((params: { columnGroup: unknown; defaultItems: string[]; api: GridApi<T> }) => Array<string | MenuItemDef>);
  headerNameEditable?: boolean;
  headerValueGetter?: string | ((params: { colDef: ColGroupDef<T>; columnGroup: unknown; location: string | null; api: GridApi<T> }) => string);
  headerTooltip?: TooltipDefinition<T>;
  /** @deprecated AG Grid: use headerTooltip. */
  headerTooltipValueGetter?: (params: { value: unknown; colDef: unknown; column?: unknown; columnGroup?: unknown; location: string; api: GridApi<T> }) => string | null | undefined;
  headerStyle?: Partial<CSSStyleDeclaration> | ((params: { colDef: ColGroupDef<T>; api: GridApi<T> }) => Partial<CSSStyleDeclaration> | undefined);
  suppressHeaderKeyboardEvent?: (params: { event: KeyboardEvent; api: GridApi<T> }) => boolean;
  toolPanelClass?: string | string[] | ((params: { colDef: ColGroupDef<T>; api: GridApi<T> }) => string | string[] | undefined);
  suppressColumnsToolPanel?: boolean;
  suppressFiltersToolPanel?: boolean;
  tooltipComponent?: GridComponent<TooltipComponentParams<T>>;
  tooltipComponentParams?: Record<string, unknown>;
  pivotKeys?: string[];
  cellAriaRole?: string;
  context?: unknown;
  wrapHeaderText?: boolean;
  autoHeaderHeight?: boolean;
  suppressHeaderContextMenu?: boolean;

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
  aggFunc?: AggFuncName | (string & {}) | null;
  /** Show Values As (percent of total, parent or row); absent shows the values. */
  showValuesAs?: ShowValuesAs | { type: ShowValuesAs; params?: unknown; precision?: number } | null;
  /** 'absolute' when sorted by absolute value. */
  sortType?: 'default' | 'absolute' | null;
  valueIndex?: number | null;
  pivot?: boolean | null;
  pivotIndex?: number | null;
  pivotSort?: SortDirection;
  /** A header name the user typed (header rename). */
  headerName?: string | null;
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
  readOnly?: boolean;
}

/** A note (AG Grid Note): kept by the grid, or by your gridOptions.notesDataSource. */
export interface Note<TMetadata = any> {
  text: string;
  readOnly?: boolean;
  author?: string;
  createdAt?: string;
  updatedAt?: string;
  metadata?: TMetadata;
}

/** Where notes are stored (AG Grid NotesDataSource). */
export interface NotesDataSource<TMetadata = any> {
  init?(params: { api: unknown; context?: unknown }): void;
  getNote(params: { column: Column; rowNode: RowNode; location?: 'cell' }): Note<TMetadata> | undefined;
  setNote(params: { column: Column; rowNode: RowNode; location?: 'cell'; note: Note<TMetadata> | undefined }): void;
  destroy?(): void;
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
  /** Anything to keep with this level (api.getServerSideGroupLevelState().info, isApplyServerSideTransaction). */
  groupLevelInfo?: unknown;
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
  status: 'Applied' | 'StoreNotFound' | 'StoreLoading' | 'StoreWaitingToLoad' | 'Cancelled' | 'StoreNotStarted';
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
  /** Icon: a built-in icon name, or an element */
  icon?: string | HTMLElement;
  cssClasses?: string[];
  /** Tooltip text for the item. */
  tooltip?: string;
  /** Keep the menu open after this item is chosen. */
  suppressCloseOnSelect?: boolean;
}

/** AG Grid's built-in menu item names (column menu, context menu, toolbar menus). */
export type DefaultMenuItem =
  | 'moveLeft' | 'moveRight' | 'pinSubMenu' | 'pinLeft' | 'pinRight' | 'clearPinned'
  | 'pinRowSubMenu' | 'pinTop' | 'pinBottom' | 'unpinRow' | 'valueAggSubMenu' | 'showValuesAsSubMenu'
  | 'autoSizeThis' | 'autoSizeAll' | 'rowGroup' | 'rowUnGroup' | 'resetColumns' | 'expandAll' | 'contractAll'
  | 'copy' | 'copyWithHeaders' | 'copyWithGroupHeaders' | 'cut' | 'paste' | 'note' | 'export' | 'csvExport'
  | 'excelExport' | 'pdfExport' | 'separator' | 'pivotChart' | 'chartRange' | 'columnFilter' | 'columnChooser'
  | 'calculatedColumn' | 'editCalculatedColumn' | 'removeCalculatedColumn' | 'editColumnName'
  | 'sortAscending' | 'sortDescending' | 'sortAbsoluteAscending' | 'sortAbsoluteDescending' | 'sortUnSort';

export interface GetContextMenuItemsParams<T = any> {
  node: RowNode<T> | null;
  column: Column<T> | null;
  value: unknown;
  api: GridApi<T>;
  /** The default items: AG Grid item names (and any MenuItemDefs modules add). */
  defaultItems: Array<string | MenuItemDef>;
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
  /**
   * Up to 8 chart series colours for this theme (CSS colours). Charts use them through --agr-chart-1..8,
   * so changing the theme recolours open charts. Leave out to get a palette matched to the scheme and accent.
   */
  chart?: string[];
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
  | 'columnValueChanged'
  | 'columnGroupOpened'
  | 'columnHeaderMouseOver'
  | 'columnHeaderMouseLeave'
  | 'columnHeaderClicked'
  | 'columnHeaderContextMenu'
  | 'cellKeyDown'
  | 'tooltipShow'
  | 'tooltipHide'
  | 'cellMouseOver'
  | 'cellMouseOut'
  | 'cellMouseDown'
  | 'rowDoubleClicked'
  | 'virtualRowRemoved'
  | 'expandOrCollapseAll'
  | 'batchEditingStarted'
  | 'batchEditingStopped'
  | 'cutStart'
  | 'cutEnd'
  | 'pasteStart'
  | 'pasteEnd'
  | 'cellSelectionDeleteStart'
  | 'cellSelectionDeleteEnd'
  | 'rangeDeleteStart'
  | 'rangeDeleteEnd'
  | 'cellSelectionChanged'
  | 'fillStart'
  | 'fillEnd'
  | 'columnPivotChanged'
  | 'columnPivotModeChanged'
  | 'pivotMaxColumnsExceeded'
  | 'cellEditRequest'
  | 'bulkEditingStarted'
  | 'bulkEditingStopped'
  | 'undoStarted'
  | 'undoEnded'
  | 'redoStarted'
  | 'redoEnded'
  | 'newColumnsLoaded'
  | 'gridColumnsChanged'
  | 'columnEverythingChanged'
  | 'columnsReset'
  | 'virtualColumnsChanged'
  | 'asyncTransactionsFlushed'
  | 'pinnedRowsChanged'
  | 'bodyScrollEnd'
  | 'gridSizeChanged'
  | 'firstDataRendered'
  | 'rowResizeStarted'
  | 'rowResizeEnded'
  | 'columnMenuVisibleChanged'
  | 'contextMenuVisibleChanged'
  | 'filterOpened'
  | 'componentStateChanged'
  | 'issueRaised'
  | 'headerFocused'
  | 'floatingFilterUiChanged'
  | 'filterUiChanged'
  | 'filterModified'
  | 'dragStarted'
  | 'dragStopped'
  | 'dragCancelled'
  | 'rowDragLeave'
  | 'calculatedColumnCreated'
  | 'calculatedColumnChanged'
  | 'calculatedColumnExpressionChanged'
  | 'calculatedColumnRemoved'
  | 'calculatedColumnValidationStateChanged'
  | 'toolPanelVisibleChanged'
  | 'toolPanelSizeChanged'
  | 'advancedFilterBuilderVisibleChanged'
  | 'chartCreated'
  | 'chartRangeSelectionChanged'
  | 'chartOptionsChanged'
  | 'chartDestroyed'
  | 'storeRefreshed';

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

/** gridOptions.on<Event> for every grid event (onCellClicked, onColumnGroupOpened, …), as in AG Grid. */
export type GridEventCallbacks<T = any> = { [K in GridEventType as `on${Capitalize<K>}`]?: (event: GridEvent<T>) => void };

export interface GridOptions<T = any> extends GridEventCallbacks<T> {
  /** Sort accented characters by locale (localeCompare): slower, but é sorts next to e. */
  accentedSort?: boolean;
  /** Show the advanced filter (needs the AdvancedFilterModule): a filter bar above the grid; column filters are turned off. */
  enableAdvancedFilter?: boolean;
  /** Let the advanced filter use hidden columns too. */
  includeHiddenColumnsInAdvancedFilter?: boolean;
  /** Put the advanced filter bar in this element instead of above the grid. */
  advancedFilterParent?: HTMLElement | null;
  /** The advanced filter bar: its buttons (default ['apply']) and whether to hide the Builder button. */
  advancedFilterParams?: { buttons?: FilterAction[]; suppressBuilderButton?: boolean };
  /** The advanced filter builder: minWidth (500), showMoveButtons, addSelectWidth (120), pillSelectMinWidth (140), pillSelectMaxWidth, buttons (['apply', 'cancel']), suppressFullScreenButton. */
  advancedFilterBuilderParams?: {
    minWidth?: number;
    showMoveButtons?: boolean;
    addSelectWidth?: number;
    pillSelectMinWidth?: number;
    pillSelectMaxWidth?: number;
    buttons?: FilterAction[];
    suppressFullScreenButton?: boolean;
  };
  /** @deprecated Kept for compatibility: the advanced filter never uses eval. */
  suppressAdvancedFilterEval?: boolean;
  /** Enterprise: filter: true uses the type's default filter instead of the set filter. */
  suppressSetFilterByDefault?: boolean;
  /** Filters keep their logic in a handler (colDef.filter = { component, handler, doesFilterPass }). */
  enableFilterHandlers?: boolean;
  /** Filter handlers by name, for colDef.filter.handler. */
  filterHandlers?: Record<string, (params: { colDef: ColDef<T>; column: Column<T>; api: import('./api.js').GridApi<T>; context: unknown }) => FilterHandler<T>>;
  /** Find options: currentPageOnly, caseSensitive, searchDetail (also search detail grids). */
  findOptions?: { currentPageOnly?: boolean; caseSensitive?: boolean; searchDetail?: boolean };
  /** Infinite / server-side: how many block loads may run at once (default 2; -1 no limit). */
  maxConcurrentDatasourceRequests?: number;
  /** Infinite / server-side: keep at most this many blocks; the least recently used are dropped. */
  maxBlocksInCache?: number;
  /** Infinite: extra rows shown past the last loaded row, so scrolling loads more (default 1 block). */
  cacheOverflowSize?: number;
  /** Infinite: rows shown before the first block loads (default one block). */
  infiniteInitialRowCount?: number;
  /** Infinite / server-side: wait this long (ms) after scrolling before loading blocks. */
  blockLoadDebounceMillis?: number;
  /** Open groups when made: return true to open (overrides groupDefaultExpanded). */
  isGroupOpenByDefault?: (params: { rowNode: RowNode<T>; rowGroupColumn: Column<T> | undefined; level: number; field: string; key: string }) => boolean;
  /** Backspace starts editing with an empty value (instead of clearing the cell). */
  enableCellEditingOnBackspace?: boolean;
  /** Aggregation functions can't be changed from the menus and tool panels. */
  functionsReadOnly?: boolean;
  /** Calculated columns on (AG Grid name; same as enableCalculatedColumns). */
  calculatedColumns?: boolean;
  /** Turn off CSV export (menus and api). */
  suppressCsvExport?: boolean;
  /** Params every CSV export starts from (the params you pass win). */
  defaultCsvExportParams?: import('./api.js').CsvExportParams<T>;
  /** Params every Excel export starts from (the params you pass win). */
  defaultExcelExportParams?: Record<string, unknown>;
  /** Params every PDF export starts from (the params you pass win). */
  defaultPdfExportParams?: Record<string, unknown>;
  /** Excel export styles: an id matching a cell's cellClass (or 'header' / 'headerGroup') styles that cell. */
  excelStyles?: Array<Record<string, unknown> & { id: string }>;
  /** Turn off Excel export (menus and api). */
  suppressExcelExport?: boolean;
  /** Turn off PDF export (menus and api). */
  suppressPdfExport?: boolean;
  /** Your own aggregation functions by name (colDef.aggFunc: 'myFunc'). */
  aggFuncs?: Record<string, (params: AggFuncParams<T>) => unknown>;
  /** Pivot mode: rows grouped by the row group columns, columns made from the pivot columns' values. */
  pivotMode?: boolean;
  /** Pivot mode: a total column per value across all pivot keys, 'before' or 'after' the pivot columns. */
  pivotRowTotals?: 'before' | 'after';
  /** Pivot mode: a total column per value for each pivot column group, 'before' or 'after' its children. */
  pivotColumnGroupTotals?: 'before' | 'after';
  /** Pivot column groups with totals open at the start: levels (-1 = all, default 0). */
  pivotDefaultExpanded?: number;
  /** Pivot column groups with totals can't be opened / closed. */
  suppressExpandablePivotGroups?: boolean;
  /** With one value column, no header row for the value name. */
  removePivotHeaderRowWhenSingleValueColumn?: boolean;
  /** Most pivot columns to make; past it the pivot isn't applied and pivotMaxColumnsExceeded fires. */
  pivotMaxGeneratedColumns?: number;
  /** Keep generated pivot columns in sorted order when the data changes. */
  enableStrictPivotColumnOrder?: boolean;
  /** Pivot mode: no auto group column. */
  pivotSuppressAutoColumn?: boolean;
  /** Change each generated pivot column definition. */
  processPivotResultColDef?: (colDef: ColDef<T>) => void;
  /** Change each generated pivot column group definition. */
  processPivotResultColGroupDef?: (colGroupDef: ColGroupDef<T>) => void;
  /** Show the pivot panel: 'always', 'onlyWhenPivoting' or 'never' (default). */
  pivotPanelShow?: 'always' | 'onlyWhenPivoting' | 'never';
  /** No sort toggle on the pivot panel chips. */
  pivotPanelSuppressSort?: boolean;
  /** No sort toggle on the row group panel chips. */
  rowGroupPanelSuppressSort?: boolean;
  /** Height of the column group header rows (default headerHeight). */
  groupHeaderHeight?: number;
  /** Pivot mode: height of the column header row. */
  pivotHeaderHeight?: number;
  /** Pivot mode: height of the column group header rows. */
  pivotGroupHeaderHeight?: number;
  /** Your own aggregation of a whole group row: return its aggData. */
  getGroupRowAgg?: (params: { nodes: RowNode<T>[]; api: GridApi<T>; context?: unknown }) => Record<string, unknown>;
  /** Aggregate every child row, including rows the filters hide. */
  suppressAggFilteredOnly?: boolean;
  /** Aggregate the top level (grand total) even with no grand total row. */
  alwaysAggregateAtRootLevel?: boolean;
  /** After an edit, aggregate only the changed columns again. */
  aggregateOnlyChangedColumns?: boolean;
  /** Tab moves to the next editable cell without starting to edit it. */
  suppressStartEditOnTab?: boolean;
  /** Full-row editing: return user-facing messages to block saving the row, or null when valid. */
  getFullRowEditValidationErrors?: (params: { editorsState: Array<{ colId: string; value: unknown; column?: Column<T> }>; node: RowNode<T>; data: T | undefined; api: GridApi<T> }) => string[] | null;
  /** Invalid edits: 'revert' drops them (default, as AG Grid), 'block' keeps the editor open. */
  invalidEditValueMode?: 'block' | 'revert';
  /** Neither single nor double click starts editing. */
  suppressClickEdit?: boolean;
  /** The grid never changes the data on edit / paste / fill: it fires cellEditRequest for your app to do it. */
  readOnlyEdit?: boolean;
  /** Enter moves the focus down (Shift+Enter up) instead of starting to edit. */
  enterNavigatesVertically?: boolean;
  /** After an edit, Enter moves the focus down (Shift+Enter up). */
  enterNavigatesVerticallyAfterEdit?: boolean;
  /** Group rows of grouped columns can be edited: the new key is written to every row in the group. */
  enableGroupEdit?: boolean;
  /** Group again after an edit changes a grouped column (false keeps rows where they are). */
  refreshAfterGroupEdit?: boolean;
  /** Copies include the column headers. */
  copyHeadersToClipboard?: boolean;
  /** Copies include the column group headers (and the column headers). */
  copyGroupHeadersToClipboard?: boolean;
  /** Column separator for copy and paste (default tab). */
  clipboardDelimiter?: string;
  /** Drop the blank last line some spreadsheets add when pasting. */
  suppressLastEmptyLineOnPaste?: boolean;
  /** Don't use the browser Clipboard API (use the copy-command fallback). */
  suppressClipboardApi?: boolean;
  /** Turn off Ctrl+X (cut). */
  suppressCutToClipboard?: boolean;
  /** Text for each header in a copy. */
  processHeaderForClipboard?: (params: { column: Column<T>; api: GridApi<T>; context?: unknown }) => unknown;
  /** Text for each group header in a copy. */
  processGroupHeaderForClipboard?: (params: { columnGroup: unknown; api: GridApi<T>; context?: unknown }) => unknown;
  /** Do the copy yourself: receives the text instead of the clipboard. */
  sendToClipboard?: (params: { data: string; api: GridApi<T>; context?: unknown }) => void;
  /** Change pasted data (rows of cells) before it is applied; return null to cancel. */
  processDataFromClipboard?: (params: { data: string[][]; api: GridApi<T>; context?: unknown }) => string[][] | null;
  /** The grid's id (api.getGridId); generated when not given. */
  gridId?: string;
  /** How long (ms) a flashed cell keeps its colour (default 500). */
  cellFlashDuration?: number;
  /** How long (ms) the flash fades out (default 400). */
  cellFadeDuration?: number;
  /** Where notes are stored and read; setting it turns notes on (AG Grid notesDataSource). */
  notesDataSource?: NotesDataSource;
  /** 'hover' (default) shows a cell's note on hover; 'click' shows it on click. */
  noteTrigger?: 'hover' | 'click';
  /** Delay (ms) before a note shows on hover (default 180). */
  noteShowDelay?: number;
  /** Delay (ms) before a note hides when the pointer leaves (default 0). */
  noteHideDelay?: number;
  /** Use the browser's own tooltips (title attribute) instead of the grid's. */
  enableBrowserTooltips?: boolean;
  /** 'hover' shows tooltips on mouse hover only, 'focus' on keyboard focus only (default both). */
  tooltipTrigger?: 'hover' | 'focus';
  /** Delay (ms) before the next tooltip when moving straight from one to another (default 200). */
  tooltipSwitchShowDelay?: number;
  /** The tooltip follows the mouse. */
  tooltipMouseTrack?: boolean;
  /** The tooltip stays open while the pointer is over it, so you can click or select in it. */
  tooltipInteraction?: boolean;
  /** The steps a header click goes through, e.g. ['desc', 'asc', null] (colDef.sortingOrder overrides). */
  sortingOrder?: Array<SortDirection | SortDef>;
  /** Show the "not sorted" icon on every sortable column. */
  unSortIcon?: boolean;
  /** Icons by AG Grid name (sortAscending, menu, filter, …): markup, or a function returning an element. */
  icons?: Record<string, string | (() => string | HTMLElement)>;
  /** The header name editor (colDef.headerNameEditable): applyMode 'live' (default) or 'deferred' (Apply / Cancel). */
  columnHeaderEdit?: { applyMode?: 'live' | 'deferred'; suppressColumnHighlighting?: boolean };
  columnDefs?: AnyColDef<T>[];
  defaultColDef?: ColDef<T>;
  /** Reusable column settings by name; a colDef picks them with `type: 'name'` or `type: ['a', 'b']`. */
  columnTypes?: Record<string, ColDef<T>>;
  /** Default settings for column groups. */
  defaultColGroupDef?: Partial<ColGroupDef<T>>;
  /** Anything you want callbacks to see (params.context). */
  context?: unknown;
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
  /** @deprecated use cellSelection: true */
  enableRangeSelection?: boolean;
  /** @deprecated use cellSelection.handle: { mode: 'range' } */
  enableRangeHandle?: boolean;
  /** @deprecated use cellSelection.handle.direction */
  fillHandleDirection?: 'x' | 'y' | 'xy';
  /** @deprecated use cellSelection.handle.suppressClearOnFillReduction */
  suppressClearOnFillReduction?: boolean;
  /** @deprecated use cellSelection.handle.setFillValue */
  fillOperation?: (params: any) => unknown;
  /** @deprecated use cellSelection.suppressMultiRanges */
  suppressMultiRangeSelection?: boolean;
  /** @deprecated use rowSelection.enableClickSelection */
  suppressRowDeselection?: boolean;
  /** @deprecated use rowSelection.copySelectedRows: false */
  suppressCopyRowsToClipboard?: boolean;
  /** @deprecated use rowSelection.copySelectedRows */
  suppressCopySingleCellRanges?: boolean;
  /** @deprecated the grid always uses ResizeObserver (no effect) */
  suppressBrowserResizeObserver?: boolean;
  /** @deprecated no effect (use context for your own data) */
  suppressPropertyNamesCheck?: boolean;
  /** @deprecated log every grid event to the console (console.debug) */
  debug?: boolean;
  /** @deprecated false is the same as enableContentVisibilityAuto: true */
  suppressContentVisibilityAuto?: boolean;
  /** @deprecated React only, no effect: custom components are always reactive */
  reactiveCustomComponents?: boolean;
  /** The toolbar above the grid: items (buttons, menus, find, quick filter, group / pivot panels, your components) and alignment. */
  toolbar?: { alignment?: 'left' | 'right'; items: Array<string | Record<string, unknown>> };
  /** Where cell formulas are kept (instead of the row data): getFormula / setFormula, optional init / destroy. */
  formulaDataSource?: {
    init?(params: { api: GridApi<T>; context: unknown }): void;
    getFormula(params: { column: Column<T>; rowNode: RowNode<T> }): string | undefined;
    setFormula(params: { column: Column<T>; rowNode: RowNode<T>; formula: string | undefined; value?: unknown }): void;
    destroy?(): void;
  };
  /** Your formula functions by name: { MYFUNC: { func: ({ row, column, args, values }) => value } }. */
  formulaFuncs?: import('./formula.js').FormulaFuncs;
  /** AG Grid 32+ style: `{ handle: { mode: 'fill', direction?: 'x' | 'y' | 'xy' } }`. */
  cellSelection?: boolean | CellSelectionOptions<T>;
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
  /** Separator in server-side `pivotResultFields` (default `_`). */
  serverSidePivotResultFieldSeparator?: string;
  /** Batch window for applyServerSideTransactionAsync, in ms (default 50). */
  asyncTransactionWaitMillis?: number;
  /** Server-side model: open these groups when they load. */
  isServerSideGroupOpenByDefault?: (params: { data: T; rowNode: import('./row-node.js').RowNode<T>; route: string[] }) => boolean;
  cacheBlockSize?: number;
  /** Server-side model: loading rows shown at the top level before the first block arrives. */
  serverSideInitialRowCount?: number;
  /** Server-side model: loading rows show each column's loadingCellRenderer instead of one full-width loading row. */
  suppressServerSideFullWidthLoadingRow?: boolean;
  /** Server-side model: closing a group forgets its rows (they load again when it opens). */
  purgeClosedRowNodes?: boolean;
  /** Server-side model: a sort change reloads every level (by default only the levels it affects). */
  serverSideSortAllLevels?: boolean;
  /** Server-side model: fully loaded levels are sorted in the browser instead of reloaded. */
  serverSideEnableClientSideSort?: boolean;
  /** Server-side model: a filter change reloads only the levels it affects (by default every level). */
  serverSideOnlyRefreshFilteredGroups?: boolean;
  /** Server-side model: expandAll / collapseAll also apply to groups not loaded yet, and override isServerSideGroupOpenByDefault. */
  ssrmExpandAllAffectsAllRows?: boolean;
  /** Server-side model: cacheBlockSize / maxBlocksInCache per level. */
  getServerSideGroupLevelParams?: (params: {
    level: number; parentRowNode?: import('./row-node.js').RowNode<T>; rowGroupColumns: ColumnVO[]; pivotColumns: ColumnVO[]; pivotMode: boolean; api: GridApi<T>; context: unknown;
  }) => { cacheBlockSize?: number; maxBlocksInCache?: number };
  /** Server-side model: return false to cancel a transaction. */
  isApplyServerSideTransaction?: (params: { transaction: ServerSideTransaction<T>; parentNode: import('./row-node.js').RowNode<T>; groupLevelInfo: unknown; api: GridApi<T>; context: unknown }) => boolean;

  /** 'single' / 'multiple', or AG Grid's options object ({ mode: 'singleRow' | 'multiRow', checkboxes, headerCheckbox, … }). */
  rowSelection?: 'single' | 'multiple' | RowSelectionOptions<T>;
  /** Settings for the selection column (rowSelection checkboxes). */
  selectionColumnDef?: Partial<ColDef<T>>;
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
  /** Integrated charts may chart hidden columns too. */
  includeHiddenColumnsInCharts?: boolean;
  /** Chart theme names users can pick from; the first is the default ('ag-default', 'ag-sheets', 'ag-vivid', … or your customChartThemes). */
  chartThemes?: string[];
  /** Your chart themes by name: { palette: { fills: string[] }, baseTheme?: string }. */
  customChartThemes?: Record<string, { baseTheme?: string; palette?: { fills?: string[]; strokes?: string[] }; overrides?: Record<string, unknown> }>;
  /** Chart option overrides (common.title.text, common.legend.enabled, <series>.series.label.enabled). */
  chartThemeOverrides?: Record<string, unknown>;
  /** The chart settings panel: panels ('settings' | 'data' | 'format') and defaultToolPanel. */
  chartToolPanelsDef?: { panels?: Array<'settings' | 'data' | 'format'>; defaultToolPanel?: 'settings' | 'data' | 'format'; settingsPanel?: unknown; formatPanel?: unknown; dataPanel?: unknown };
  /** The chart toolbar items ('chartDownload', 'chartLink', 'chartUnlink', 'chartEdit', 'chartAdvancedSettings'), or a function of { defaultItems }. */
  chartMenuItems?: string[] | ((params: { defaultItems: string[]; api: GridApi<T>; context: unknown }) => string[]);
  /** @deprecated use chartMenuItems */
  getChartToolbarItems?: (params: { defaultItems: string[]; api: GridApi<T>; context: unknown }) => string[];
  /** Put charts made through the API in your own element: append chartRef.chartElement somewhere. */
  createChartContainer?: (chartRef: ChartRef) => void;
  /**
   * Fill the grid's width with its columns. 'fitGridWidth' stretches columns on first render and
   * whenever the grid is resized, never below each column's minWidth (or defaultMinWidth); when
   * they can't all fit, the grid scrolls sideways. Stops once the user drags a column's width.
   */
  /** Size columns at start: fitGridWidth (fill the width), fitProvidedWidth (to a width) or fitCellContents (to content). */
  autoSizeStrategy?: AutoSizeStrategy<T>;
  /** Extra px added to auto-sized columns. */
  autoSizePadding?: number;
  /** Auto-size ignores the header text. */
  skipHeaderOnAutoSize?: boolean;
  isRowSelectable?: (node: RowNode<T>) => boolean;

  rowHeight?: number;
  getRowHeight?: (params: { node: RowNode<T>; data: T | undefined }) => number | undefined;
  /** With no columnDefs, columns are built from the rowData keys and value types (set false to turn this off). */
  autoGenerateColumnDefs?: boolean | { objectValues?: 'group' | 'flatten' | 'skip'; arrayValues?: 'primitives' | 'include' | 'skip' };
  /** Change the column definitions made from the data before they are used. */
  processAutoGeneratedColumnDefs?: (params: { colDefs: Array<ColDef<T> | ColGroupDef<T>>; api: GridApi<T>; context?: unknown }) => Array<ColDef<T> | ColGroupDef<T>> | void;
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
  /** Keep each row's quick-filter text between filter passes (rebuilt when the row's data changes). */
  cacheQuickFilter?: boolean;
  /** Match quick-filter text against hidden columns too. */
  includeHiddenColumnsInQuickFilter?: boolean;
  /** Split the (upper-cased) quick-filter text into the parts to match. Default: split on spaces. */
  quickFilterParser?: (quickFilter: string) => string[];
  /** Decide whether a row matches: parts from the parser, and the row's upper-cased column text joined by "\n". */
  quickFilterMatcher?: (quickFilterParts: string[], rowQuickFilterAggregateText: string) => boolean;
  /** In pivot mode, apply the quick filter to the source rows instead of the pivot result columns. */
  applyQuickFilterBeforePivotOrAgg?: boolean;
  /** Rows for which this returns true pass every filter. */
  alwaysPassFilter?: (rowNode: RowNode<T>) => boolean;
  /** With tree data, rows that match no longer keep their children visible. */
  excludeChildrenWhenTreeDataFiltering?: boolean;
  isExternalFilterPresent?: () => boolean;
  doesExternalFilterPass?: (node: RowNode<T>) => boolean;

  pagination?: boolean;
  paginationPageSize?: number;
  paginationPageSizeSelector?: number[] | boolean;

  treeData?: boolean;
  getDataPath?: (data: T) => string[];
  /**
   * With getDataPath, how managed row dragging writes a moved row's new path into its data (the row and everything
   * under it). Optional: when getDataPath reads an array or a delimited string from a field (e.g. `d => d.path` or
   * `d => d.path.split('/')`), the grid writes it back itself.
   */
  setDataPath?: (data: T, path: string[]) => void;
  groupDefaultExpanded?: number;
  autoGroupColumnDef?: ColDef<T>;
  /**
   * How group rows are shown: 'singleColumn' (one "Group" column, the default), 'multipleColumns' (one
   * column per grouped field) or 'groupRows' (each group is a full-width row).
   */
  groupDisplayType?: 'singleColumn' | 'multipleColumns' | 'groupRows' | 'custom';
  /** Subtotal row under each open group ('bottom'), or totals on the group row itself ('top', the default). */
  groupTotalRow?: 'top' | 'bottom' | ((params: { node: RowNode<T> }) => 'top' | 'bottom' | undefined);
  /** @deprecated use groupTotalRow: 'bottom'. */
  groupIncludeFooter?: boolean;
  /** With groupDisplayType 'multipleColumns': hide an open group's own row and show its name on its first child. */
  groupHideOpenParents?: boolean;
  /** Sorting other columns doesn't reorder the groups (only a sort on the group column does). */
  groupMaintainOrder?: boolean;
  /** The first N grouped columns (-1: all) can't be un-grouped or moved from the UI. */
  groupLockGroupColumns?: number;
  /** Filters also test group rows on their aggregated values; a group that passes keeps all its rows. */
  groupAggFiltering?: boolean | ((params: { node: RowNode<T>; api: GridApi<T>; context: unknown }) => boolean);
  /** Show the grand total row even when no rows are shown. */
  alwaysShowGrandTotalRow?: boolean;
  /** Total rows don't stick to the bottom while their rows are in view ('grand' or 'group' for one kind). */
  suppressStickyTotalRow?: boolean | 'grand' | 'group';
  /** With a total row under the group, keep the totals on the open group row too. */
  groupSuppressBlankHeader?: boolean;
  /** Data rows show the group they are in, in the group column. */
  showOpenedGroup?: boolean;
  /** A group with one child shows the child in its place ('leafGroupsOnly': only the lowest groups). */
  groupHideParentOfSingleChild?: boolean | 'leafGroupsOnly';
  /** @deprecated use groupHideParentOfSingleChild: true */
  groupRemoveSingleChildren?: boolean;
  /** @deprecated use groupHideParentOfSingleChild: 'leafGroupsOnly' */
  groupRemoveLowestSingleChildren?: boolean;
  /** multipleColumns / groupHideOpenParents: a level's group column shows once a group above it is opened. */
  groupHideColumnsUntilExpanded?: boolean;
  /** Rows with no value for a grouped column sit beside the groups instead of in a "(Blanks)" group. */
  groupAllowUnbalanced?: boolean;
  /** groupDisplayType 'groupRows': your group row renderer, or 'agGroupRowRenderer' with groupRowRendererParams. */
  groupRowRenderer?: GridComponent<Record<string, unknown>> | string;
  /** Params for the group row renderer (built-in: suppressCount, innerRenderer, innerRendererParams). */
  groupRowRendererParams?: Record<string, unknown>;
  /** Tree data from nested rows: the field holding each row's children (dot notation allowed). */
  treeDataChildrenField?: string;
  /** Tree data from parent ids: the field holding each row's parent row id (needs getRowId). */
  treeDataParentIdField?: string;
  /** 'custom': no tree column is added; your columns show the tree (showRowGroup / cellRenderer 'agGroupCellRenderer'). */
  treeDataDisplayType?: 'auto' | 'custom';
  /** Open group rows don't stick to the top while their rows scroll. */
  suppressGroupRowsSticky?: boolean;
  /** The most of the viewport (0–1) each sticky section may use (default 0.5). */
  stickyRowsMaxViewportRatio?: number;
  /** The order groups are made in (kept while no sort applies). */
  initialGroupOrderComparator?: (params: { nodeA: RowNode<T>; nodeB: RowNode<T>; api: GridApi<T>; context: unknown }) => number;
  /** Rows start pinned to the 'top' or 'bottom' when this says so. */
  isRowPinned?: (node: RowNode<T>) => 'top' | 'bottom' | null | undefined;
  /** @deprecated use rowSelection.groupSelects */
  groupSelectsChildren?: boolean;
  /** @deprecated use rowSelection.groupSelects: 'filteredDescendants' */
  groupSelectsFiltered?: boolean;
  /** With row grouping: dragging rows (rowDrag) onto another group moves them there by changing the grouped values. */
  rowDragRegroup?: boolean;
  rowGroupPanelShow?: 'always' | 'onlyWhenGrouping' | 'never';
  suppressAggFuncInHeader?: boolean;
  /** @deprecated use grandTotalRow: 'bottom'. Kept working for compatibility. */
  groupIncludeTotalFooter?: boolean;
  /** Show a grand total row (aggregates of colDef.aggFunc over all filtered rows), pinned to the top or bottom. */
  /** A grand total row: 'top' / 'bottom' scroll with the rows, 'pinnedTop' / 'pinnedBottom' stay in view. */
  grandTotalRow?: 'top' | 'bottom' | 'pinnedTop' | 'pinnedBottom';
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
  /** The default detail renderer: a grid inside each detail row (AG Grid detailCellRendererParams). */
  detailCellRendererParams?: DetailCellRendererParams<T> | ((params: { node: RowNode<T>; data: T; api: GridApi<T> }) => DetailCellRendererParams<T>);
  /** The detail row is as tall as its content (the detail grid uses domLayout 'autoHeight'). */
  detailRowAutoHeight?: boolean;
  /** Keep detail rows (and their grids) when closed or scrolled away, to show them again unchanged. */
  keepDetailRows?: boolean;
  /** How many closed detail rows to keep (default 10). */
  keepDetailRowsCount?: number;
  /** Levels of master rows open at the start (-1 = all); falls back to groupDefaultExpanded. */
  masterDefaultExpanded?: number;
  /** Return true to open a master row when it is made. */
  isMasterOpenByDefault?: (params: { rowNode: RowNode<T> }) => boolean;
  /** Full-width and detail rows scroll sideways with the columns instead of filling the view. */
  embedFullWidthRows?: boolean;

  rowDragManaged?: boolean;
  /** Tree data, managed dragging: ms the pointer rests on a row before the rows drop inside it (default 500). */
  rowDragInsertDelay?: number;
  /** Turn row dragging off (handles are not shown). */
  suppressRowDrag?: boolean;
  /** Drag a row from anywhere on it, not only the handle (not with cell selection). */
  rowDragEntireRow?: boolean;
  /** Dragging a selected row drags all the selected rows. */
  rowDragMultiRow?: boolean;
  /** Your drag image component: given { dragSource, api, context }; setIcon(name, shake) and setLabel(text) are called as it moves. */
  dragAndDropImageComponent?: GridComponent<Record<string, unknown>>;
  dragAndDropImageComponentParams?: Record<string, unknown>;
  /**
   * Decide where dragged rows may drop: return false to refuse, or { allowed, rows, position ('above' | 'below' | 'inside' | 'none'),
   * target, newParent, highlight }.
   */
  isRowValidDropPosition?: (params: IsRowValidDropPositionParams<T>) => boolean | IsRowValidDropPositionResult<T> | null;
  /** The text shown while dragging rows (colDef.rowDragText for one column). */
  rowDragText?: (params: { rowNode: RowNode<T>; rowNodes?: RowNode<T>[]; columns?: Column<T>[]; defaultTextValue: string }, dragItemCount: number) => string;
  /** Your own groupHierarchy parts by name: a column definition whose valueGetter works out the part (e.g. a fiscal week). */
  groupHierarchyConfig?: Record<string, ColDef<T>>;
  /** Your cell data types, or changes to the pre-defined ones ('text', 'number', 'bigint', 'boolean', 'date', 'dateString', 'dateTime', 'dateTimeString', 'object'). */
  dataTypeDefinitions?: import('./data-types.js').DataTypeDefinitions;
  /* ---- scrolling, overlays, pagination, inputs (AG Grid) ---- */
  alwaysShowHorizontalScroll?: boolean;
  alwaysShowVerticalScroll?: boolean;
  /** Draw rows once vertical scrolling pauses (100ms). */
  debounceVerticalScrollbar?: boolean;
  /** Never show the horizontal scrollbar (e.g. a grid that follows an aligned grid). */
  suppressHorizontalScroll?: boolean;
  /** Don't scroll back to the top when new rowData arrives or the page changes. */
  suppressScrollOnNewData?: boolean;
  /** No wheel scrolling while a popup (menu, filter) is open. */
  suppressScrollWhenPopupsAreOpen?: boolean;
  /** Middle clicks don't start the browser's auto-scroll. */
  suppressMiddleClickScrolls?: boolean;
  /** Let wheel scrolling carry on to the page when the grid can't scroll further. */
  suppressPreventDefaultOnMouseWheel?: boolean;
  /** The scrollbar width in px, for non-standard scrollbars (exposed as --agr-scrollbar-width). */
  scrollbarWidth?: number;
  /** While loading (loading: true), show skeleton rows instead of the loading overlay (rowCount default 10). */
  loadingRows?: boolean | { rowCount?: number };
  /** HTML for the loading overlay (sanitised). Prefer overlayComponent. */
  overlayLoadingTemplate?: string;
  /** HTML for the no-rows overlay (sanitised). Prefer overlayComponent. */
  overlayNoRowsTemplate?: string;
  /** Don't show the no-rows overlay. */
  suppressNoRowsOverlay?: boolean;
  /** @deprecated AG Grid v32: use suppressOverlays: ['loading']. */
  suppressLoadingOverlay?: boolean;
  /** Overlays the grid doesn't show. */
  suppressOverlays?: Array<'loading' | 'noRows' | 'noMatchingRows' | 'exporting' | 'fileInput'>;
  /** Your component for every grid overlay (params.overlayType says which). */
  overlayComponent?: GridComponent<Record<string, unknown>> | string;
  /** Params for overlayComponent; per overlay: { loading: { overlayText } , noRows: {…}, … }. */
  overlayComponentParams?: Record<string, unknown>;
  /** Pick the overlay component per overlay type. */
  overlayComponentSelector?: (params: { overlayType: string; api: GridApi<T>; context: unknown }) => { component?: unknown; params?: Record<string, unknown> } | undefined;
  /** Show an overlay now: 'agLoadingOverlay' | 'agNoRowsOverlay' | 'agNoMatchingRowsOverlay' | 'agExportingOverlay', a component, or a components key; undefined clears. */
  activeOverlay?: unknown;
  activeOverlayParams?: Record<string, unknown>;
  /** Files dropped on (or browsed from) the empty grid: parse params.files and call success(rows) or fail(message). */
  processFileInput?: (params: { files: File[]; success: (rowData: T[]) => void; fail: (errorMessage?: string) => void; api: GridApi<T>; context: unknown }) => void;
  /** Page size fits the grid's height. */
  paginationAutoPageSize?: boolean;
  /** Pages split group children and detail rows (by default a page counts top-level rows). */
  paginateChildRows?: boolean;
  /** Hide the pagination panel (use your own controls). */
  suppressPaginationPanel?: boolean;
  /** Which parts of the pagination panel, in order: 'pageSize' | 'rowSummary' | 'pageSummary' | 'pageNumbers' or { type, … }; [] hides it. */
  paginationPanels?: Array<'pageSize' | 'rowSummary' | 'pageSummary' | 'pageNumbers' | { type: 'pageSummary'; suppressPageInput?: boolean } | { type: 'pageSize'; paginationPageSize?: number; paginationPageSizeSelector?: number[] | boolean } | { type: 'rowSummary' } | { type: 'pageNumbers' }>;
  /** Format the numbers in the pagination panel. */
  paginationNumberFormatter?: (params: { value: number; api: GridApi<T>; context: unknown }) => string;
  /** Hide the clear (×) button of search inputs. */
  suppressInputClearButton?: boolean;
  /** Allow the browser's autocomplete in grid inputs (off by default). */
  enableInputAutoComplete?: boolean;
  /* ---- columns (AG Grid) ---- */
  /** After new columnDefs, columns that were there keep their order (new ones go last). */
  maintainColumnOrder?: boolean;
  /** Count group header rows from the shown columns only (no rows of empty padding when deep columns are hidden). */
  hidePaddedHeaderRows?: boolean;
  /** Columns can't be moved by dragging (the API can still move them). */
  suppressMovableColumns?: boolean;
  /** No agr-column-moving class (and so no animation) while a column is dragged. */
  suppressColumnMoveAnimation?: boolean;
  /** Move the column only on drop (by default it moves while you drag). */
  suppressMoveWhenColumnDragging?: boolean;
  /** Dragging a column out of the grid doesn't hide it. */
  suppressDragLeaveHidesColumns?: boolean;
  /** Grouping / un-grouping from the UI doesn't hide / show the column ('suppressHideOnGroup', 'suppressShowOnUngroup' for one side). */
  suppressGroupChangesColumnVisibility?: boolean | 'suppressHideOnGroup' | 'suppressShowOnUngroup';
  /** @deprecated AG Grid v33: use suppressGroupChangesColumnVisibility: 'suppressShowOnUngroup'. */
  suppressMakeColumnVisibleAfterUnGroup?: boolean;
  /** @deprecated AG Grid v33: use suppressGroupChangesColumnVisibility: 'suppressHideOnGroup'. */
  suppressRowGroupHidesColumns?: boolean;
  /** 'shift': resizing takes the width from the next column (as holding Shift does). */
  colResizeDefault?: 'shift';
  /** Double-clicking a header edge doesn't auto-size the column. */
  suppressAutoSize?: boolean;
  /** Animate column width changes (auto-size, flex, show / hide, column state). */
  animateColumnResizing?: boolean;
  /** Pinned columns too wide for the viewport are un-pinned: change the list (params.columns) or return []. */
  processUnpinnedColumns?: (params: { columns: Column<T>[]; viewportWidth: number; api: GridApi<T>; context: unknown }) => Column<T>[];
  /** Grids whose columns and horizontal scroll follow this grid's (pass the grids / apis, or a function returning them). */
  alignedGrids?: Array<GridApi<any> | { api: GridApi<any> }> | (() => Array<GridApi<any> | { api: GridApi<any> }>);
  /* ---- rows, sorting & rendering (AG Grid) ---- */
  /** Style for every row (CSS properties, camelCase or kebab-case). */
  rowStyle?: Record<string, string | number>;
  /** Style per row. */
  getRowStyle?: (params: { node: RowNode<T>; data: T | undefined; rowIndex: number; api: GridApi<T>; context: unknown }) => Record<string, string | number> | undefined;
  /** CSS class(es) for every row. */
  rowClass?: string | string[];
  /** Don't highlight the row under the mouse. */
  suppressRowHoverHighlight?: boolean;
  /** Highlight the column under the mouse (agr-column-hover on its cells and header). */
  columnHoverHighlight?: boolean;
  /** Position rows with CSS top instead of transform. */
  suppressRowTransform?: boolean;
  /** content-visibility: auto on the grid once data has been drawn (after contentVisibilityAutoDelay ms, default 1000). */
  enableContentVisibilityAuto?: boolean;
  contentVisibilityAutoDelay?: number;
  /** Keep row elements in the DOM in display order (for screen readers). */
  ensureDomOrder?: boolean;
  /** Allow more than 500 rows to be drawn at once. */
  suppressMaxRenderedRowRestriction?: boolean;
  /** React only (AG Grid): accepted; the vanilla grid has one rendering path. */
  renderingMode?: 'default' | 'legacy';
  /** Called after a row element is created. */
  processRowPostCreate?: (params: { eRow: HTMLElement; node: RowNode<T>; rowIndex: number; api: GridApi<T>; context: unknown }) => void;
  /** The document the grid listens on while dragging (e.g. a popped-out window). */
  getDocument?: () => Document;
  /** Ignore touch input for dragging and resizing (mouse and pen still work). */
  suppressTouch?: boolean;
  /** Draw rows straight away while scrolling, without waiting for an animation frame. */
  suppressAnimationFrame?: boolean;
  /** Redraw every cell of updated rows (not only the cells whose value changed). */
  suppressChangeDetection?: boolean;
  /** Cache valueGetter results until the data changes (api.expireValueCache clears it). */
  valueCache?: boolean;
  /** With valueCache: keep cached values after data changes (until expireValueCache). */
  valueCacheNeverExpires?: boolean;
  /** Values starting with "=" are worked out as expressions (Aurum's formula language). */
  enableCellExpressions?: boolean;
  /** Flash cells whose (aggregated) value changes because of filtering. */
  allowShowChangeAfterFilter?: boolean;
  /** Sort only the rows a transaction touched (the result is the same as a full sort). */
  deltaSort?: boolean;
  /** With getRowId: new rowData replaces every row (selection and other row state reset). */
  resetRowDataOnUpdate?: boolean;
  /** Puts a row-business-key attribute on each row element. */
  getBusinessKeyForNode?: (node: RowNode<T>) => string;
  /** Change the order after the grid sorted (sort params.nodes in place). */
  postSortRows?: (params: { nodes: RowNode<T>[]; api: GridApi<T>; context: unknown }) => void;
  /** With getRowId and no sort: rows keep their current order when rowData is set again (new rows go last). */
  suppressMaintainUnsortedOrder?: boolean;
  /** Shift+click doesn't add to the sort. */
  suppressMultiSort?: boolean;
  /** Every header click adds to the sort. */
  alwaysMultiSort?: boolean;
  /** 'ctrl': Ctrl (⌘) + click multi-sorts instead of Shift + click. */
  multiSortKey?: 'ctrl';
  /** Transactions with only updates don't re-sort, re-filter or re-group. */
  suppressModelUpdateAfterUpdateTransaction?: boolean;
  /** Dots in field names are part of the name, not a path. */
  suppressFieldDotNotation?: boolean;
  /** nonce for style / link elements the grid adds (Content Security Policy). */
  styleNonce?: string;
  /** Put the grid's theme CSS in this @layer. */
  themeCssLayer?: string;
  /** Where the grid's theme style element goes (default: the grid element). */
  themeStyleContainer?: HTMLElement | (() => HTMLElement | void);
  /** Load the theme's font from Google Fonts. */
  loadThemeGoogleFonts?: boolean;
  /* ---- keyboard & focus (AG Grid) ---- */
  /** Cells never take the focus (clicks and keys don't move it into the body). */
  suppressCellFocus?: boolean;
  /** Column headers never take the focus. */
  suppressHeaderFocus?: boolean;
  /** After a refresh the grid doesn't put the focus back on the focused cell. */
  suppressFocusAfterRefresh?: boolean;
  /**
   * Tab in the grid: 'cells' (default, AG Grid) moves cell by cell and leaves after the last cell;
   * 'leave' makes one Tab leave the grid (arrow keys move between cells).
   */
  tabNavigation?: 'cells' | 'leave';
  /** tabindex of the grid (default 0). */
  tabIndex?: number;
  /** Arrow / Page / Home / End in the body: return the cell to go to, nextCellPosition for the default, or null to stay. */
  navigateToNextCell?: (params: NavigateToNextCellParams<T>) => CellPositionLike<T> | null | undefined;
  /** Tab in the body: a cell to go to, true to stay, false to let the browser move the focus out. */
  tabToNextCell?: (params: TabToNextCellParams<T>) => CellPositionLike<T> | boolean | null | undefined;
  /** Arrow keys in the header: the header to go to, or null to stay. */
  navigateToNextHeader?: (params: NavigateToNextHeaderParams<T>) => HeaderPosition<T> | null | undefined;
  /** Tab in the header: a header to go to, true to stay, false to let the browser move the focus. */
  tabToNextHeader?: (params: TabToNextHeaderParams<T>) => HeaderPosition<T> | boolean | null | undefined;
  /**
   * Tab between the grid's containers (header ↔ body, or out of the grid; nextContainer null): return a
   * container name, a cell or header position, true to stay, false to let the browser move the focus,
   * or undefined for the default (defaultTarget).
   */
  tabToNextGridContainer?: (params: { backwards: boolean; previousContainer: 'header' | 'body'; nextContainer: 'header' | 'body' | null; defaultTarget: unknown; event?: KeyboardEvent; api: GridApi<T>; context: unknown }) => 'header' | 'body' | CellPositionLike<T> | HeaderPosition<T> | boolean | null | void;
  /** Tabbing into the grid from outside: return true when you put the focus on your own element. */
  focusGridInnerElement?: (params: { backwards: boolean; api: GridApi<T>; context: unknown }) => boolean | void;
  suppressMoveWhenRowDragging?: boolean;

  undoRedoCellEditing?: boolean;
  undoRedoCellEditingLimit?: number;
  /** Edits are held as pending (highlighted) until api.commitPendingEdits(). */
  batchEditing?: boolean;
  /** 'fullRow' opens every editable cell of the row together; Enter saves the row, Escape cancels. */
  /** 'fullRow' edits a whole row; 'singleCell' (AG Grid) / 'cell' edit one cell at a time. */
  editType?: 'cell' | 'singleCell' | 'fullRow';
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

  getContextMenuItems?: (params: GetContextMenuItemsParams<T>) => Array<string | MenuItemDef>;
  /** The column menu items for a column: names of built-in items and your own (AG Grid getMainMenuItems). */
  getMainMenuItems?: (params: { column: Column<T>; defaultItems: string[]; api: GridApi<T>; context?: unknown }) => Array<string | MenuItemDef>;
  /** Same as getMainMenuItems (AG Grid's new column menu name). */
  getColumnMenuItems?: (params: { column: Column<T>; defaultItems: string[]; api: GridApi<T>; context?: unknown }) => Array<string | MenuItemDef>;
  /** Menu of a chip in the row group / pivot panels. */
  getColumnDropZoneMenuItems?: (params: { column: Column<T>; defaultItems: string[]; api: GridApi<T>; context?: unknown }) => Array<string | MenuItemDef>;
  /** 'new' (default) column menu, or 'legacy' with tabs (colDef.menuTabs). */
  columnMenu?: 'new' | 'legacy';
  /** Always show the header menu buttons (not only on hover). */
  suppressMenuHide?: boolean;
  /** Where popups (menus, filters) are put in the page (default the grid). */
  popupParent?: HTMLElement | null;
  /** Change a popup after it is placed (position, classes). */
  postProcessPopup?: (params: { type: 'columnMenu' | 'contextMenu' | 'filter' | 'columnChooser' | string; ePopup: HTMLElement; column?: Column<T> | null; rowNode?: RowNode<T> | null; eventSource?: HTMLElement | null; mouseEvent?: MouseEvent | null; api: GridApi<T> }) => void;
  /** With suppressContextMenu, also stop the browser's own menu. */
  preventDefaultOnContextMenu?: boolean;
  /** Show the grid's context menu even when Ctrl is held. */
  allowContextMenuWithControlKey?: boolean;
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
  /** Loading rows (infinite / server-side) show this instead of the "Loading…" bar (colDef.loadingCellRenderer draws per cell). */
  loadingCellRenderer?: GridComponent<Record<string, unknown>>;
  loadingCellRendererParams?: Record<string, unknown>;
  /** Pick the loading row component per row. */
  loadingCellRendererSelector?: (params: { node: RowNode<T>; api: GridApi<T> }) => { component: GridComponent<Record<string, unknown>>; params?: Record<string, unknown> } | undefined;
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
  /** 'autoHeight': as tall as its rows; 'print': every row and column drawn, no scrolling (for printing). */
  domLayout?: 'normal' | 'autoHeight' | 'print';
  /** @deprecated Ignored: every feature is free (MIT). Kept so 0.8 apps still compile. */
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
export type RowDropPosition = 'above' | 'below' | 'inside' | 'none';

export interface IsRowValidDropPositionParams<T = any> {
  draggingEvent: { event: MouseEvent; x: number; y: number; vDirection: 'up' | 'down' | null; hDirection: 'left' | 'right' | null } | null;
  rowDragManaged: boolean;
  suppressMoveWhenRowDragging: boolean;
  sameGrid: boolean;
  withinGrid: boolean;
  rootNode: RowNode<T>;
  /** Pixels from the top of the first row. */
  y: number;
  moved: boolean;
  overNode: RowNode<T> | undefined;
  overIndex: number;
  pointerPos: RowDropPosition;
  position: RowDropPosition;
  source: RowNode<T>;
  target: RowNode<T> | null;
  newParent: RowNode<T> | null;
  rows: RowNode<T>[];
  allowed: boolean;
  api: import('./api.js').GridApi<T>;
  context: unknown;
}

export interface IsRowValidDropPositionResult<T = any> {
  rows?: RowNode<T>[] | null;
  position?: RowDropPosition;
  newParent?: RowNode<T> | null;
  target?: RowNode<T> | null;
  allowed?: boolean;
  highlight?: boolean;
  changed?: boolean;
}

/** api.get/setRowDropPositionIndicator. */
export interface RowDropPositionIndicator<T = any> {
  row: RowNode<T> | null;
  dropIndicatorPosition: RowDropPosition;
}

/** A chart made through the API (AG Grid ChartRef; needs @aurum-grid/charts IntegratedChartsModule). */
export interface ChartRef {
  chartId: string;
  chartElement: HTMLElement;
  destroyChart(): void;
  focusChart(): void;
}

/** Filter buttons and actions (filterParams.buttons, api.doFilterAction). */
export type FilterAction = 'apply' | 'clear' | 'reset' | 'cancel';

/** A filter's logic, separate from its UI (AG Grid FilterHandler). */
export interface FilterHandler<T = any, M = any> {
  init?(params: FilterHandlerParams<T, M>): void;
  refresh?(params: FilterHandlerParams<T, M>): void | boolean;
  doesFilterPass(params: { node: RowNode<T>; data: T | undefined; model: M; handlerParams: FilterHandlerParams<T, M> }): boolean;
  getModelAsString?(model: M | null, source?: 'floating' | 'filterToolPanel'): string;
  processModelToApply?(model: M | null): M | null;
  destroy?(): void;
}

export interface FilterHandlerParams<T = any, M = any> {
  column: Column<T>;
  colDef: ColDef<T>;
  api: import('./api.js').GridApi<T>;
  context: unknown;
  filterParams: FilterParams<T> | undefined;
  model: M | null;
  source: 'init' | 'ui' | 'api' | 'colDef' | 'floating' | 'handler';
  getValue: (node: RowNode<T>, colKey?: string | Column<T>) => unknown;
  onModelChange: (model: M | null) => void;
  onModelAsStringChange: () => void;
}

/** colDef.filter as AG Grid filter handlers: a UI component plus doesFilterPass or a handler. */
export interface ColumnFilterDef<T = any, M = any> {
  /** The filter UI: a provided filter name, or a component given { model, onModelChange, onAction, getHandler, … }. */
  component?: unknown;
  doesFilterPass?: (params: { node: RowNode<T>; data: T | undefined; model: M; handlerParams: FilterHandlerParams<T, M> }) => boolean;
  /** A name in gridOptions.filterHandlers, or a function that creates the handler. */
  handler?: string | ((params: { colDef: ColDef<T>; column: Column<T>; api: import('./api.js').GridApi<T>; context: unknown }) => FilterHandler<T, M>);
}

export interface FilterParams<T = any> {
  /** Buttons under the filter, in order. With 'apply', changes wait for Apply. */
  buttons?: FilterAction[];
  /** Apply, Reset (with Apply) and Cancel close the popup. */
  closeOnApply?: boolean;
  /** Show the filter without letting users change it. */
  readOnly?: boolean;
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
/** Show Values As modes: AG Grid's built-ins, 'value' (off), the older 'percentOfParentTotal', or your own mode names. */
export type ShowValuesAs = 'value' | 'percentOfGrandTotal' | 'percentOfColumnTotal' | 'percentOfRowTotal' | 'percentOfParentRowTotal' | 'percentOfParentColumnTotal' | 'percentOfParentTotal' | (string & {});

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

export type SortComparatorFn<T = any> = (a: unknown, b: unknown, nodeA: RowNode<T>, nodeB: RowNode<T>, isDescending: boolean) => number;

/** Sort direction with a type: 'absolute' sorts by magnitude (-50 next to 50). */
export interface SortDef {
  direction: SortDirection;
  type?: 'default' | 'absolute';
}

/** A tooltip: fixed text, true (use the value or header name), or a function returning the text. */
export type TooltipDefinition<T = any> = boolean | string | ((params: { value: unknown; data: T | undefined; node: RowNode<T> | null; colDef: ColDef<T> | null; column: Column<T> | null; location: string; api: GridApi<T> }) => string | null | undefined);

export interface HeaderGroupComponentParams<T = any> {
  displayName: string;
  columnGroup: import('./column-group.js').ColumnGroup<T>;
  /** Open or close the group (columnGroupShow). */
  setExpanded(expanded: boolean): void;
  setTooltip(value: string): void;
  api: GridApi<T>;
  [key: string]: unknown;
}

/** The detail grid of a master row (AG Grid DetailGridInfo). */
export interface DetailGridInfo {
  id: string;
  api?: GridApi<any>;
}

/** AG Grid detail renderer params: the detail grid's options and where its rows come from. */
export interface DetailCellRendererParams<T = any, TDetail = any> {
  detailGridOptions: GridOptions<TDetail>;
  getDetailRowData: (params: { node: RowNode<T>; data: T; successCallback: (rowData: TDetail[]) => void }) => void;
  /** On refreshCells: 'rows' reloads the detail rows (default), 'everything' rebuilds, 'nothing' leaves it. */
  refreshStrategy?: 'rows' | 'everything' | 'nothing';
  /** Markup around the detail grid; put the grid in an element with ref="eDetailGrid". */
  template?: string | ((params: { node: RowNode<T>; data: T }) => string);
}

/** Cell selection settings (AG Grid CellSelectionOptions). */
export interface CellSelectionOptions<T = any> {
  /** Only one range at a time (no Ctrl+drag for more). */
  suppressMultiRanges?: boolean;
  /** Highlight the headers of the selected columns. */
  enableHeaderHighlight?: boolean;
  /** Clicking a header selects the whole column as a range. */
  enableColumnSelection?: boolean;
  /** The corner handle: 'range' resizes the range, 'fill' fills like Excel. */
  handle?: {
    mode: 'fill' | 'range';
    direction?: 'x' | 'y' | 'xy';
    /** Your own fill values; return false to use the grid's series / copy. */
    setFillValue?: (params: { event: MouseEvent | KeyboardEvent | null; values: unknown[]; initialValues: unknown[]; initialNonAggregatedValues: unknown[]; initialFormattedValues: string[]; currentIndex: number; currentCellValue: unknown; direction: 'up' | 'down' | 'left' | 'right'; column: Column<T>; rowNode: RowNode<T>; api: GridApi<T> }) => unknown;
    /** Dragging the fill handle back inside the range doesn't clear the cells left out. */
    suppressClearOnFillReduction?: boolean;
  };
}

/** What an aggregation function receives (AG Grid IAggFuncParams); it is also the values array. */
export interface AggFuncParams<T = any> {
  values: unknown[];
  column?: Column<T>;
  colDef?: ColDef<T>;
  rowNode?: RowNode<T>;
  data?: T;
  api?: GridApi<T>;
  context?: unknown;
}

/** AG Grid RowSelectionOptions. */
export interface RowSelectionOptions<T = any> {
  mode: 'singleRow' | 'multiRow';
  /** Click a row to select: true, 'enableSelection', 'enableDeselection' (Ctrl+click), or false (default). */
  enableClickSelection?: boolean | 'enableDeselection' | 'enableSelection';
  /** Row checkboxes (default true): in a selection column, or the auto group column. */
  checkboxes?: boolean | ((params: { node: RowNode<T>; data: T | undefined; column: Column<T>; colDef: ColDef<T>; api: GridApi<T> }) => boolean);
  checkboxLocation?: 'selectionColumn' | 'autoGroupColumn';
  /** Hide (instead of disable) checkboxes of rows that can't be selected. */
  hideDisabledCheckboxes?: boolean;
  isRowSelectable?: (node: RowNode<T>) => boolean;
  /** Copy copies the selected rows (not just the focused cell). */
  copySelectedRows?: boolean;
  /** Click toggles rows without Ctrl / Cmd. */
  enableSelectionWithoutKeys?: boolean;
  /** Master rows: 'self', or 'detail' (selects the rows of its detail grid too). */
  masterSelects?: 'self' | 'detail';
  /** multiRow: group rows select 'self', 'descendants' or 'filteredDescendants'. */
  groupSelects?: 'self' | 'descendants' | 'filteredDescendants';
  /** multiRow: what the header checkbox selects. */
  selectAll?: 'all' | 'filtered' | 'currentPage';
  /** multiRow: a select-all checkbox in the header (default true). */
  headerCheckbox?: boolean;
  /** multiRow: Ctrl+A selects rows even with cell selection on. */
  ctrlASelectsRows?: boolean;
}

interface AutoSizeLimits {
  defaultMinWidth?: number;
  defaultMaxWidth?: number;
  columnLimits?: Array<{ colId: string; minWidth?: number; maxWidth?: number }>;
  /** Keep sizing when data, columns or the grid size change (fitGridWidth always does). */
  continuous?: boolean;
  shouldAutoSizeColumns?: (params: { reason: 'dataChanged' | 'columnsChanged' | 'viewportChanged' | 'gridSizeChanged'; columns: Column[]; api: unknown; context?: unknown }) => boolean;
}
/** AG Grid AutoSizeStrategy. */
export type AutoSizeStrategy<T = any> =
  | ({ type: 'fitGridWidth' } & AutoSizeLimits)
  | ({ type: 'fitProvidedWidth'; width: number } & Pick<AutoSizeLimits, 'continuous' | 'shouldAutoSizeColumns'>)
  | ({ type: 'fitCellContents'; colIds?: string[]; skipHeader?: boolean; applyToUiActions?: boolean } & AutoSizeLimits & { _t?: T });

export type GroupRowValueSetterDistribution = 'uniform' | 'percentage' | 'increment' | 'overwrite';
export interface GroupRowValueSetterParams<T = any> {
  api: GridApi<T>;
  context: unknown;
  column: Column<T>;
  colDef: ColDef<T>;
  oldValue: unknown;
  newValue: unknown;
  /** The group row being edited. */
  node: RowNode<T>;
  data: T | undefined;
  eventSource: string | undefined;
  valueChanged: boolean;
  /** The rows aggregated into the group's value (child groups, or data rows for a leaf group). */
  aggregatedChildren: RowNode<T>[];
  /** Every data row under the group (Aurum). */
  leaves: RowNode<T>[];
  aggFunc: AggFunc | null;
}
export interface GroupRowValueSetterDistributionOptions<T = any> {
  distribution?: GroupRowValueSetterDistribution | boolean | null;
  /** Round child values (the remainder is spread so totals match); false: no rounding. */
  precision?: number | false;
  getValue?: (params: GroupRowValueSetterParams<T> & { groupParams: GroupRowValueSetterParams<T> }) => unknown;
  setValue?: (params: GroupRowValueSetterParams<T> & { groupParams: GroupRowValueSetterParams<T>; value: unknown }) => boolean;
}
export type GroupRowValueSetterEntry<T = any> = GroupRowValueSetterDistribution | GroupRowValueSetterDistributionOptions<T> | ((params: GroupRowValueSetterParams<T>) => void | boolean | undefined) | boolean | null | undefined;
export interface GroupRowValueSetterOptions<T = any> extends Omit<GroupRowValueSetterDistributionOptions<T>, 'distribution'> {
  /** One strategy for every aggFunc, true (defaults), false/null (off), or a record by aggFunc name. */
  distribution?: GroupRowValueSetterDistribution | boolean | null | Record<string, GroupRowValueSetterEntry<T>>;
  /** For aggFuncs not in the distribution record. */
  default?: GroupRowValueSetterEntry<T>;
}

/** An AG Grid cell position (rowPinned is null for body rows); colId is accepted in place of column. */
export interface CellPositionLike<T = any> {
  rowIndex: number;
  column?: Column<T> | string;
  colId?: string;
  rowPinned?: 'top' | 'bottom' | null;
}
export interface HeaderPosition<T = any> {
  /** 0..group rows-1: column group rows; then the column row; then the floating filter row. */
  headerRowIndex: number;
  column: Column<T> | import('./column-group.js').ColumnGroup<T>;
}
export interface NavigateToNextCellParams<T = any> {
  key: string;
  event: KeyboardEvent;
  previousCellPosition: { rowIndex: number; column: Column<T>; rowPinned: null; colId: string } | null;
  nextCellPosition: { rowIndex: number; column: Column<T>; rowPinned: null; colId: string } | null;
  api: GridApi<T>;
  context: unknown;
}
export interface TabToNextCellParams<T = any> {
  backwards: boolean;
  editing: boolean;
  previousCellPosition: { rowIndex: number; column: Column<T>; rowPinned: null; colId: string } | null;
  nextCellPosition: { rowIndex: number; column: Column<T>; rowPinned: null; colId: string } | null;
  api: GridApi<T>;
  context: unknown;
}
export interface NavigateToNextHeaderParams<T = any> {
  key: string;
  event: KeyboardEvent;
  previousHeaderPosition: HeaderPosition<T> | null;
  nextHeaderPosition: HeaderPosition<T> | null;
  headerRowCount: number;
  api: GridApi<T>;
  context: unknown;
}
export interface TabToNextHeaderParams<T = any> {
  backwards: boolean;
  previousHeaderPosition: HeaderPosition<T> | null;
  nextHeaderPosition: HeaderPosition<T> | null;
  headerRowCount: number;
  api: GridApi<T>;
  context: unknown;
}

