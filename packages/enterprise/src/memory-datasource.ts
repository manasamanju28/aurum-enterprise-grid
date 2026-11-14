import {
  evaluateColumnFilter, isFilterModelActive, defaultCompare, getPath,
  type FilterModel, type IServerSideDatasource, type IServerSideGetRowsRequest, type SortModelItem,
} from '@aurum-grid/core';

export interface MemoryServerSideOptions {
  /** Simulated network delay in ms (default 0: answers on the next tick). */
  latencyMs?: number;
  /** Called with every request, e.g. to log or count them. */
  onRequest?: (request: IServerSideGetRowsRequest) => void;
  /** Must match the grid's serverSidePivotResultFieldSeparator (default `_`). */
  pivotSeparator?: string;
}

type Rec = Record<string, unknown>;

/**
 * A server-side datasource over an in-memory array. It does what a real server would:
 * filters, sorts, groups by `rowGroupCols`, aggregates `valueCols` and returns one block.
 * Use it for prototypes, tests and demos; in production `getRows` calls your API and the
 * database does this work (see docs/server-side-row-model.md for a SQL example).
 */
export function createMemoryServerSideDatasource<T extends object>(
  rows: T[],
  options: MemoryServerSideOptions = {},
): IServerSideDatasource<T> & { requests: number; invalidate(): void } {
  let filteredKey = '';
  let filtered: T[] = rows;
  const groupCache = new Map<string, Rec[]>();
  const leafCache = new Map<string, T[]>();

  const applyFilter = (fm: FilterModel): T[] => {
    const key = JSON.stringify(fm ?? {});
    if (key === filteredKey) return filtered;
    const active = Object.entries(fm ?? {}).filter(([, m]) => isFilterModelActive(m));
    filtered = active.length
      ? rows.filter((r) => active.every(([col, m]) => evaluateColumnFilter(m, getPath(r, col))))
      : rows;
    filteredKey = key;
    groupCache.clear();
    leafCache.clear();
    return filtered;
  };

  const sortRows = <R>(list: R[], sort: SortModelItem[]): R[] => {
    if (!sort.length) return list;
    return [...list].sort((a, b) => {
      for (const s of sort) {
        const c = defaultCompare(getPath(a, s.colId), getPath(b, s.colId));
        if (c) return s.sort === 'desc' ? -c : c;
      }
      return 0;
    });
  };

  const ds = {
    requests: 0,
    /** Call after changing `rows` in place (e.g. before applyServerSideTransaction), so the next request sees it. */
    invalidate() {
      filteredKey = '';
      groupCache.clear();
      leafCache.clear();
    },
    getRows(params: Parameters<IServerSideDatasource<T>['getRows']>[0]) {
      ds.requests++;
      const req = params.request;
      options.onRequest?.(req);
      const answer = () => {
        try {
          const base = applyFilter(req.filterModel);
          const depth = req.groupKeys.length;
          const scopeKey = JSON.stringify([req.groupKeys, req.rowGroupCols.map((c) => c.field ?? c.id), req.sortModel, req.valueCols, req.pivotMode, req.pivotCols]);
          const inScope = (r: T) => req.groupKeys.every((k, i) => {
            const col = req.rowGroupCols[i];
            const v = getPath(r, col.field ?? col.id);
            return (v == null ? '' : String(v)) === k;
          });
          if (depth < req.rowGroupCols.length) {
            let groups = groupCache.get(scopeKey);
            if (!groups) {
              const col = req.rowGroupCols[depth];
              const field = col.field ?? col.id;
              const buckets = new Map<string, { key: unknown; rows: T[] }>();
              for (const r of base) {
                if (!inScope(r)) continue;
                const v = getPath(r, field);
                const k = v == null ? '' : String(v);
                let bucket = buckets.get(k);
                if (!bucket) buckets.set(k, (bucket = { key: v, rows: [] }));
                bucket.rows.push(r);
              }
              const sep = options.pivotSeparator ?? '_';
              const pivot = req.pivotMode && req.pivotCols.length > 0;
              groups = [...buckets.values()].map(({ key, rows: members }) => {
                const g: Rec = { [field]: key, childCount: members.length };
                if (pivot) {
                  // one value per (pivot keys, value column): "2025_gold"
                  const byKeys = new Map<string, T[]>();
                  for (const r of members) {
                    const k = req.pivotCols.map((pc) => String(getPath(r, pc.field ?? pc.id) ?? '')).join(sep);
                    let list = byKeys.get(k);
                    if (!list) byKeys.set(k, (list = []));
                    list.push(r);
                  }
                  for (const [k, list] of byKeys) for (const vc of req.valueCols) g[`${k}${sep}${vc.id}`] = aggregateFast(vc.aggFunc ?? 'sum', list, vc.field ?? vc.id);
                } else {
                  for (const vc of req.valueCols) g[vc.id] = aggregateFast(vc.aggFunc ?? 'sum', members, vc.field ?? vc.id);
                }
                return g;
              });
              const sort = req.sortModel.filter((s) => s.colId === field || req.valueCols.some((v) => v.id === s.colId));
              groups = sort.length ? sortRows(groups, sort) : groups.sort((a, b) => defaultCompare(a[field], b[field]));
              groupCache.set(scopeKey, groups);
            }
            const pivotResultFields = req.pivotMode && req.pivotCols.length ? pivotFields(base, req, options.pivotSeparator ?? '_') : undefined;
            params.success({ rowData: groups.slice(req.startRow, req.endRow) as T[], rowCount: groups.length, pivotResultFields });
            return;
          }
          let leaves = leafCache.get(scopeKey);
          if (!leaves) {
            leaves = sortRows(depth ? base.filter(inScope) : base, req.sortModel);
            leafCache.set(scopeKey, leaves);
          }
          params.success({ rowData: leaves.slice(req.startRow, req.endRow), rowCount: leaves.length });
        } catch {
          params.fail();
        }
      };
      setTimeout(answer, options.latencyMs ?? 0);
    },
  };
  return ds;
}

/** Every pivot key combination in the (filtered) data × every value column, sorted. */
function pivotFields(rows: object[], req: IServerSideGetRowsRequest, sep: string): string[] {
  const keys = new Set<string>();
  for (const r of rows) keys.add(req.pivotCols.map((pc) => String(getPath(r, pc.field ?? pc.id) ?? '')).join(sep));
  return [...keys].sort((a, b) => defaultCompare(a, b)).flatMap((k) => req.valueCols.map((vc) => `${k}${sep}${vc.id}`));
}

function aggregateFast(fn: string, rows: object[], field: string): unknown {
  if (fn === 'count') return rows.length;
  let sum = 0;
  let n = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const r of rows) {
    const v = getPath(r, field);
    if (typeof v !== 'number' || Number.isNaN(v)) continue;
    sum += v;
    n++;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  switch (fn) {
    case 'avg': return n ? sum / n : null;
    case 'min': return n ? min : null;
    case 'max': return n ? max : null;
    case 'first': return getPath(rows[0], field);
    case 'last': return getPath(rows[rows.length - 1], field);
    default: return sum;
  }
}
