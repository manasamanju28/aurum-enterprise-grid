# Server-side row model

For data sets too large to send to the browser. The grid asks your server for one block of rows at
a time. Grouping, sorting, filtering and aggregation run on the server; a group's rows are only
fetched when the user opens it.

The contract is the same as AG Grid's `rowModelType: 'serverSide'`, so an existing AG Grid
server-side datasource usually works unchanged. It is an **Enterprise** feature.

```ts
import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise();

createGrid(el, {
  rowModelType: 'serverSide',
  cacheBlockSize: 100,
  columnDefs: [
    { field: 'region', rowGroup: true, hide: true },
    { field: 'risk', rowGroup: true, hide: true },
    { field: 'status', filter: 'set' },
    { field: 'exposure', aggFunc: 'sum' },
    { field: 'caseId' },
  ],
  getRowId: ({ data, parentKeys }) => [...(parentKeys ?? []), data.caseId ?? data.region ?? data.risk].join('/'),
  serverSideDatasource: {
    getRows: async ({ request, success, fail }) => {
      try {
        const res = await fetch('/api/cases', { method: 'POST', body: JSON.stringify(request) });
        const { rows, total } = await res.json();
        success({ rowData: rows, rowCount: total });
      } catch {
        fail();
      }
    },
  },
});
```

## The request

| Field | Meaning |
| --- | --- |
| `startRow`, `endRow` | The block to return (end is exclusive) |
| `rowGroupCols` | Grouped columns, outermost first: `{ id, field, displayName }` |
| `groupKeys` | Keys of the group being opened, e.g. `['EMEA', 'High']`. `[]` is the top level |
| `valueCols` | Columns with an `aggFunc`: `{ id, field, displayName, aggFunc }` |
| `sortModel` | `[{ colId, sort: 'asc' \| 'desc' }]` |
| `filterModel` | The grid's filter model, keyed by column |
| `pivotCols`, `pivotMode` | Always `[]` and `false` today (server-side pivoting is not supported yet) |

When `groupKeys.length < rowGroupCols.length`, return **group rows**: one object per group with the
group column's value, any aggregates under the value column ids, and optionally `childCount`
(shown as the count next to the group; use the `getChildCount(data)` option for another field
name). Otherwise return the **leaf rows** of that group.

`rowCount` is the total number of rows at that level. If you leave it out, the grid finds the end
when a block comes back with fewer than `cacheBlockSize` rows.

## SQL sketch

```sql
-- groupKeys = [], rowGroupCols = [region]  → top-level groups
SELECT region, COUNT(*) AS "childCount", SUM(exposure) AS exposure
FROM cases WHERE <filters>
GROUP BY region ORDER BY region
LIMIT :endRow - :startRow OFFSET :startRow;

-- groupKeys = ['EMEA'], rowGroupCols = [region]  → leaf rows of EMEA
SELECT * FROM cases WHERE region = 'EMEA' AND <filters>
ORDER BY <sortModel> LIMIT … OFFSET …;
```

Always bind the keys and filter values as query parameters, and check `colId`s against an
allow-list of column names before putting them in `ORDER BY` / `GROUP BY`.

## Options and API

| | |
| --- | --- |
| `serverSideDatasource` | `{ getRows(params), destroy?() }` |
| `cacheBlockSize` | Rows per request (default 100) |
| `getChildCount(data)` | Leaf count for a group row (default `data.childCount`) |
| `isServerSideGroupOpenByDefault({ data, rowNode, route })` | Open groups as they load |
| `getRowId({ data, parentKeys, level })` | Stable row ids; `parentKeys` is the group path |
| `api.refreshServerSide({ route?, purge? })` | Reload. Without `purge` the old rows stay on screen until the new ones arrive. `route: ['EMEA']` limits it to one group and its children |
| `api.setServerSideDatasource(ds)` | Switch datasource |
| `api.getCacheBlockState()` | Every block cache and its state, for diagnostics |
| `api.expandAll()` / `collapseAll()` | Open or close every loaded group |

Changing the sort, filter or grouping reloads from the server. Which groups are open is kept across
reloads (and cleared when the grouping changes). Up to two requests run at once; responses that
arrive after a reload are ignored.

## Trying it without a server

`createMemoryServerSideDatasource(rows, { latencyMs })` (from `@aurum-grid/enterprise`) answers the same requests from an in-memory
array — grouping, sorting, filtering and aggregating like a server would. Use it for prototypes,
tests and demos.

The large-data page on the website (`#/big-data`) runs 1,000,000 or 2,000,000 generated cases through the
server-side model, with a benchmark you can run in the browser — see [benchmarks.md](benchmarks.md).

## Not supported yet

Server-side pivoting, server-side tree data (`isServerSideGroup`), `applyServerSideTransaction`, and
the viewport row model.
