/** What a row node needs from the grid that owns it (the Grid implements this). */
export interface RowNodeOwner<T = any> {
  ownsNode(node: RowNode<T>): boolean;
  setNodesSelected(params: { nodes: RowNode<T>[]; newValue: boolean }, source?: string): void;
  deselectAll(): void;
  setCellValue(node: RowNode<T>, colId: string, value: unknown, source?: string): boolean;
  setRowNodeExpanded(node: RowNode<T>, expanded: boolean): void;
  replaceNodeData(node: RowNode<T>, data: T): void;
  setNodeRowHeight?(node: RowNode<T>, height: number | null | undefined): void;
}

const liveOwners = new Set<RowNodeOwner>();
const ownerCache = new WeakMap<RowNode, RowNodeOwner>();

/** @internal Grids register themselves so row nodes can find them (AG Grid style node.setSelected etc.). */
export function registerRowNodeOwner(owner: RowNodeOwner, on: boolean): void {
  if (on) liveOwners.add(owner);
  else liveOwners.delete(owner);
}

export class RowNode<T = any> {
  id: string;
  data: T | undefined;
  /** Nesting depth: 0 for top level. */
  level = 0;
  group = false;
  /** Group/tree key at this level */
  key: string | null = null;
  /** colId of the column grouped on (group rows only) */
  field: string | null = null;
  expanded = false;
  selected = false;
  parent: RowNode<T> | null = null;
  childrenAfterGroup: RowNode<T>[] = [];
  childrenAfterFilter: RowNode<T>[] = [];
  allLeafChildren: RowNode<T>[] = [];
  aggData: Record<string, unknown> | null = null;
  rowIndex: number | null = null;
  rowTop = 0;
  rowHeight = 0;
  /** Master/detail */
  master = false;
  detail = false;
  detailOf: RowNode<T> | null = null;
  /** Infinite row model states */
  stub = false;
  failed = false;
  /** Tree-data filler node (no data at this path) */
  filler = false;
  footer = false;
  /** The grand total row (grandTotalRow 'top' / 'bottom'). */
  grandTotal = false;
  /** Position in the source (rowData) order — used for stable unsorted order */
  sourceIndex = 0;
  /** A group row that cannot be opened (the deepest level in server-side pivot mode). */
  leafGroup = false;
  /** Server-side model: leaf count reported by the server for this group row. */
  serverChildCount: number | null = null;
  /** 'top' or 'bottom' for rows in the pinned areas (pinnedTopRowData / pinnedBottomRowData / row pinning). */
  rowPinned: 'top' | 'bottom' | null = null;
  /** For a row the user pinned: the body row it shows. */
  pinnedSource: RowNode<T> | null = null;
  /** Group subtotal row shown under the group's children (groupTotalRow). */
  sibling: RowNode<T> | null = null;

  constructor(id: string, data?: T) {
    this.id = id;
    this.data = data;
  }

  private owner(): RowNodeOwner<T> {
    const cached = ownerCache.get(this);
    if (cached && liveOwners.has(cached)) return cached as RowNodeOwner<T>;
    for (const o of liveOwners) {
      if (o.ownsNode(this)) {
        ownerCache.set(this, o);
        return o as RowNodeOwner<T>;
      }
    }
    throw new Error(`Aurum Grid: row node "${this.id}" is not in a live grid (was the grid destroyed or the row removed?)`);
  }

  /** Select or deselect this row. `clearSelection` deselects every other row first (AG Grid compatible). */
  setSelected(newValue: boolean, clearSelection = false, source = 'api'): void {
    const o = this.owner();
    if (clearSelection && newValue) o.deselectAll();
    o.setNodesSelected({ nodes: [this], newValue }, source);
  }

  isSelected(): boolean {
    return this.selected;
  }

  /** Replace the row's data and repaint it (no cellValueChanged events, like AG Grid). */
  setData(data: T): void {
    this.owner().replaceNodeData(this, data);
  }

  /** Same as setData (AG Grid compatible). */
  updateData(data: T): void {
    this.owner().replaceNodeData(this, data);
  }

  /** Set one cell through the column's parser, validator and editable rule, with undo and events. */
  setDataValue(colKey: string | { colId: string }, newValue: unknown, source = 'api'): boolean {
    return this.owner().setCellValue(this, typeof colKey === 'string' ? colKey : colKey.colId, newValue, source);
  }

  /** Open or close a group, tree or master row. */
  setExpanded(expanded: boolean): void {
    this.owner().setRowNodeExpanded(this, expanded);
  }

  /** Set this row's height in px (null/undefined goes back to the normal height). AG Grid compatible. */
  setRowHeight(height: number | null | undefined): void {
    const o = this.owner();
    if (o.setNodeRowHeight) o.setNodeRowHeight(this, height);
  }

  isExpandable(): boolean {
    return (this.group && !this.leafGroup) || this.master;
  }

  get isLeaf(): boolean {
    return !this.group && !this.detail;
  }

  /** Number of leaf rows under a group after filtering. */
  get childCount(): number {
    if (this.serverChildCount != null) return this.serverChildCount;
    let n = 0;
    const walk = (node: RowNode<T>) => {
      for (const c of node.childrenAfterFilter) {
        if (c.data !== undefined && !c.filler) n++;
        if (c.childrenAfterFilter.length) walk(c);
      }
    };
    walk(this);
    return n;
  }

  /** Path of keys from the root, used for stable group IDs. */
  get route(): string[] {
    const out: string[] = [];
    for (let n: RowNode<T> | null = this as RowNode<T>; n && n.key !== null; n = n.parent) out.unshift(n.key);
    return out;
  }
}
