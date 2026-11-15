import type { AggFunc, ColDef, PinnedSide, SortDirection } from './types.js';

export interface HeaderGroupInfo {
  groupId: string;
  headerName: string;
  headerClass?: string;
}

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
  groupPath: HeaderGroupInfo[] = [];
  isAutoGroup = false;
  /** The row-number column (gridOptions.rowNumbers). */
  isRowNumber = false;
  /** groupDisplayType 'multipleColumns': the grouped column this auto column shows, and its level. */
  showRowGroup: string | null = null;
  groupLevel = 0;
  /** Show the value as a percentage (colDef.showValuesAs, or chosen in the column menu). */
  showValuesAs: import('./types.js').ShowValuesAs | null = null;

  constructor(colId: string, colDef: ColDef<T>) {
    this.colId = colId;
    this.colDef = colDef;
    this.flex = colDef.flex ?? null;
    this.actualWidth = clampWidth(colDef.width ?? 160, colDef);
    this.visible = !colDef.hide;
    this.pinned = colDef.pinned === true ? 'left' : colDef.pinned || null;
    this.sort = colDef.sort ?? null;
    this.sortIndex = colDef.sortIndex ?? null;
    this.rowGroupActive = !!colDef.rowGroup || colDef.rowGroupIndex != null;
    this.rowGroupIndex = colDef.rowGroupIndex ?? null;
    this.pivotActive = !!colDef.pivot;
    this.aggFunc = colDef.aggFunc ?? null;
    this.showValuesAs = colDef.showValuesAs && colDef.showValuesAs !== 'value' ? colDef.showValuesAs : null;
  }

  getColId(): string {
    return this.colId;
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
  get headerName(): string {
    return this.colDef.headerName ?? humanize(this.colDef.field ?? this.colId);
  }
  get isNumeric(): boolean {
    const t = this.colDef.type;
    return t === 'numericColumn' || t === 'rightAligned' || this.colDef.filter === 'number' || this.colDef.cellEditor === 'number';
  }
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
