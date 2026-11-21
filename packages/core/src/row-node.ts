/** What a row node needs from the grid that owns it (the Grid implements this). */
export interface RowNodeOwner<T = any> {
  ownsNode(node: RowNode<T>): boolean;
  setNodesSelected(params: { nodes: RowNode<T>[]; newValue: boolean }, source?: string): void;
  deselectAll(): void;
  setCellValue(node: RowNode<T>, colId: string, value: unknown, source?: string): boolean;
  setRowNodeExpanded(node: RowNode<T>, expanded: boolean): void;
  replaceNodeData(node: RowNode<T>, data: T): void;
  setNodeRowHeight?(node: RowNode<T>, height: number | null | undefined): void;
  isNodeSelectable?(node: RowNode<T>): boolean;
  isNodeFullWidth?(node: RowNode<T>): boolean;
  isNodeHovered?(node: RowNode<T>): boolean;
  nodeDataValue?(node: RowNode<T>, colKey: string, from: 'value' | 'data' | 'data-raw' | 'edit' | 'batch'): unknown;
  nodeAggregatedChildren?(node: RowNode<T>, colKey: string, recursive: boolean): RowNode<T>[];
  nodeGroupInfo?(node: RowNode<T>): { column: unknown; index: number; groupData: Record<string, unknown> } | null;
  nodeUiLevel?(node: RowNode<T>): number;
  resetNodeQuickFilterText?(node: RowNode<T>): void;
}

/** Events a row node fires to its own listeners (node.addEventListener). */
export type RowNodeEventType =
  | 'rowSelected' | 'selectableChanged' | 'displayedChanged' | 'dataChanged' | 'cellChanged' | 'masterChanged' | 'groupChanged'
  | 'heightChanged' | 'topChanged' | 'firstChildChanged' | 'lastChildChanged' | 'childIndexChanged' | 'rowIndexChanged'
  | 'expandedChanged' | 'hasChildrenChanged' | 'uiLevelChanged' | 'rowHighlightChanged' | 'mouseEnter' | 'mouseLeave' | 'draggingChanged' | 'rowPinned';
export interface RowNodeEvent<T = any> {
  type: RowNodeEventType;
  node: RowNode<T>;
  [key: string]: unknown;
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
  /** Nesting depth: 0 for top level. */
  level = 0;
  group = false;
  /** Group/tree key at this level */
  key: string | null = null;
  /** colId of the column grouped on (group rows only) */
  field: string | null = null;
  private _expanded = false;
  private _selected = false;
  parent: RowNode<T> | null = null;
  childrenAfterGroup: RowNode<T>[] = [];
  childrenAfterFilter: RowNode<T>[] = [];
  allLeafChildren: RowNode<T>[] = [];
  aggData: Record<string, unknown> | null = null;
  private _rowIndex: number | null = null;
  private _rowTop = 0;
  private _rowHeight = 0;
  /** Master/detail */
  private _master = false;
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

  /** The quick filter text worked out for this row (cached; resetQuickFilterAggregateText clears it). */
  quickFilterAggregateText: string | null = null;
  private _data: T | undefined;
  private listeners: Map<string, Set<(e: RowNodeEvent<T>) => void>> | null = null;

  constructor(id: string, data?: T) {
    this.id = id;
    this._data = data;
  }

  /* ---- node events (AG Grid IRowNode.addEventListener) ---- */
  addEventListener(eventType: RowNodeEventType, listener: (e: RowNodeEvent<T>) => void): void {
    if (!this.listeners) this.listeners = new Map();
    let set = this.listeners.get(eventType);
    if (!set) this.listeners.set(eventType, (set = new Set()));
    set.add(listener);
  }
  removeEventListener(eventType: RowNodeEventType, listener: (e: RowNodeEvent<T>) => void): void {
    this.listeners?.get(eventType)?.delete(listener);
  }
  /** @internal Fire a node event to this node's listeners. */
  dispatchNodeEvent(type: RowNodeEventType, extra: Record<string, unknown> = {}): void {
    const set = this.listeners?.get(type);
    if (!set?.size) return;
    const e = { ...extra, type, node: this } as RowNodeEvent<T>;
    for (const fn of [...set]) {
      try {
        fn(e);
      } catch (err) {
        console.error(`Aurum Grid: row node ${type} listener threw`, err);
      }
    }
  }
  private hasListeners(): boolean {
    return !!this.listeners?.size;
  }

  /**
   * @internal The grid's fast path: set index, top and height in one call. Goes through the setters (and so
   * fires rowIndexChanged / displayedChanged / topChanged / heightChanged) only when someone listens.
   */
  place(index: number, top: number, height: number): void {
    if (this.listeners?.size) {
      this.rowIndex = index;
      this.rowTop = top;
      this.rowHeight = height;
      return;
    }
    this._rowIndex = index;
    this._rowTop = top;
    this._rowHeight = height;
  }

  get data(): T | undefined {
    return this._data;
  }
  set data(v: T | undefined) {
    const old = this._data;
    this._data = v;
    if (old !== v && this.hasListeners()) this.dispatchNodeEvent('dataChanged', { oldData: old, newData: v, update: old !== undefined && v !== undefined });
  }
  get selected(): boolean {
    return this._selected;
  }
  set selected(v: boolean) {
    if (this._selected === v) return;
    this._selected = v;
    if (this.hasListeners()) this.dispatchNodeEvent('rowSelected');
  }
  get expanded(): boolean {
    return this._expanded;
  }
  set expanded(v: boolean) {
    if (this._expanded === v) return;
    this._expanded = v;
    if (this.hasListeners()) this.dispatchNodeEvent('expandedChanged');
  }
  get rowIndex(): number | null {
    return this._rowIndex;
  }
  set rowIndex(v: number | null) {
    const old = this._rowIndex;
    if (old === v) return;
    this._rowIndex = v;
    if (!this.hasListeners()) return;
    this.dispatchNodeEvent('rowIndexChanged');
    if ((old == null) !== (v == null)) this.dispatchNodeEvent('displayedChanged');
  }
  get rowTop(): number {
    return this._rowTop;
  }
  set rowTop(v: number) {
    if (this._rowTop === v) return;
    this._rowTop = v;
    if (this.hasListeners()) this.dispatchNodeEvent('topChanged');
  }
  get rowHeight(): number {
    return this._rowHeight;
  }
  set rowHeight(v: number) {
    if (this._rowHeight === v) return;
    this._rowHeight = v;
    if (this.hasListeners()) this.dispatchNodeEvent('heightChanged');
  }
  get master(): boolean {
    return this._master;
  }
  set master(v: boolean) {
    if (this._master === v) return;
    this._master = v;
    if (this.hasListeners()) this.dispatchNodeEvent('masterChanged');
  }

  /* ---- AG Grid IRowNode members ---- */
  /** The grid this node belongs to, or null (no error). */
  private liveOwner(): RowNodeOwner<T> | null {
    try {
      return this.owner();
    } catch {
      return null;
    }
  }
  /** True once the row has left the grid (removed, replaced by new rowData, or the grid destroyed). */
  get destroyed(): boolean {
    const o = this.liveOwner();
    return !o || !o.ownsNode(this);
  }
  /** True while the row is in the displayed rows. */
  get displayed(): boolean {
    return this._rowIndex != null;
  }
  /** Whether the row can be selected (isRowSelectable). */
  get selectable(): boolean {
    const o = this.liveOwner();
    return o?.isNodeSelectable ? o.isNodeSelectable(this) : !this.stub && !this.detail;
  }
  /** For a copy of a row in the pinned area: the body row it shows (otherwise this row). */
  get primaryRow(): RowNode<T> {
    return this.pinnedSource ?? this;
  }
  /** Same as `failed` (infinite / server-side load failed). */
  get failedLoad(): boolean {
    return this.failed;
  }
  /** Position in rowData. */
  get sourceRowIndex(): number {
    return this.sourceIndex;
  }
  /** Children after filtering and sorting. */
  get childrenAfterSort(): RowNode<T>[] {
    return this.childrenAfterFilter;
  }
  /** Leaf rows under a group after filtering (null for non-group rows). */
  get allChildrenCount(): number | null {
    return this.group ? this.childCount : null;
  }
  /** Indentation level as drawn (differs from level when groupHideOpenParents / single-child groups are removed). */
  get uiLevel(): number {
    const o = this.liveOwner();
    return o?.nodeUiLevel ? o.nodeUiLevel(this) : this.level;
  }
  /** Group rows: the column grouped on at this level. */
  get rowGroupColumn(): unknown {
    return this.group ? this.liveOwner()?.nodeGroupInfo?.(this)?.column ?? null : null;
  }
  /** Group rows: the index of rowGroupColumn among the row group columns. */
  get rowGroupIndex(): number | null {
    if (!this.group) return null;
    const info = this.liveOwner()?.nodeGroupInfo?.(this);
    return info ? info.index : null;
  }
  /** Group rows: the group value keyed by the group column's id. */
  get groupData(): Record<string, unknown> | null {
    if (!this.group) return null;
    return this.liveOwner()?.nodeGroupInfo?.(this)?.groupData ?? null;
  }
  private siblingsList(): RowNode<T>[] | null {
    return this.parent ? this.parent.childrenAfterFilter : null;
  }
  /** @deprecated AG Grid: first among its displayed siblings. */
  get firstChild(): boolean {
    const l = this.siblingsList();
    return l ? l[0] === this : this.rowIndex === 0;
  }
  /** @deprecated AG Grid: last among its displayed siblings. */
  get lastChild(): boolean {
    const l = this.siblingsList();
    return l ? l[l.length - 1] === this : false;
  }
  /** @deprecated AG Grid: index among its displayed siblings. */
  get childIndex(): number {
    const l = this.siblingsList();
    return l ? l.indexOf(this) : this.rowIndex ?? -1;
  }
  isRowPinned(): boolean {
    return !!this.rowPinned;
  }
  /** True when the row is drawn full width (isFullWidthRow, or group rows with groupDisplayType 'groupRows'). */
  isFullWidthCell(): boolean {
    return !!this.liveOwner()?.isNodeFullWidth?.(this);
  }
  /** True while the mouse is over the row. */
  isHovered(): boolean {
    return !!this.liveOwner()?.isNodeHovered?.(this);
  }
  resetQuickFilterAggregateText(): void {
    this.quickFilterAggregateText = null;
    this.liveOwner()?.resetNodeQuickFilterText?.(this);
  }
  /** Visit this row's children (all levels) and then the row itself. */
  depthFirstSearch(callback: (node: RowNode<T>) => void): void {
    for (const c of this.childrenAfterGroup) c.depthFirstSearch(callback);
    callback(this);
  }
  /**
   * A cell value. from: 'data' (default) / 'value' — through the valueGetter; 'data-raw' — the raw
   * field value; 'edit' — the value in the open editor or a pending edit; 'batch' — a pending batch edit.
   */
  getDataValue(colKey: string | { colId: string }, from: 'value' | 'data' | 'data-raw' | 'edit' | 'batch' = 'data'): unknown {
    const id = typeof colKey === 'string' ? colKey : colKey.colId;
    const o = this.liveOwner();
    if (o?.nodeDataValue) return o.nodeDataValue(this, id, from);
    return (this._data as Record<string, unknown> | undefined)?.[id];
  }
  /** The route of keys from the top level to this row (undefined when the row has no key). */
  getRoute(): string[] | undefined {
    return this.key == null ? undefined : this.route;
  }
  /** The rows aggregated into this group row's value for a column (recursive: down to the leaves). */
  getAggregatedChildren(colKey: string | { colId: string }, recursive = false): RowNode<T>[] {
    const id = typeof colKey === 'string' ? colKey : colKey.colId;
    const o = this.liveOwner();
    if (o?.nodeAggregatedChildren) return o.nodeAggregatedChildren(this, id, recursive);
    return recursive ? this.allLeafChildren : this.childrenAfterFilter;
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
