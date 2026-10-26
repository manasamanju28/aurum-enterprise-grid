import { RowNode } from './row-node.js';
import type { Column } from './column.js';
import type { AggFunc, ColumnFilterModel, FilterModel, GridOptions } from './types.js';
import { evaluateColumnFilter, isFilterModelActive } from './filters.js';
import { defaultCompare } from './utils.js';

/** What the row model needs from the grid. Kept narrow so it is unit-testable. */
export interface RowModelHost<T = any> {
  options: GridOptions<T>;
  getAllColumns(): Column<T>[];
  getDisplayedColumns(): Column<T>[];
  getRowGroupColumns(): Column<T>[];
  getSortColumns(): Column<T>[];
  getFilterModel(): FilterModel;
  getColumn(colId: string): Column<T> | undefined;
  getValue(col: Column<T>, node: RowNode<T>): unknown;
  getFormatted(col: Column<T>, node: RowNode<T>): string;
  isExpanded(node: RowNode<T>): boolean;
  /** Extra filters contributed by modules (e.g. Advanced Filter). */
  getFilterHooks(): Array<(node: RowNode<T>) => boolean>;
  /** Modules (e.g. pivot) can transform the grouped/aggregated tree. */
  getPivotHook(): ((leaves: RowNode<T>[]) => void) | null;
}

export const AUTO_GROUP_COL_ID = 'ag-Grid-AutoColumn';

export function aggregate(fn: AggFunc, values: unknown[]): unknown {
  if (typeof fn === 'function') return fn(values);
  const nums = values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  switch (fn) {
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'avg': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    case 'min': return nums.length ? Math.min(...nums) : null;
    case 'max': return nums.length ? Math.max(...nums) : null;
    case 'count': return values.length;
    case 'first': return values[0];
    case 'last': return values[values.length - 1];
  }
  return null;
}

export class ClientRowModel<T = any> {
  /** All data leaves, in source order. */
  leaves: RowNode<T>[] = [];
  private byId = new Map<string, RowNode<T>>();
  root = new RowNode<T>('ROOT_NODE_ID');
  /** Rows after filter/sort/group/flatten (before pagination). */
  flat: RowNode<T>[] = [];
  /** Group nodes we have created, reused so state survives refreshes. */
  private groupCache = new Map<string, RowNode<T>>();
  private detailCache = new Map<string, RowNode<T>>();
  private quickCache = new WeakMap<RowNode<T>, string>();
  private idCounter = 0;
  filteredLeafCount = 0;

  constructor(private host: RowModelHost<T>) {}

  /* ------------ data management ------------ */

  private makeId(data: T): string {
    const getRowId = this.host.options.getRowId;
    if (getRowId) return String(getRowId({ data }));
    return String(this.idCounter++);
  }

  setRowData(rows: T[]): void {
    const prevSelected = new Set(this.leaves.filter((n) => n.selected).map((n) => n.id));
    this.leaves = [];
    this.byId.clear();
    this.idCounter = 0;
    this.quickCache = new WeakMap();
    rows.forEach((data, i) => {
      const node = new RowNode<T>(this.makeId(data), data);
      node.sourceIndex = i;
      if (prevSelected.has(node.id) && this.host.options.getRowId) node.selected = true;
      this.leaves.push(node);
      this.byId.set(node.id, node);
    });
  }

  getNode(id: string): RowNode<T> | undefined {
    return this.byId.get(id) ?? this.groupCache.get(id);
  }

  invalidateQuickFilter(node?: RowNode<T>): void {
    if (node) this.quickCache.delete(node);
    else this.quickCache = new WeakMap();
  }

  addRows(rows: T[], index?: number): RowNode<T>[] {
    const added = rows.map((data) => {
      const node = new RowNode<T>(this.makeId(data), data);
      if (this.byId.has(node.id)) throw new Error(`Aurum Grid: duplicate row id "${node.id}"`);
      this.byId.set(node.id, node);
      return node;
    });
    const at = index == null ? this.leaves.length : Math.max(0, Math.min(index, this.leaves.length));
    this.leaves.splice(at, 0, ...added);
    this.reindexSource();
    return added;
  }

  findNodeForData(item: T | { id: string }): RowNode<T> | undefined {
    const getRowId = this.host.options.getRowId;
    if (getRowId) {
      try {
        const id = String(getRowId({ data: item as T }));
        const hit = this.byId.get(id);
        if (hit) return hit;
      } catch {
        /* fall through */
      }
    }
    if (item && typeof item === 'object' && 'id' in item && this.byId.has(String((item as { id: unknown }).id))) {
      return this.byId.get(String((item as { id: unknown }).id));
    }
    return this.leaves.find((n) => n.data === item);
  }

  updateRows(rows: T[]): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    for (const data of rows) {
      const node = this.findNodeForData(data);
      if (!node) continue;
      node.data = data;
      this.quickCache.delete(node);
      out.push(node);
    }
    return out;
  }

  removeRows(rows: Array<T | { id: string }>): RowNode<T>[] {
    const removed: RowNode<T>[] = [];
    const ids = new Set<string>();
    for (const r of rows) {
      const node = this.findNodeForData(r);
      if (node) {
        ids.add(node.id);
        removed.push(node);
        this.byId.delete(node.id);
      }
    }
    this.leaves = this.leaves.filter((n) => !ids.has(n.id));
    this.reindexSource();
    return removed;
  }

  /** Move leaves to a new position in source order (row dragging). */
  moveLeaves(nodes: RowNode<T>[], toIndex: number): void {
    const set = new Set(nodes);
    const rest = this.leaves.filter((n) => !set.has(n));
    const at = Math.max(0, Math.min(toIndex, rest.length));
    rest.splice(at, 0, ...nodes);
    this.leaves = rest;
    this.reindexSource();
  }

  private reindexSource(): void {
    this.leaves.forEach((n, i) => (n.sourceIndex = i));
  }

  /* ------------ pipeline ------------ */

  refresh(): void {
    const { options } = this.host;
    const filterFn = this.buildFilter();

    if (options.treeData && options.getDataPath) {
      this.buildTree(filterFn);
    } else {
      const filtered = filterFn ? this.leaves.filter(filterFn) : this.leaves.slice();
      for (const n of this.leaves) n.parent = null;
      this.filteredLeafCount = filtered.length;
      const groupCols = this.host.getRowGroupColumns();
      this.root.childrenAfterGroup = groupCols.length ? this.group(filtered, groupCols, 0, this.root) : filtered;
      this.root.childrenAfterFilter = this.root.childrenAfterGroup;
      this.root.allLeafChildren = filtered;
      for (const n of filtered) if (!groupCols.length) n.level = 0;
    }
    if (options.masterDetail) {
      for (const n of this.leaves) n.master = n.data !== undefined && (options.isRowMaster?.(n.data) ?? true);
    }
    this.host.getPivotHook()?.(this.root.allLeafChildren);
    this.aggregateTree(this.root);
    this.sortTree(this.root);
    this.flat = [];
    this.flatten(this.root.childrenAfterFilter, this.flat);
  }

  private buildFilter(): ((n: RowNode<T>) => boolean) | null {
    const { options } = this.host;
    const model = this.host.getFilterModel();
    const colFilters: Array<[Column<T>, ColumnFilterModel]> = [];
    for (const [colId, m] of Object.entries(model)) {
      const col = this.host.getColumn(colId);
      if (col && isFilterModelActive(m)) colFilters.push([col, m]);
    }
    const quick = (options.quickFilterText ?? '').trim().toLowerCase();
    const quickTerms = quick ? quick.split(/\s+/) : [];
    const external = options.isExternalFilterPresent?.() ? options.doesExternalFilterPass : undefined;
    const hooks = this.host.getFilterHooks();
    if (!colFilters.length && !quickTerms.length && !external && !hooks.length) return null;
    const cols = this.host.getAllColumns().filter((c) => c.visible);
    return (node) => {
      for (const [col, m] of colFilters) {
        const v = this.host.getValue(col, node);
        const display = m.filterType === 'text' || (m.filterType === 'combined' && m.conditions.some((c) => c.filterType === 'text'))
          ? this.host.getFormatted(col, node)
          : undefined;
        if (!evaluateColumnFilter(m, v, display)) return false;
      }
      if (quickTerms.length) {
        let text = this.quickCache.get(node);
        if (text === undefined) {
          text = cols.map((c) => this.host.getFormatted(c, node)).join('\u0001').toLowerCase();
          this.quickCache.set(node, text);
        }
        for (const t of quickTerms) if (!text.includes(t)) return false;
      }
      if (external && !external(node)) return false;
      for (const h of hooks) if (!h(node)) return false;
      return true;
    };
  }

  private groupNode(id: string, key: string, field: string, level: number, parent: RowNode<T>): RowNode<T> {
    let g = this.groupCache.get(id);
    if (!g) {
      g = new RowNode<T>(id);
      g.group = true;
      const def = this.host.options.groupDefaultExpanded ?? 0;
      g.expanded = def === -1 || level < def;
      this.groupCache.set(id, g);
    }
    g.key = key;
    g.field = field;
    g.level = level;
    g.parent = parent === this.root ? null : parent;
    return g;
  }

  private group(nodes: RowNode<T>[], cols: Column<T>[], level: number, parent: RowNode<T>): RowNode<T>[] {
    const col = cols[level];
    const buckets = new Map<string, RowNode<T>[]>();
    for (const n of nodes) {
      const v = this.host.getValue(col, n);
      const key = v == null || v === '' ? '(Blanks)' : String(v instanceof Date ? v.toISOString().slice(0, 10) : v);
      let arr = buckets.get(key);
      if (!arr) buckets.set(key, (arr = []));
      arr.push(n);
    }
    const out: RowNode<T>[] = [];
    const prefix = parent === this.root ? '' : parent.id.slice(6) + '\u0001';
    for (const [key, members] of buckets) {
      const g = this.groupNode(`group:${prefix}${key}`, key, col.colId, level, parent);
      g.allLeafChildren = members;
      if (level + 1 < cols.length) {
        g.childrenAfterGroup = this.group(members, cols, level + 1, g);
      } else {
        g.childrenAfterGroup = members;
        for (const m of members) {
          m.level = level + 1;
          m.parent = g;
        }
      }
      g.childrenAfterFilter = g.childrenAfterGroup;
      out.push(g);
    }
    return out;
  }

  private buildTree(filterFn: ((n: RowNode<T>) => boolean) | null): void {
    const getPath = this.host.options.getDataPath!;
    const nodesByPath = new Map<string, RowNode<T>>();
    const top: RowNode<T>[] = [];
    const ensure = (path: string[]): RowNode<T> => {
      const key = path.join('\u0001');
      let n = nodesByPath.get(key);
      if (n) return n;
      n = this.groupNode(`group:${key}`, path[path.length - 1], AUTO_GROUP_COL_ID, path.length - 1, this.root);
      n.filler = true;
      n.data = undefined;
      n.childrenAfterGroup = [];
      nodesByPath.set(key, n);
      attach(n, path);
      return n;
    };
    const attach = (n: RowNode<T>, path: string[]) => {
      if (path.length === 1) {
        n.parent = null;
        top.push(n);
      } else {
        const p = ensure(path.slice(0, -1));
        n.parent = p;
        p.childrenAfterGroup.push(n);
      }
    };
    for (const leaf of this.leaves) {
      const path = getPath(leaf.data as T).map(String);
      if (!path.length) continue;
      leaf.key = path[path.length - 1];
      leaf.level = path.length - 1;
      leaf.childrenAfterGroup = [];
      leaf.group = false;
      const key = path.join('\u0001');
      const existing = nodesByPath.get(key);
      if (existing && existing.filler) {
        // A filler was created for this path before the real row arrived: adopt its children.
        leaf.childrenAfterGroup = existing.childrenAfterGroup;
        for (const c of leaf.childrenAfterGroup) c.parent = leaf;
        const siblings = existing.parent ? existing.parent.childrenAfterGroup : top;
        siblings.splice(siblings.indexOf(existing), 1, leaf);
        leaf.parent = existing.parent;
        nodesByPath.set(key, leaf);
      } else {
        nodesByPath.set(key, leaf);
        attach(leaf, path);
      }
    }
    // Nodes with children behave as groups (expandable).
    for (const n of nodesByPath.values()) {
      n.group = n.childrenAfterGroup.length > 0;
      if (n.group && !n.filler && !this.groupCache.has(`tree:${n.id}`)) {
        const def = this.host.options.groupDefaultExpanded ?? 0;
        n.expanded = n.expanded || def === -1 || n.level < def;
        this.groupCache.set(`tree:${n.id}`, n);
      }
    }
    // filter: keep a node if it passes, or any descendant passes; children of a passing node stay.
    let count = 0;
    const applyFilter = (list: RowNode<T>[], ancestorPassed: boolean): RowNode<T>[] => {
      const out: RowNode<T>[] = [];
      for (const n of list) {
        const self = !n.filler && (!filterFn || filterFn(n));
        const kids = applyFilter(n.childrenAfterGroup, ancestorPassed || self);
        n.childrenAfterFilter = kids;
        if (self || ancestorPassed || kids.length) {
          out.push(n);
          if (!n.filler) count++;
        }
      }
      return out;
    };
    this.root.childrenAfterGroup = top;
    this.root.childrenAfterFilter = applyFilter(top, false);
    this.filteredLeafCount = count;
    const leaves: RowNode<T>[] = [];
    const collect = (list: RowNode<T>[]) => {
      for (const n of list) {
        if (!n.filler) leaves.push(n);
        collect(n.childrenAfterFilter);
      }
    };
    collect(this.root.childrenAfterFilter);
    this.root.allLeafChildren = leaves;
  }

  private aggregateTree(node: RowNode<T>): void {
    const valueCols = this.host.getAllColumns().filter((c) => c.aggFunc && !c.isAutoGroup);
    if (!valueCols.length) return;
    const visit = (n: RowNode<T>): RowNode<T>[] => {
      // collect the filtered data rows under n (group rows have no data; tree parents do)
      const leaves: RowNode<T>[] = [];
      for (const c of n.childrenAfterFilter) {
        if (c.data !== undefined && !c.filler && !c.detail) leaves.push(c);
        if (c.childrenAfterFilter.length) leaves.push(...visit(c));
      }
      if (n.group && n !== this.root) {
        n.aggData = {};
        for (const col of valueCols) {
          n.aggData[col.colId] = aggregate(col.aggFunc!, leaves.map((l) => this.host.getValue(col, l)));
        }
      }
      return leaves;
    };
    const all = visit(node);
    this.root.aggData = {};
    for (const col of valueCols) this.root.aggData[col.colId] = aggregate(col.aggFunc!, all.map((l) => this.host.getValue(col, l)));
  }

  private sortTree(node: RowNode<T>): void {
    const sortCols = this.host.getSortColumns();
    const sortList = (list: RowNode<T>[]): RowNode<T>[] => {
      if (!sortCols.length) {
        if (this.host.options.treeData) return list;
        return list.slice().sort((a, b) => {
          if (a.group !== b.group && !this.host.options.treeData) return 0;
          return a.group && b.group && !this.host.options.treeData ? 0 : a.sourceIndex - b.sourceIndex;
        });
      }
      const keyed = list.map((n) => ({ n, k: sortCols.map((c) => this.sortValue(c, n)) }));
      keyed.sort((a, b) => {
        for (let i = 0; i < sortCols.length; i++) {
          const col = sortCols[i];
          const desc = col.sort === 'desc';
          const cmp = col.colDef.comparator && !a.n.group
            ? col.colDef.comparator(a.k[i], b.k[i], a.n, b.n, desc)
            : defaultCompare(a.k[i], b.k[i]);
          if (cmp !== 0) return desc ? -cmp : cmp;
        }
        return a.n.sourceIndex - b.n.sourceIndex;
      });
      return keyed.map((x) => x.n);
    };
    const walk = (n: RowNode<T>) => {
      n.childrenAfterFilter = sortList(n.childrenAfterFilter);
      for (const c of n.childrenAfterFilter) if (c.childrenAfterFilter.length) walk(c);
    };
    walk(node);
  }

  private sortValue(col: Column<T>, n: RowNode<T>): unknown {
    if (n.group && n.data === undefined) {
      if (col.isAutoGroup || col.colId === n.field) return n.key;
      return n.aggData?.[col.colId];
    }
    if (col.isAutoGroup) return n.data !== undefined && col.colDef.valueFormatter ? this.host.getFormatted(col, n) : n.key ?? this.host.getValue(col, n);
    if (n.group && n.aggData && col.aggFunc) return n.aggData[col.colId];
    return this.host.getValue(col, n);
  }

  private flatten(list: RowNode<T>[], out: RowNode<T>[]): void {
    const { options } = this.host;
    for (const n of list) {
      out.push(n);
      if (n.group && n.expanded) this.flatten(n.childrenAfterFilter, out);
      if (options.masterDetail && n.master && n.expanded) {
        let d = this.detailCache.get(n.id);
        if (!d) {
          d = new RowNode<T>(`detail_${n.id}`, n.data);
          d.detail = true;
          d.detailOf = n;
          this.detailCache.set(n.id, d);
        }
        d.data = n.data;
        d.level = n.level;
        out.push(d);
      }
    }
  }

  getGroupNodes(): RowNode<T>[] {
    return [...this.groupCache.values()];
  }
}
