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
  /** Position in the source (rowData) order — used for stable unsorted order */
  sourceIndex = 0;
  /** A group row that cannot be opened (the deepest level in server-side pivot mode). */
  leafGroup = false;
  /** Server-side model: leaf count reported by the server for this group row. */
  serverChildCount: number | null = null;

  constructor(id: string, data?: T) {
    this.id = id;
    this.data = data;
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
