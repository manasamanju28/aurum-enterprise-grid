import type { Column } from './column.js';
import type { ColGroupDef } from './types.js';

/**
 * A column group from columnDefs (AG Grid's ProvidedColumnGroup and ColumnGroup in one class).
 * It keeps its open / closed state: children with `columnGroupShow: 'open'` show only while it is open,
 * those with `'closed'` only while it is closed.
 */
export class ColumnGroup<T = any> {
  readonly groupId: string;
  colGroupDef: ColGroupDef<T>;
  children: Array<Column<T> | ColumnGroup<T>> = [];
  parent: ColumnGroup<T> | null = null;
  expanded: boolean;
  /** Depth: 0 for a top-level group. */
  level: number;
  readonly isColumnGroup = true;

  constructor(groupId: string, def: ColGroupDef<T>, level: number) {
    this.groupId = groupId;
    this.colGroupDef = def;
    this.level = level;
    this.expanded = !!def.openByDefault;
  }

  get headerName(): string {
    return this.colGroupDef.headerName ?? '';
  }
  get headerClass(): string | undefined {
    const c = this.colGroupDef.headerClass;
    return typeof c === 'string' ? c : Array.isArray(c) ? c.join(' ') : undefined;
  }

  getGroupId(): string {
    return this.groupId;
  }
  getUniqueId(): string {
    return this.groupId;
  }
  getId(): string {
    return this.groupId;
  }
  getColGroupDef(): ColGroupDef<T> {
    return this.colGroupDef;
  }
  getDefinition(): ColGroupDef<T> {
    return this.colGroupDef;
  }
  getChildren(): Array<Column<T> | ColumnGroup<T>> {
    return this.children.slice();
  }
  getParent(): ColumnGroup<T> | null {
    return this.parent;
  }
  getOriginalParent(): ColumnGroup<T> | null {
    return this.parent;
  }
  getProvidedColumnGroup(): ColumnGroup<T> {
    return this;
  }
  getLevel(): number {
    return this.level;
  }
  isExpanded(): boolean {
    return this.expanded;
  }
  isColumn = false;
  isPadding(): boolean {
    return false;
  }
  /** True if some children show only when open and others only when closed (or always). */
  isExpandable(): boolean {
    // as AG Grid: something shows when open, something shows when closed, and something changes
    const shows = this.children.map((c) => (c instanceof ColumnGroup ? c.colGroupDef.columnGroupShow : c.colDef.columnGroupShow));
    return shows.some((s) => s !== 'closed') && shows.some((s) => s !== 'open') && shows.some((s) => s === 'open' || s === 'closed');
  }
  getLeafColumns(): Column<T>[] {
    const out: Column<T>[] = [];
    const walk = (list: Array<Column<T> | ColumnGroup<T>>) => {
      for (const c of list) {
        if (c instanceof ColumnGroup) walk(c.children);
        else out.push(c);
      }
    };
    walk(this.children);
    return out;
  }
  /** The leaf columns shown for the group's current open / closed state. */
  getDisplayedLeafColumns(): Column<T>[] {
    return this.getLeafColumns().filter((c) => c.visible && c.isShownByGroups());
  }
  getDisplayedChildren(): Array<Column<T> | ColumnGroup<T>> {
    return this.children.filter((c) => (c instanceof ColumnGroup ? c.getDisplayedLeafColumns().length > 0 : c.visible && c.isShownByGroups()));
  }
  /** Children with columnGroupShow, so a closed group still shows something. */
  isMarried(): boolean {
    return !!this.colGroupDef.marryChildren;
  }
}
