import type { AggFunc, ColDef, PinnedSide, SortDirection } from './types.js';
import type { RowNode } from './row-node.js';
import type { ColumnGroup } from './column-group.js';

export interface HeaderGroupInfo<T = any> {
  groupId: string;
  headerName: string;
  headerClass?: string;
  /** The group object (columnGroupShow, open / closed state). */
  group?: ColumnGroup<T>;
}

/** What a column needs from its grid (the Grid implements this). */
export interface ColumnOwner<T = any> {
  isCellEditable(col: Column<T>, node: RowNode<T>): boolean;
  isColumnFilterActive(colId: string): boolean;
  isColumnFilterAllowed(col: Column<T>): boolean;
  isColumnMenuVisible(col: Column<T>): boolean;
  isColumnMoving(col: Column<T>): boolean;
  displayedColumnsFor(): Column<T>[];
  colSpanFor(col: Column<T>, node: RowNode<T>): number;
  rowSpanFor(col: Column<T>, node: RowNode<T>): number;
  displayNameFor(col: Column<T>, location?: string | null): string;
  autoHeaderHeightFor(col: Column<T>): number;
  primeColumnSnapshot?(col: Column<T>): void;
  isColumnHovered?(col: Column<T>): boolean;
  /** advanced: gridOptions.enableAdvancedFilter is on (column filters are off); setByDefault: filter: true means the set filter. */
  filterDefaults?(): { advanced: boolean; setByDefault: boolean };
}

/** Events a column fires (column.addEventListener), as in AG Grid. */
export type ColumnEventName = 'widthChanged' | 'leftChanged' | 'visibleChanged' | 'sortChanged' | 'filterActiveChanged' | 'filterChanged' | 'pinnedChanged' | 'firstRightPinnedChanged' | 'lastLeftPinnedChanged' | 'columnRowGroupChanged' | 'columnPivotChanged' | 'columnValueChanged' | 'menuVisibleChanged' | 'movingChanged' | 'displayedChanged' | 'colDefChanged';

let columnInstances = 0;

export class Column<T = any> {
  readonly colId: string;
  colDef: ColDef<T>;
  actualWidth: number;
  visible: boolean;
  pinned: PinnedSide;
  sort: SortDirection = null;
  sortIndex: number | null = null;
  rowGroupActive = false;
  rowGroupIndex: number | null = null;
  pivotActive = false;
  aggFunc: AggFunc | null;
  flex: number | null;
  /** x offset within its pinned section */
  left = 0;
  /** chain of column groups (outermost first) */
  groupPath: HeaderGroupInfo<T>[] = [];
  isAutoGroup = false;
  /** The grid this column belongs to (set by the grid). */
  owner: ColumnOwner<T> | null = null;
  /** The innermost column group this column is in (null at the top level). */
  parent: ColumnGroup<T> | null = null;
  /** The colDef as the user wrote it, before defaultColDef was merged in. */
  userColDef: ColDef<T> = {};
  /** Order among the pivot columns and the value columns, and the pivot key sort. */
  pivotIndex: number | null = null;
  valueIndex: number | null = null;
  pivotSort: SortDirection = null;
  /** Value columns (aggregation) — set by the column state and the tools panel. */
  valueActive = false;
  private readonly instanceId = ++columnInstances;
  /** @internal groupHierarchy: the date part this generated column groups by, and the column it comes from. */
  hierarchyPart: string | null = null;
  hierarchySource: Column<T> | null = null;
  private listeners = new Map<string, Set<(e: { type: string; column: Column<T>; source?: string }) => void>>();
  /** The row-number column (gridOptions.rowNumbers). */
  isRowNumber = false;
  /** The selection column (rowSelection checkboxes). */
  isSelectionColumn = false;
  /** groupDisplayType 'multipleColumns': the grouped column this auto column shows, and its level. */
  showRowGroup: string | null = null;
  groupLevel = 0;
  /** Show the value as a percentage (colDef.showValuesAs, or chosen in the column menu). */
  showValuesAs: import('./types.js').ShowValuesAs | { type: import('./types.js').ShowValuesAs; params?: unknown; precision?: number } | null = null;

  constructor(colId: string, colDef: ColDef<T>) {
    this.colId = colId;
    this.colDef = colDef;
    // initial* properties apply only when the column is first made (AG Grid)
    this.flex = colDef.flex ?? colDef.initialFlex ?? null;
    this.actualWidth = clampWidth(colDef.width ?? colDef.initialWidth ?? 160, colDef);
    this.visible = !(colDef.hide ?? colDef.initialHide);
    const pin = colDef.pinned !== undefined ? colDef.pinned : colDef.initialPinned;
    this.pinned = pin === true ? 'left' : pin || null;
    if (typeof colDef.showRowGroup === 'string') this.showRowGroup = colDef.showRowGroup;
    const sd = colDef.sort ?? colDef.initialSort;
    this.sort = sd == null ? null : typeof sd === 'object' ? sd.direction : sd;
    if (sd && typeof sd === 'object' && sd.type === 'absolute') this.sortType = 'absolute';
    this.sortIndex = colDef.sortIndex ?? colDef.initialSortIndex ?? null;
    const rg = colDef.rowGroup ?? colDef.initialRowGroup;
    const rgi = colDef.rowGroupIndex !== undefined ? colDef.rowGroupIndex : colDef.initialRowGroupIndex;
    this.rowGroupActive = !!rg || rgi != null;
    this.rowGroupIndex = rgi ?? null;
    const pv = colDef.pivot ?? colDef.initialPivot;
    const pvi = colDef.pivotIndex !== undefined ? colDef.pivotIndex : colDef.initialPivotIndex;
    this.pivotActive = !!pv || pvi != null;
    this.pivotIndex = pvi ?? null;
    this.pivotSort = colDef.pivotSort ?? colDef.initialPivotSort ?? null;
    const vi = colDef.valueIndex !== undefined ? colDef.valueIndex : colDef.initialValueIndex;
    this.valueIndex = vi ?? null;
    this.aggFunc = colDef.aggFunc ?? colDef.initialAggFunc ?? null;
    this.valueActive = !!this.aggFunc;
    const sva = colDef.showValuesAs ?? colDef.initialShowValuesAs;
    this.showValuesAs = sva && sva !== 'value' ? sva : null;
  }

  getColId(): string {
    return this.colId;
  }
  getId(): string {
    return this.colId;
  }
  getUniqueId(): string {
    return this.colId;
  }
  readonly isColumn = true;
  getUserProvidedColDef(): ColDef<T> {
    return this.userColDef;
  }
  getDefinition(): ColDef<T> {
    return this.colDef;
  }
  isPrimary(): boolean {
    return !this.isAutoGroup && !this.isRowNumber && !this.colDef.pivotValueColumn;
  }
  /** Shows group names: the auto group column, or your column with showRowGroup / cellRenderer 'agGroupCellRenderer' (groupDisplayType 'custom'). */
  get displaysGroups(): boolean {
    return this.isAutoGroup || this.colDef.showRowGroup === true || (this.colDef.cellRenderer as unknown) === 'agGroupCellRenderer';
  }

  /** groupDisplayType 'multipleColumns' / showRowGroup: does this column show the groups of colId? */
  isRowGroupDisplayed(colId: string): boolean {
    const s = this.colDef.showRowGroup ?? this.showRowGroup;
    return s === true ? this.isAutoGroup : s === colId || (this.isAutoGroup && !this.showRowGroup && !!colId);
  }
  isFilterAllowed(): boolean {
    return this.owner ? this.owner.isColumnFilterAllowed(this) : !!this.colDef.filter;
  }
  isTooltipEnabled(): boolean {
    const d = this.colDef;
    return !!(d.tooltipField || d.tooltipValueGetter || d.tooltipComponent || d.tooltip);
  }
  isSuppressNavigable(rowNode: RowNode<T>): boolean {
    const s = this.colDef.suppressNavigable;
    return typeof s === 'function' ? !!s({ node: rowNode, data: rowNode.data, column: this, colDef: this.colDef } as never) : !!s;
  }
  isCellEditable(rowNode: RowNode<T>): boolean {
    return this.owner ? this.owner.isCellEditable(this, rowNode) : !!this.colDef.editable;
  }
  isSuppressFillHandle(): boolean {
    return !!this.colDef.suppressFillHandle;
  }
  isAutoHeight(): boolean {
    return !!this.colDef.autoHeight;
  }
  isAutoHeaderHeight(): boolean {
    return !!this.colDef.autoHeaderHeight;
  }
  isRowDrag(rowNode: RowNode<T>): boolean {
    const r = this.colDef.rowDrag;
    return typeof r === 'function' ? !!r({ node: rowNode, data: rowNode.data, column: this, colDef: this.colDef } as never) : !!r;
  }
  isDndSource(rowNode: RowNode<T>): boolean {
    const r = this.colDef.dndSource;
    return typeof r === 'function' ? !!r({ node: rowNode, data: rowNode.data, column: this, colDef: this.colDef } as never) : !!r;
  }
  isCellCheckboxSelection(rowNode: RowNode<T>): boolean {
    const c = this.colDef.checkboxSelection;
    return typeof c === 'function' ? !!c({ node: rowNode, data: rowNode.data, column: this, colDef: this.colDef } as never) : !!c;
  }
  isSuppressPaste(rowNode: RowNode<T>): boolean {
    const s = this.colDef.suppressPaste;
    return typeof s === 'function' ? !!s({ node: rowNode, data: rowNode.data, column: this, colDef: this.colDef } as never) : !!s;
  }
  isMenuVisible(): boolean {
    return this.owner ? this.owner.isColumnMenuVisible(this) : false;
  }
  getSortDef(): { direction: SortDirection; type: 'default' | 'absolute' } | null {
    return this.sort ? { direction: this.sort, type: this.colDef.sortAbsolute || this.sortType === 'absolute' ? 'absolute' : 'default' } : null;
  }
  /** 'absolute' when sorted by absolute value (sort: { direction, type: 'absolute' }). */
  sortType: 'default' | 'absolute' = 'default';
  isSortable(): boolean {
    return this.sortable;
  }
  getSortIndex(): number | null {
    return this.sortIndex;
  }
  getAggFunc(): AggFunc | null {
    return this.aggFunc;
  }
  getShowValuesAs(): string | null {
    const v = this.showValuesAs;
    const t = v == null ? null : typeof v === 'object' ? v.type : v;
    return t === 'percentOfParentTotal' ? 'percentOfParentRowTotal' : t;
  }
  getShowValuesAsDef(): { type: string } | null {
    const v = this.showValuesAs;
    return v ? (typeof v === 'object' ? v : { type: v }) : null;
  }
  isFilterActive(): boolean {
    return this.owner ? this.owner.isColumnFilterActive(this.colId) : false;
  }
  private displayedSection(): Column<T>[] {
    return (this.owner?.displayedColumnsFor() ?? []).filter((c) => c.pinned === this.pinned);
  }
  isFirstRightPinned(): boolean {
    return this.pinned === 'right' && this.displayedSection()[0] === this;
  }
  isLastLeftPinned(): boolean {
    const s = this.displayedSection();
    return this.pinned === 'left' && s[s.length - 1] === this;
  }
  isPinned(): boolean {
    return !!this.pinned;
  }
  isPinnedLeft(): boolean {
    return this.pinned === 'left';
  }
  isPinnedRight(): boolean {
    return this.pinned === 'right';
  }
  getPinned(): PinnedSide {
    return this.pinned;
  }
  isSpanHeaderHeight(): boolean {
    return !this.colDef.suppressSpanHeaderHeight;
  }
  getColumnGroupPaddingInfo(): { numberOfParents: number; isSpanningTotal: boolean } {
    let n = 0;
    for (let g = this.parent; g; g = g.parent) n++;
    return { numberOfParents: n, isSpanningTotal: false };
  }
  getDisplayName(location?: string): string {
    return this.owner ? this.owner.displayNameFor(this, location) : this.headerName;
  }
  getAutoHeaderHeight(): number | null {
    return this.owner && this.colDef.autoHeaderHeight ? this.owner.autoHeaderHeightFor(this) : null;
  }
  getColSpan(rowNode: RowNode<T>): number {
    return this.owner ? this.owner.colSpanFor(this, rowNode) : 1;
  }
  getRowSpan(rowNode: RowNode<T>): number {
    return this.owner ? this.owner.rowSpanFor(this, rowNode) : 1;
  }
  getMinWidth(): number {
    return this.colDef.minWidth ?? 48;
  }
  getMaxWidth(): number {
    return this.colDef.maxWidth ?? 2000;
  }
  getFlex(): number | null {
    return this.flex;
  }
  getLeft(): number {
    return this.left;
  }
  isRowGroupActive(): boolean {
    return this.rowGroupActive;
  }
  isPivotActive(): boolean {
    return this.pivotActive;
  }
  isValueActive(): boolean {
    return this.valueActive || !!this.aggFunc;
  }
  isAllowPivot(): boolean {
    return !!this.colDef.enablePivot;
  }
  isAllowValue(): boolean {
    return !!this.colDef.enableValue;
  }
  isAllowRowGroup(): boolean {
    return !!this.colDef.enableRowGroup;
  }
  isAllowFormula(): boolean {
    return !!this.colDef.allowFormula;
  }
  getColumnGroupShow(): 'open' | 'closed' | undefined {
    return this.colDef.columnGroupShow;
  }
  getParent(): ColumnGroup<T> | null {
    return this.parent;
  }
  getOriginalParent(): ColumnGroup<T> | null {
    return this.parent;
  }
  isResizable(): boolean {
    return this.resizable;
  }
  isEmptyGroup(): boolean {
    return false;
  }
  isMoving(): boolean {
    return this.owner ? this.owner.isColumnMoving(this) : false;
  }
  /** Shown for the open / closed state of every group it is in (columnGroupShow). */
  isShownByGroups(): boolean {
    let show = this.colDef.columnGroupShow;
    for (let g = this.parent; g; g = g.parent) {
      if (show === 'open' && !g.expanded) return false;
      if (show === 'closed' && g.expanded && g.isExpandable()) return false;
      show = g.colGroupDef.columnGroupShow;
    }
    return true;
  }
  addEventListener(type: ColumnEventName, fn: (e: { type: string; column: Column<T>; source?: string }) => void): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(fn);
    this.owner?.primeColumnSnapshot?.(this);
  }
  removeEventListener(type: ColumnEventName, fn: (e: { type: string; column: Column<T>; source?: string }) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  /** @internal the grid fires column events through this. */
  fire(type: ColumnEventName, source = 'api'): void {
    const set = this.listeners.get(type);
    if (!set?.size) return;
    for (const fn of [...set]) {
      try {
        fn({ type, column: this, source });
      } catch (err) {
        console.error('Aurum Grid: column listener threw', err);
      }
    }
  }
  /** @internal */
  hasListeners(): boolean {
    for (const s of this.listeners.values()) if (s.size) return true;
    return false;
  }
  /** @deprecated AG Grid: colDef.field has a '.' path. */
  isFieldContainsDots(): boolean {
    return !!this.colDef.field?.includes('.');
  }
  /** @deprecated AG Grid: colDef.tooltipField has a '.' path. */
  isTooltipFieldContainsDots(): boolean {
    return !!(this.colDef as { tooltipField?: string }).tooltipField?.includes('.');
  }
  /** @deprecated AG Grid: use getSort(). */
  isSortAscending(): boolean {
    return this.sort === 'asc';
  }
  /** @deprecated AG Grid: use getSort(). */
  isSortDescending(): boolean {
    return this.sort === 'desc';
  }
  /** @deprecated AG Grid: use getSort(). */
  isSortNone(): boolean {
    return !this.sort;
  }
  /** @deprecated AG Grid: use getSort(). */
  isSorting(): boolean {
    return !!this.sort;
  }
  /** @deprecated AG Grid: left + width. */
  getRight(): number {
    return this.getLeft() + this.actualWidth;
  }
  /** @deprecated AG Grid: true while the mouse is over this column's header. */
  isHovered(): boolean {
    return !!this.owner?.isColumnHovered?.(this);
  }
  /** @deprecated AG Grid: would this width exceed maxWidth? */
  isGreaterThanMax(width: number): boolean {
    return this.colDef.maxWidth != null && width > this.colDef.maxWidth;
  }
  /** @deprecated AG Grid: grouped, pivoted or aggregated. */
  isAnyFunctionActive(): boolean {
    return this.isPivotActive() || this.isRowGroupActive() || this.isValueActive();
  }
  /** @deprecated AG Grid: can be grouped, pivoted or aggregated. */
  isAnyFunctionAllowed(): boolean {
    return this.isAllowPivot() || this.isAllowRowGroup() || this.isAllowValue();
  }
  /** @deprecated AG Grid: a number unique to this column object. */
  getInstanceId(): number {
    return this.instanceId;
  }
  getColDef(): ColDef<T> {
    return this.colDef;
  }
  getActualWidth(): number {
    return this.actualWidth;
  }
  isVisible(): boolean {
    return this.visible;
  }
  getSort(): SortDirection {
    return this.sort;
  }
  /** The header text: headerValueGetter when set, else headerName, else the field humanised. */
  get headerName(): string {
    if (this.colDef.headerValueGetter != null && this.owner) return this.owner.displayNameFor(this, null);
    return this.baseHeaderName;
  }
  /** headerName, else the field humanised (ignores headerValueGetter). */
  get baseHeaderName(): string {
    return this.colDef.headerName ?? humanize(this.colDef.field ?? this.colId);
  }
  get isNumeric(): boolean {
    const t = this.colDef.type;
    const ts = Array.isArray(t) ? t : t ? [t] : [];
    if (ts.includes('numericColumn') || ts.includes('rightAligned') || this.colDef.filter === 'number' || this.colDef.cellEditor === 'number') return true;
    const dt = this.dataType;
    return !!dt && !dt.suppressDefaultProperties && (dt.base === 'number' || dt.base === 'bigint');
  }
  /** @internal The column's cell data type (cellDataType), once worked out. */
  dataType: import('./data-types.js').ResolvedDataType | null = null;
  /** @internal True once the type is settled (set explicitly, inferred from a value, or turned off). */
  dataTypeSettled = false;
  /** True while the column's `mask` is in force (set by the grid). */
  masked = false;
  get sortable(): boolean {
    return this.colDef.sortable !== false && !this.masked;
  }
  get resizable(): boolean {
    return this.colDef.resizable !== false;
  }
}

export function clampWidth(w: number, def: ColDef): number {
  const min = def.minWidth ?? 48;
  const max = def.maxWidth ?? 2000;
  return Math.round(Math.max(min, Math.min(max, w)));
}

export function humanize(field: string): string {
  const last = field.split('.').pop() ?? field;
  return last
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}
