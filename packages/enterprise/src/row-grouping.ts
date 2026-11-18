/*
 * Aurum Grid Enterprise: row grouping, tree data and aggregation for the client-side row model.
 * Licensed under the Aurum Grid Enterprise licence (see LICENSE.md).
 */
import { RowNode, AUTO_GROUP_COL_ID, aggregate, groupKeyOf, type ClientRowModel, type Column, type GridModule, type RowGroupingEngine } from '@aurum-grid/core';

function group<T>(m: ClientRowModel<T>, nodes: RowNode<T>[], cols: Column<T>[], level: number, parent: RowNode<T>): RowNode<T>[] {
  const col = cols[level];
  const buckets = new Map<string, RowNode<T>[]>();
  for (const n of nodes) {
    // colDef.groupInterval buckets dates by year / quarter / month / week / day / hour
    const key = groupKeyOf(col, m.host.getValue(col, n));
    let arr = buckets.get(key);
    if (!arr) buckets.set(key, (arr = []));
    arr.push(n);
  }
  const out: RowNode<T>[] = [];
  const prefix = parent === m.root ? '' : parent.id.slice(6) + '\u0001';
  for (const [key, members] of buckets) {
    const g = m.groupNode(`group:${prefix}${key}`, key, col.colId, level, parent);
    g.allLeafChildren = members;
    if (level + 1 < cols.length) {
      g.childrenAfterGroup = group(m, members, cols, level + 1, g);
    } else {
      // pivot mode shows the lowest groups without their data rows (AG Grid)
      g.leafGroup = !!m.host.options.pivotMode;
      g.childrenAfterGroup = members;
      for (const leaf of members) {
        leaf.level = level + 1;
        leaf.parent = g;
      }
    }
    g.childrenAfterFilter = g.childrenAfterGroup;
    out.push(g);
  }
  return out;
}

function buildTree<T>(m: ClientRowModel<T>, filterFn: ((n: RowNode<T>) => boolean) | null): void {
  const getPath = m.host.options.getDataPath!;
  const nodesByPath = new Map<string, RowNode<T>>();
  const top: RowNode<T>[] = [];
  const ensure = (path: string[]): RowNode<T> => {
    const key = path.join('\u0001');
    let n = nodesByPath.get(key);
    if (n) return n;
    n = m.groupNode(`group:${key}`, path[path.length - 1], AUTO_GROUP_COL_ID, path.length - 1, m.root);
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
  for (const leaf of m.leaves) {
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
    if (n.group && !n.filler && !m.groupCache.has(`tree:${n.id}`)) {
      const def = m.host.options.groupDefaultExpanded ?? 0;
      n.expanded = n.expanded || def === -1 || n.level < def;
      m.groupCache.set(`tree:${n.id}`, n);
    }
  }
  // filter: keep a node if it passes, or any descendant passes; children of a passing node stay.
  let count = 0;
  const exclude = !!m.host.options.excludeChildrenWhenTreeDataFiltering;
  const applyFilter = (list: RowNode<T>[], ancestorPassed: boolean): RowNode<T>[] => {
    const out: RowNode<T>[] = [];
    for (const n of list) {
      const self = !n.filler && (!filterFn || filterFn(n));
      // excludeChildrenWhenTreeDataFiltering: a match no longer keeps its children
      const kids = applyFilter(n.childrenAfterGroup, !exclude && (ancestorPassed || self));
      n.childrenAfterFilter = kids;
      if (self || ancestorPassed || kids.length) {
        out.push(n);
        if (!n.filler) count++;
      }
    }
    return out;
  };
  m.root.childrenAfterGroup = top;
  m.root.childrenAfterFilter = applyFilter(top, false);
  m.filteredLeafCount = count;
  const leaves: RowNode<T>[] = [];
  const collect = (list: RowNode<T>[]) => {
    for (const n of list) {
      if (!n.filler) leaves.push(n);
      collect(n.childrenAfterFilter);
    }
  };
  collect(m.root.childrenAfterFilter);
  m.root.allLeafChildren = leaves;
}

function aggregateTree<T>(m: ClientRowModel<T>, node: RowNode<T>): void {
  const valueCols = m.host.getAllColumns().filter((c) => c.aggFunc && !c.isAutoGroup);
  const o = m.host.options;
  if (!valueCols.length && !o.getGroupRowAgg) return;
  const api = (m.host as unknown as { api?: unknown }).api;
  const agg = (col: Column<T>, leaves: RowNode<T>[], n: RowNode<T>) => {
    let vals = leaves.map((l) => m.host.getValue(col, l));
    // pivot result columns: a data row only has a value under its own pivot keys
    if (col.colDef.pivotKeys || col.colDef.pivotTotalColumnIds) vals = vals.filter((v) => v !== undefined);
    return aggregate(col.aggFunc!, vals, { custom: o.aggFuncs, column: col, colDef: col.colDef, rowNode: n, api, context: o.context });
  };
  const fill = (n: RowNode<T>, leaves: RowNode<T>[]) => {
    // gridOptions.getGroupRowAgg: your own aggregation for a whole group row
    if (o.getGroupRowAgg) {
      try {
        n.aggData = (o.getGroupRowAgg({ nodes: n === m.root ? leaves : n.childrenAfterFilter, api, context: o.context } as never) ?? {}) as Record<string, unknown>;
        return;
      } catch (err) {
        console.error('Aurum Grid: getGroupRowAgg threw', err);
      }
    }
    n.aggData = {};
    for (const col of valueCols) n.aggData[col.colId] = agg(col, leaves, n);
  };
  const visit = (n: RowNode<T>): RowNode<T>[] => {
    // collect the filtered data rows under n (group rows have no data; tree parents do);
    // suppressAggFilteredOnly aggregates every child, filtered out or not
    const kids = o.suppressAggFilteredOnly ? n.childrenAfterGroup : n.childrenAfterFilter;
    const leaves: RowNode<T>[] = [];
    for (const c of kids) {
      if (c.data !== undefined && !c.filler && !c.detail) leaves.push(c);
      if ((o.suppressAggFilteredOnly ? c.childrenAfterGroup : c.childrenAfterFilter).length) leaves.push(...visit(c));
    }
    if (n.group && n !== m.root) fill(n, leaves);
    return leaves;
  };
  const all = visit(node);
  fill(m.root, all);
}


export const rowGroupingEngine: RowGroupingEngine = { group, buildTree, aggregateTree };

/** Row grouping, aggregation (aggFunc) and tree data (treeData + getDataPath). */
export const RowGroupingModule: GridModule = {
  name: 'RowGrouping',
  provides: { rowGrouping: rowGroupingEngine },
  install() {},
};
