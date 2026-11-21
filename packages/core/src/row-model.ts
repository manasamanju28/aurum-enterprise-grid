import { RowNode } from './row-node.js';
import type { Column } from './column.js';
import type { AggFunc, ColumnFilterModel, FilterModel, GridOptions } from './types.js';
import { evaluateColumnFilter, isFilterModelActive, filterUsesText, dateRangesFor, type FilterContext } from './filters.js';
import { defaultCompare, getPath, insertAll } from './utils.js';
import { ModuleRegistry, hasEnterpriseFeature } from './modules.js';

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
  /** The value a column filter tests: colDef.filterValueGetter, keyCreator (set filter), else the value. */
  getFilterValue?(col: Column<T>, node: RowNode<T>, filterType?: string): unknown;
  /** The text the quick filter searches in a cell (colDef.getQuickFilterText, else the formatted value). */
  getQuickFilterText?(col: Column<T>, node: RowNode<T>): string;
  isExpanded(node: RowNode<T>): boolean;
  /** Extra filters contributed by modules (e.g. Advanced Filter). */
  getFilterHooks(): Array<(node: RowNode<T>) => boolean>;
  /** Modules (e.g. pivot) can transform the grouped/aggregated tree. */
  getPivotHook(): ((leaves: RowNode<T>[]) => void) | null;
}

export const AUTO_GROUP_COL_ID = 'ag-Grid-AutoColumn';
/** Id of the row-number column (gridOptions.rowNumbers), the same id AG Grid uses. */
export const ROW_NUMBER_COL_ID = 'ag-Grid-RowNumbersColumn';
export const SELECTION_COL_ID = 'ag-Grid-SelectionColumn';

/** Row grouping, tree data and aggregation. Supplied by @aurum-grid/enterprise (RowGroupingModule). */
export interface RowGroupingEngine {
  group<T>(model: ClientRowModel<T>, nodes: RowNode<T>[], cols: Column<T>[], level: number, parent: RowNode<T>): RowNode<T>[];
  buildTree<T>(model: ClientRowModel<T>, filterFn: ((n: RowNode<T>) => boolean) | null): void;
  aggregateTree<T>(model: ClientRowModel<T>, node: RowNode<T>): void;
}

/** colDef.sortAbsolute: -50 sorts next to 50. */
function absValue(v: unknown): unknown {
  if (typeof v === 'number') return Math.abs(v);
  if (typeof v === 'bigint') return v < 0n ? -v : v;
  return v;
}

/**
 * Aggregate values. A function aggFunc gets the values array, which also carries AG Grid's params
 * (params.values, params.column, params.rowNode, …), so both (values) => … and (params) => … work.
 * A name that isn't built in is looked up in gridOptions.aggFuncs.
 */
export function aggregate(fn: AggFunc, values: unknown[], ctx?: { custom?: Record<string, (p: any) => unknown>; column?: unknown; colDef?: unknown; rowNode?: unknown; api?: unknown; context?: unknown }): unknown {
  if (typeof fn === 'string' && ctx?.custom && Object.prototype.hasOwnProperty.call(ctx.custom, fn) && typeof ctx.custom[fn] === 'function') fn = ctx.custom[fn] as AggFunc;
  if (typeof fn === 'function') {
    const arg = Object.assign([...values], { values, column: ctx?.column, colDef: ctx?.colDef, rowNode: ctx?.rowNode, data: undefined, api: ctx?.api, context: ctx?.context });
    return (fn as (v: unknown) => unknown)(arg);
  }
  // BigInt columns aggregate exactly in BigInt (avg rounds toward zero, like BigInt division)
  const bigs = values.filter((v): v is bigint => typeof v === 'bigint');
  if (bigs.length && bigs.length === values.filter((v) => v != null && v !== '').length) {
    switch (fn) {
      case 'sum': return bigs.reduce((a, b) => a + b, 0n);
      case 'avg': return bigs.reduce((a, b) => a + b, 0n) / BigInt(bigs.length);
      case 'min': return bigs.reduce((a, b) => (b < a ? b : a));
      case 'max': return bigs.reduce((a, b) => (b > a ? b : a));
    }
  }
  // loops, not Math.min(...nums): spreading hundreds of thousands of values overflows the call stack
  const nums = values.filter((v): v is number => typeof v === 'number' && !Number.isNaN(v));
  switch (fn) {
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'avg': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
    case 'min': return nums.length ? nums.reduce((a, b) => (b < a ? b : a)) : null;
    case 'max': return nums.length ? nums.reduce((a, b) => (b > a ? b : a)) : null;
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
  /** @internal Group nodes by id, reused so open/closed state survives refreshes. */
  groupCache = new Map<string, RowNode<T>>();
  private detailCache = new Map<string, RowNode<T>>();
  private masterSeen = new Set<string>();
  private quickCache = new WeakMap<RowNode<T>, string>();
  private idCounter = 0;
  filteredLeafCount = 0;
  /** groupHideOpenParents: row id → the hidden open groups whose names that row shows. */
  openParentStarts = new Map<string, RowNode<T>[]>();
  private footerCache = new Map<string, RowNode<T>>();
  /** treeDataChildrenField: each row's parent row (from the nesting of the row data). */
  treeParentOf = new Map<RowNode<T>, RowNode<T> | null>();

  constructor(readonly host: RowModelHost<T>) {}

  /* ------------ data management ------------ */

  private makeId(data: T): string {
    const getRowId = this.host.options.getRowId;
    if (getRowId) return String(getRowId({ data }));
    return String(this.idCounter++);
  }

  /** The row data as given to setRowData (the top-level items when they are nested). */
  rootRows: T[] | null = null;

  setRowData(rows: T[]): void {
    const o = this.host.options;
    this.rootRows = rows;
    // with getRowId, rows already in the grid are kept (state and node objects stay) and get the new data —
    // unless resetRowDataOnUpdate, which starts every row afresh
    const keepRows = !!o.getRowId && !o.resetRowDataOnUpdate;
    const previous = keepRows ? new Map(this.leaves.map((n) => [n.id, n])) : null;
    const prevOrder = keepRows && o.suppressMaintainUnsortedOrder ? new Map(this.leaves.map((n, i) => [n.id, i])) : null;
    this.leaves = [];
    this.leafVersion++;
    this.byId.clear();
    this.idCounter = 0;
    this.quickCache = new WeakMap();
    this.treeParentOf.clear();
    // treeDataChildrenField: the rows are nested; every item becomes a row, depth first
    const nested = this.flattenNested(rows);
    const nestedParents = this.childrenField() ? new Map<object, RowNode<T>>() : null;
    nested.forEach(({ data, parentData }, i) => {
      const id = this.makeId(data);
      let node = previous?.get(id);
      if (node) {
        previous!.delete(id);
        node.data = data;
        node.quickFilterAggregateText = null;
      } else node = new RowNode<T>(id, data);
      node.sourceIndex = i;
      this.leaves.push(node);
      this.byId.set(node.id, node);
      if (nestedParents) nestedParents.set(data as object, node);
      if (parentData !== undefined) this.treeParentOf.set(node, nestedParents?.get(parentData as object) ?? null);
    });
    // suppressMaintainUnsortedOrder: rows that were there keep their old order, new rows go after them
    if (prevOrder) {
      const at = (n: RowNode<T>) => prevOrder.get(n.id) ?? Number.MAX_SAFE_INTEGER;
      this.leaves.sort((a, b) => at(a) - at(b) || a.sourceIndex - b.sourceIndex);
      this.leaves.forEach((n, i) => (n.sourceIndex = i));
    }
  }

  private childrenField(): string | undefined {
    const o = this.host.options;
    return o.treeData && !o.getDataPath ? o.treeDataChildrenField : undefined;
  }

  /** Rows with their parent item: nested rows (treeDataChildrenField) are listed depth first. */
  private flattenNested(rows: T[]): Array<{ data: T; parentData: T | null | undefined }> {
    const field = this.childrenField();
    if (!field) return rows.map((data) => ({ data, parentData: undefined }));
    const out: Array<{ data: T; parentData: T | null }> = [];
    const seen = new Set<unknown>();
    const walk = (list: unknown, parent: T | null) => {
      if (!Array.isArray(list)) return;
      for (const data of list as T[]) {
        if (data == null || seen.has(data)) continue;
        seen.add(data);
        out.push({ data, parentData: parent });
        walk(getPath(data as object, field), data);
      }
    };
    walk(rows, null);
    return out;
  }

  /** Tree data is on: treeData with getDataPath, treeDataParentIdField or treeDataChildrenField. */
  treeDataOn(): boolean {
    const o = this.host.options;
    return !!o.treeData && !!(o.getDataPath || o.treeDataParentIdField || o.treeDataChildrenField);
  }

  getNode(id: string): RowNode<T> | undefined {
    return this.byId.get(id) ?? this.groupCache.get(id);
  }

  invalidateQuickFilter(node?: RowNode<T>): void {
    if (node) {
      this.quickCache.delete(node);
      node.quickFilterAggregateText = null;
    } else this.quickCache = new WeakMap();
  }

  addRows(rows: T[], index?: number): RowNode<T>[] {
    const parents = new Map<object, RowNode<T>>();
    const added = this.flattenNested(rows).map(({ data, parentData }) => {
      const node = new RowNode<T>(this.makeId(data), data);
      if (this.byId.has(node.id)) throw new Error(`Aurum Grid: duplicate row id "${node.id}"`);
      this.byId.set(node.id, node);
      parents.set(data as object, node);
      if (parentData !== undefined) this.treeParentOf.set(node, parentData ? parents.get(parentData as object) ?? null : null);
      return node;
    });
    const at = index == null ? this.leaves.length : Math.max(0, Math.min(index, this.leaves.length));
    insertAll(this.leaves, at, added);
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
    insertAll(rest, at, nodes);
    this.leaves = rest;
    this.reindexSource();
  }

  /** The leaf rows in their current order (a copy). */
  leafOrder(): RowNode<T>[] {
    return this.leaves.slice();
  }

  /** Put leaf rows back in a saved order; rows added since keep their place at the end. */
  setLeafOrder(order: RowNode<T>[]): void {
    const live = new Set(this.leaves);
    const kept = order.filter((n) => live.has(n));
    const seen = new Set(kept);
    this.leaves = [...kept, ...this.leaves.filter((n) => !seen.has(n))];
    this.reindexSource();
  }

  /** Bumped whenever the leaf rows are added, removed or reordered. */
  leafVersion = 0;

  private reindexSource(): void {
    this.leafVersion++;
    this.leaves.forEach((n, i) => (n.sourceIndex = i));
  }

  /* ------------ pipeline ------------ */

  /** Set while an export with exportedRows 'all' groups every row, filtered out or not. */
  ignoreFilters = false;

  refresh(): void {
    const updated = this.pendingUpdates;
    this.pendingUpdates = null;
    this.lastDelta = null;
    if (updated && this.refreshAfterUpdate(updated)) return;
    const { options } = this.host;
    // pivot mode: the quick filter matches the pivot results (group rows) unless applyQuickFilterBeforePivotOrAgg
    const pivotQuick = !!options.pivotMode && !options.applyQuickFilterBeforePivotOrAgg && !!(options.quickFilterText ?? '').trim()
      && this.host.getRowGroupColumns().length > 0 && !this.treeDataOn();
    const filterFn = this.ignoreFilters ? null : this.buildFilter(pivotQuick);
    const engine = ModuleRegistry.getProvider<RowGroupingEngine>('rowGrouping');

    if (this.treeDataOn() && hasEnterpriseFeature('treeData') && engine) {
      engine.buildTree(this, filterFn);
    } else {
      const filtered = filterFn ? this.leaves.filter(filterFn) : this.leaves.slice();
      for (const n of this.leaves) n.parent = null;
      this.filteredLeafCount = filtered.length;
      let groupCols = this.host.getRowGroupColumns();
      if (groupCols.length && !(hasEnterpriseFeature('rowGrouping') && engine)) groupCols = [];
      if (groupCols.length && filterFn && options.groupAggFiltering) {
        this.filterOnAggregates(engine!, groupCols, filterFn);
      } else {
        this.root.childrenAfterGroup = groupCols.length ? engine!.group(this, filtered, groupCols, 0, this.root) : filtered;
        this.root.childrenAfterFilter = this.root.childrenAfterGroup;
        this.root.allLeafChildren = filtered;
        for (const n of filtered) if (!groupCols.length) n.level = 0;
      }
    }
    if (this.masterDetailOn()) {
      for (const n of this.leaves) {
        const wasMaster = n.master;
        n.master = n.data !== undefined && (options.isRowMaster?.(n.data) ?? true);
        // a new master row: masterDefaultExpanded / isMasterOpenByDefault decide if it starts open
        if (n.master && !wasMaster && !this.masterSeen.has(n.id)) {
          this.masterSeen.add(n.id);
          const fn = options.isMasterOpenByDefault;
          const lvl = options.masterDefaultExpanded ?? options.groupDefaultExpanded ?? 0;
          n.expanded = fn ? !!fn({ rowNode: n }) : lvl === -1 || n.level < lvl;
        }
      }
    }
    this.host.getPivotHook()?.(this.root.allLeafChildren);
    this.root.aggData = null;
    if (engine && this.host.getAllColumns().some((c) => c.aggFunc && !c.isAutoGroup) && hasEnterpriseFeature('rowGrouping')) {
      engine.aggregateTree(this, this.root);
    } else if (this.host.getAllColumns().some((c) => c.aggFunc && !c.isAutoGroup)) {
      hasEnterpriseFeature('rowGrouping');
    }
    if (pivotQuick) this.quickFilterPivotResults();
    this.sortTree(this.root);
    this.flat = [];
    this.openParentStarts.clear();
    this.flatten(this.root.childrenAfterFilter, this.flat);
    // grandTotalRow 'top' / 'bottom': a total row that scrolls with the rows ('pinnedTop' / 'pinnedBottom' stay in view)
    const gt = this.host.options.grandTotalRow;
    if ((gt === 'top' || gt === 'bottom') && (this.flat.length || this.host.options.alwaysShowGrandTotalRow)) {
      const valueCols = this.host.getAllColumns().filter((c) => c.aggFunc && !c.isAutoGroup);
      if (valueCols.length) {
        if (!this.root.aggData) {
          const leaves = this.flat.filter((n) => n.data !== undefined && !n.group && !n.detail);
          this.root.aggData = {};
          for (const c of valueCols) this.root.aggData[c.colId] = aggregate(c.aggFunc!, leaves.map((l) => this.host.getValue(c, l)), { custom: this.host.options.aggFuncs });
        }
        const f = this.footerOf(this.root);
        f.level = 0;
        f.parent = null;
        f.grandTotal = true;
        if (gt === 'top') this.flat.unshift(f);
        else this.flat.push(f);
      }
    }
    const top = this.root.childrenAfterFilter;
    this.plainFlat = this.flat.length === top.length && this.root.allLeafChildren.length === top.length && !top.some((n) => n.group || n.footer || n.detail);
  }

  private masterDetailOn(): boolean {
    return !!this.host.options.masterDetail && hasEnterpriseFeature('masterDetail');
  }

  /** Pivot mode quick filter: keep the group rows whose key or pivot result values match (and their parents). */
  private quickFilterPivotResults(): void {
    const o = this.host.options;
    const upper = (o.quickFilterText ?? '').trim().toUpperCase();
    const parts = (o.quickFilterParser ? o.quickFilterParser(upper) : upper.split(' ')).filter((p) => p !== '');
    if (!parts.length) return;
    const cols = this.host.getAllColumns().filter((c) => c.visible && (c.colDef.pivotKeys || c.colDef.pivotTotalColumnIds || c.aggFunc) && !c.isAutoGroup);
    const textOf = (n: RowNode<T>) => [n.key, ...cols.map((c) => n.aggData?.[c.colId])]
      .filter((v) => v != null && v !== '').map((v) => String(v).toUpperCase()).join('\n');
    const matches = (n: RowNode<T>) => {
      const text = textOf(n);
      return o.quickFilterMatcher ? o.quickFilterMatcher(parts, text) : parts.every((p) => text.includes(p));
    };
    const prune = (list: RowNode<T>[]): RowNode<T>[] => list.filter((n) => {
      if (!(n.group && n.data === undefined)) return true;
      if (matches(n)) return true;
      n.childrenAfterFilter = prune(n.childrenAfterFilter);
      return n.childrenAfterFilter.some((c) => c.group);
    });
    this.root.childrenAfterFilter = prune(this.root.childrenAfterFilter);
  }

  private buildFilter(skipQuick = false): ((n: RowNode<T>) => boolean) | null {
    const { options } = this.host;
    const model = this.host.getFilterModel();
    const colFilters: Array<[Column<T>, ColumnFilterModel, FilterContext | undefined, boolean]> = [];
    for (const [colId, m] of Object.entries(model)) {
      const col = this.host.getColumn(colId);
      // enableAdvancedFilter turns column filters off
      if (col && isFilterModelActive(m) && !col.owner?.filterDefaults?.().advanced) {
        const ctx = col.colDef.filterParams?.dateRanges ? { dateRanges: dateRangesFor(col.colDef.filterParams) } : undefined;
        colFilters.push([col, m, ctx, filterUsesText(m)]);
      }
    }
    const rawQuick = skipQuick ? '' : options.quickFilterText ?? '';
    const quickUpper = rawQuick.trim().toUpperCase();
    // AG semantics: text is upper-cased, then split by quickFilterParser or on spaces
    const quickTerms = quickUpper
      ? (options.quickFilterParser ? options.quickFilterParser(quickUpper) : quickUpper.split(' ')).filter((t) => t !== '')
      : [];
    const matcher = options.quickFilterMatcher;
    const external = options.isExternalFilterPresent?.() ? options.doesExternalFilterPass : undefined;
    const hooks = this.host.getFilterHooks();
    const alwaysPass = options.alwaysPassFilter;
    if (!colFilters.length && !quickTerms.length && !external && !hooks.length) return null;
    const includeHidden = !!options.includeHiddenColumnsInQuickFilter;
    const cols = this.host.getAllColumns().filter((c) => includeHidden || c.visible || c.rowGroupActive);
    // cacheQuickFilter keeps the text between refreshes; otherwise it is rebuilt each pass
    const cache = options.cacheQuickFilter ? this.quickCache : new WeakMap<RowNode<T>, string>();
    return (node) => {
      if (alwaysPass && alwaysPass(node)) return true;
      for (const [col, m, ctx, usesText] of colFilters) {
        const v = this.host.getFilterValue ? this.host.getFilterValue(col, node, m.filterType) : this.host.getValue(col, node);
        const display = usesText ? this.host.getFormatted(col, node) : undefined;
        if (!evaluateColumnFilter(m, v, display, ctx)) return false;
      }
      if (quickTerms.length) {
        let text = cache.get(node);
        if (text === undefined) {
          const parts = cols.map((c) => (this.host.getQuickFilterText ? this.host.getQuickFilterText(c, node) : this.host.getFormatted(c, node)));
          // AG Grid: upper-cased cell texts, empty ones left out, joined by newlines
          text = parts.filter((x) => x != null && x !== '').map((x) => String(x).toUpperCase()).join('\n');
          node.quickFilterAggregateText = text;
          cache.set(node, text);
        }
        if (matcher) {
          if (!matcher(quickTerms, text)) return false;
        } else for (const t of quickTerms) if (!text.includes(t)) return false;
      }
      if (external && !external(node)) return false;
      for (const h of hooks) if (!h(node)) return false;
      return true;
    };
  }

  /**
   * groupAggFiltering: group every row first, aggregate, then filter — a group whose aggregated values pass
   * keeps all its rows; otherwise its rows are filtered one by one.
   */
  private filterOnAggregates(engine: RowGroupingEngine, groupCols: Column<T>[], filterFn: (n: RowNode<T>) => boolean): void {
    const o = this.host.options;
    const all = this.leaves.slice();
    this.root.childrenAfterGroup = engine.group(this, all, groupCols, 0, this.root);
    this.root.childrenAfterFilter = this.root.childrenAfterGroup;
    this.root.allLeafChildren = all;
    engine.aggregateTree(this, this.root);
    const filterable = (n: RowNode<T>) => {
      const opt = o.groupAggFiltering;
      if (typeof opt !== 'function') return true;
      try {
        return !!opt({ node: n, api: (this.host as { api?: unknown }).api, context: o.context } as never);
      } catch (err) {
        console.error('Aurum Grid: groupAggFiltering threw', err);
        return false;
      }
    };
    const kept: RowNode<T>[] = [];
    const keepAll = (n: RowNode<T>) => {
      n.childrenAfterFilter = n.childrenAfterGroup;
      for (const c of n.childrenAfterGroup) {
        if (c.group && c.data === undefined) keepAll(c);
        else kept.push(c);
      }
    };
    const walk = (list: RowNode<T>[]): RowNode<T>[] => {
      const out: RowNode<T>[] = [];
      for (const n of list) {
        if (n.group && n.data === undefined) {
          if (filterable(n) && filterFn(n)) {
            keepAll(n);
            out.push(n);
            continue;
          }
          n.childrenAfterFilter = walk(n.childrenAfterGroup);
          if (n.childrenAfterFilter.length) out.push(n);
        } else if (filterFn(n)) {
          kept.push(n);
          out.push(n);
        }
      }
      return out;
    };
    this.root.childrenAfterFilter = walk(this.root.childrenAfterGroup);
    this.root.allLeafChildren = kept;
    this.filteredLeafCount = kept.length;
  }

  /** @internal */
  groupNode(id: string, key: string, field: string, level: number, parent: RowNode<T>): RowNode<T> {
    let g = this.groupCache.get(id);
    if (!g) {
      g = new RowNode<T>(id);
      g.group = true;
      this.groupCache.set(id, g);
      g.key = key;
      g.field = field;
      g.level = level;
      g.expanded = this.defaultExpanded(g);
    }
    g.key = key;
    g.field = field;
    g.level = level;
    g.parent = parent === this.root ? null : parent;
    return g;
  }

  /** groupDefaultExpanded, or gridOptions.isGroupOpenByDefault. */
  defaultExpanded(g: RowNode<T>): boolean {
    const fn = this.host.options.isGroupOpenByDefault;
    if (fn) {
      try {
        return !!fn({ rowNode: g, rowGroupColumn: undefined, level: g.level, field: g.field ?? '', key: g.key ?? '' });
      } catch (err) {
        console.error('Aurum Grid: isGroupOpenByDefault threw', err);
      }
    }
    const def = this.host.options.groupDefaultExpanded ?? 0;
    return def === -1 || g.level < def;
  }

  /** api.resetRowGroupExpansion: every group back to its default open state. */
  resetExpansion(): void {
    for (const g of this.groupCache.values()) g.expanded = this.defaultExpanded(g);
  }

  private sortTree(node: RowNode<T>): void {
    const allSortCols = this.host.getSortColumns();
    const maintain = !!this.host.options.groupMaintainOrder;
    const sortList = (list: RowNode<T>[]): RowNode<T>[] => {
      // groupMaintainOrder: groups only move for a sort on their own group column
      const groups = maintain && list.length > 0 && list[0].group && list[0].data === undefined;
      const sortCols = groups ? allSortCols.filter((c) => c.isAutoGroup ? !c.showRowGroup || c.showRowGroup === list[0].field : c.colId === list[0].field) : allSortCols;
      if (!sortCols.length) {
        if (groups) return list;
        if (this.host.options.treeData) return list;
        return list.slice().sort((a, b) => {
          if (a.group !== b.group && !this.host.options.treeData) return 0;
          return a.group && b.group && !this.host.options.treeData ? 0 : a.sourceIndex - b.sourceIndex;
        });
      }
      const keyed = list.map((n) => ({ n, k: this.sortKey(sortCols, n) }));
      keyed.sort(this.keyedComparer(sortCols));
      return keyed.map((x) => x.n);
    };
    const post = this.host.options.postSortRows;
    const walk = (n: RowNode<T>) => {
      n.childrenAfterFilter = sortList(n.childrenAfterFilter);
      // postSortRows: your final say on each sorted list (reorder params.nodes in place)
      if (post && n.childrenAfterFilter.length) {
        try {
          post({ nodes: n.childrenAfterFilter, api: (this.host as { api?: unknown }).api, context: this.host.options.context } as never);
        } catch (err) {
          console.error('Aurum Grid: postSortRows threw', err);
        }
      }
      for (const c of n.childrenAfterFilter) if (c.childrenAfterFilter.length) walk(c);
    };
    walk(node);
  }

  /** The values a row is sorted by, one per sort column. */
  private sortKey(sortCols: Column<T>[], n: RowNode<T>): unknown[] {
    return sortCols.map((c) => (c.colDef.sortAbsolute || c.sortType === 'absolute' ? absValue(this.sortValue(c, n)) : this.sortValue(c, n)));
  }

  /** Compares two rows by their sort keys; ties keep source order. Shared by the full sort and the delta path. */
  private keyedComparer(sortCols: Column<T>[]): (a: { n: RowNode<T>; k: unknown[] }, b: { n: RowNode<T>; k: unknown[] }) => number {
    const accented = !!this.host.options.accentedSort;
    return (a, b) => {
      for (let i = 0; i < sortCols.length; i++) {
        const col = sortCols[i];
        const desc = col.sort === 'desc';
        // colDef.comparator: one function, or one per sort type ({ default, absolute })
        const cdef = col.colDef.comparator;
        const fn = typeof cdef === 'function' ? cdef : cdef ? cdef[col.sortType === 'absolute' ? 'absolute' : 'default'] : undefined;
        const cmp = fn && !a.n.group
          ? fn(a.k[i], b.k[i], a.n, b.n, desc)
          : accented && typeof a.k[i] === 'string' && typeof b.k[i] === 'string' ? (a.k[i] as string).localeCompare(b.k[i] as string)
            : defaultCompare(a.k[i], b.k[i]);
        if (cmp !== 0) return desc ? -cmp : cmp;
      }
      return a.n.sourceIndex - b.n.sourceIndex;
    };
  }

  /**
   * Rows changed by an update-only transaction, set just before refresh(). On a flat list (no grouping,
   * pivot, tree data, aggregation, master/detail or postSortRows) refresh() then re-filters only these rows
   * and moves them to their sorted place, instead of filtering and sorting every row again.
   */
  pendingUpdates: RowNode<T>[] | null = null;

  /** True when the last full pass produced a plain list (no group, total or detail rows): the delta path can run. */
  private plainFlat = false;

  /**
   * What the last delta pass changed, for the grid to renumber and reposition only those rows: rows from index
   * `from` on may have moved; `removed` rows left the list. Null after a full pass.
   */
  lastDelta: { from: number; removed: RowNode<T>[]; countChanged: boolean } | null = null;

  private refreshAfterUpdate(updated: RowNode<T>[]): boolean {
    const o = this.host.options;
    // total rows need the top-level aggregate kept up to date: those take the full pass. aggFunc columns without
    // grouping are fine (nothing else reads the top-level aggregate without falling back to the rows).
    if (!this.plainFlat || this.ignoreFilters || this.treeDataOn() || o.pivotMode || this.masterDetailOn() || o.postSortRows || o.groupAggFiltering || o.grandTotalRow || o.groupIncludeTotalFooter) return false;
    if (this.host.getRowGroupColumns().length) return false;
    const list = this.root.childrenAfterFilter;
    const flat = this.flat;
    const source = this.root.allLeafChildren;
    if (flat.length !== list.length || source.length !== list.length) return false;
    // a large share of the rows changed: the full pass is just as quick
    if (updated.length * 8 > Math.max(64, this.leaves.length)) return false;
    const changed = new Set(updated); // a batch may update the same row more than once: place each row once
    const filterFn = this.buildFilter();
    const sortCols = this.host.getSortColumns();
    const cmp = this.keyedComparer(sortCols);
    const lowerBound = <X,>(arr: X[], less: (x: X) => boolean) => {
      let lo = 0;
      let hi = arr.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (less(arr[mid])) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    };
    const before = (a: RowNode<T>, b: RowNode<T>) =>
      sortCols.length ? cmp({ n: a, k: this.sortKey(sortCols, a) }, { n: b, k: this.sortKey(sortCols, b) }) < 0 : a.sourceIndex < b.sourceIndex;
    let from = flat.length;
    let net = 0;
    const removed: RowNode<T>[] = [];
    // 1. decide everything against the current list before changing it. A row can stay where it is (most
    //    updates: a price tick when the list is not sorted by price) only if both neighbours are unchanged
    //    and it is still in order between them.
    const plan: Array<{ n: RowNode<T>; i: number; passes: boolean }> = [];
    for (const n of changed) {
      const i = n.rowIndex != null && flat[n.rowIndex] === n ? n.rowIndex : flat.indexOf(n);
      const passes = !filterFn || filterFn(n);
      if (i >= 0 && passes) {
        const prev = i > 0 ? flat[i - 1] : null;
        const next = i < flat.length - 1 ? flat[i + 1] : null;
        if ((!prev || (!changed.has(prev) && before(prev, n))) && (!next || (!changed.has(next) && before(n, next)))) continue;
      }
      plan.push({ n, i, passes });
    }
    // 2. take out every row that moves or leaves (highest position first, so positions stay valid)
    for (const step of plan.filter((x) => x.i >= 0).sort((a, b) => b.i - a.i)) {
      flat.splice(step.i, 1);
      list.splice(step.i, 1);
      net--;
      if (step.i < from) from = step.i;
      if (!step.passes) {
        const s = lowerBound(source, (x) => x.sourceIndex < step.n.sourceIndex);
        if (source[s] === step.n) source.splice(s, 1);
        removed.push(step.n);
      }
    }
    // 3. put back the rows that pass, in sorted place (the same comparator as the full sort)
    for (const { n, i, passes } of plan) {
      if (!passes) continue;
      if (i < 0) source.splice(lowerBound(source, (x) => x.sourceIndex < n.sourceIndex), 0, n);
      n.parent = null;
      n.level = 0;
      const p = lowerBound(list, (x) => before(x, n));
      list.splice(p, 0, n);
      flat.splice(p, 0, n);
      net++;
      if (p < from) from = p;
    }
    this.filteredLeafCount = source.length;
    this.root.childrenAfterGroup = source;
    this.root.aggData = null;
    this.lastDelta = { from, removed, countChanged: net !== 0 };
    return true;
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

  /** Where a group's subtotal goes: 'bottom' adds a footer row under its children. */
  private totalRowFor(n: RowNode<T>): 'top' | 'bottom' | undefined {
    const o = this.host.options;
    if (o.treeData) return undefined;
    const opt = o.groupTotalRow ?? (o.groupIncludeFooter ? 'bottom' : undefined);
    if (typeof opt === 'function') {
      try {
        return opt({ node: n });
      } catch {
        return undefined;
      }
    }
    return opt;
  }

  /** The total row of a group (one node per group, kept). */
  footerOf(n: RowNode<T>): RowNode<T> {
    let f = this.footerCache.get(n.id);
    if (!f) {
      f = new RowNode<T>(`footer_${n.id}`);
      f.footer = true;
      f.group = true;
      f.leafGroup = true;
      this.footerCache.set(n.id, f);
    }
    f.key = n.key;
    f.field = n.field;
    f.level = n.level;
    f.parent = n.parent;
    f.aggData = n.aggData;
    f.sibling = n;
    f.allLeafChildren = n.allLeafChildren;
    f.serverChildCount = n.serverChildCount;
    return f;
  }

  private flatten(list: RowNode<T>[], out: RowNode<T>[]): void {
    const o = this.host.options;
    const hideOpen = !!o.groupHideOpenParents && o.groupDisplayType === 'multipleColumns' && !o.treeData;
    // groupHideParentOfSingleChild (or the older groupRemoveSingleChildren / groupRemoveLowestSingleChildren)
    const single = o.groupHideParentOfSingleChild ?? (o.groupRemoveSingleChildren ? true : o.groupRemoveLowestSingleChildren ? 'leafGroupsOnly' : false);
    for (const n of list) {
      if (single && !o.treeData && n.group && n.data === undefined && !n.footer && n.childrenAfterFilter.length === 1) {
        const only = n.childrenAfterFilter[0];
        if (single === true || !(only.group && only.data === undefined)) {
          this.flatten([only], out);
          continue;
        }
      }
      if (hideOpen && n.group && n.expanded && n.data === undefined && n.childrenAfterFilter.length) {
        // the open group's row is hidden; its first visible descendant shows its name instead
        const start = out.length;
        this.flatten(n.childrenAfterFilter, out);
        const first = out[start];
        if (first) {
          const list2 = this.openParentStarts.get(first.id) ?? [];
          list2.push(n);
          this.openParentStarts.set(first.id, list2);
        }
        if (this.totalRowFor(n) === 'bottom') out.push(this.footerOf(n));
        continue;
      }
      out.push(n);
      if (n.group && n.expanded && !(n.leafGroup && this.host.options.pivotMode)) {
        this.flatten(n.childrenAfterFilter, out);
        if (n.data === undefined && !n.leafGroup && this.totalRowFor(n) === 'bottom') out.push(this.footerOf(n));
      }
      if (n.master && n.expanded && this.masterDetailOn()) {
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
