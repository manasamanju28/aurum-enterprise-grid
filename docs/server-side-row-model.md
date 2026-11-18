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
| `pivotCols`, `pivotMode` | Pivot columns and whether the grid's `pivotMode` option is on (see [Pivoting](#pivoting)) |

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

## Tree data

For hierarchies of unknown depth (folders, org charts, bills of materials), set `treeData: true` and
tell the grid which rows have children. Each folder is fetched when it is opened; `groupKeys` is the
path to it and `rowGroupCols` is empty.

```ts
createGrid(el, {
  rowModelType: 'serverSide',
  treeData: true,
  isServerSideGroup: (data) => data.isFolder,
  getServerSideGroupKey: (data) => data.id,
  getRowId: ({ data, parentKeys = [] }) => [...parentKeys, data.id].join('/'),
  autoGroupColumnDef: { headerName: 'Name', field: 'name' },
  serverSideDatasource: {
    getRows: async ({ request, success }) => {
      const rows = await api.children(request.groupKeys); // [] = top level
      success({ rowData: rows, rowCount: rows.length });
    },
  },
});
```

## Pivoting

Set the `pivotMode` option and mark columns with `pivot: true`. The request then carries
`pivotMode: true` and `pivotCols`. Return one row per group with a field per pivot combination
and value column, joined with `serverSidePivotResultFieldSeparator` (default `_`), and list those
fields in `pivotResultFields`:

```ts
// region pivoted, sum of pnl → fields such as "EMEA_pnl", "APAC_pnl"
success({
  rowData: [{ desk: 'FX', EMEA_pnl: 1200, APAC_pnl: -40 }],
  rowCount: 1,
  pivotResultFields: ['EMEA_pnl', 'APAC_pnl'],
});
```

The grid builds nested column groups from the fields (one level per pivot column) and puts the
original columns back when `pivotMode` is turned off. The bottom group level of a pivot can't be
opened, because the server has already aggregated it. `createMemoryServerSideDatasource` from
`@aurum-grid/enterprise` implements this, which is handy for prototypes and tests.

## Transactions

When your server pushes a change (for example over a WebSocket), apply it to the rows already
loaded instead of reloading. Rows are matched with `getRowId`, so it is required.

```ts
const result = grid.applyServerSideTransaction({
  route: ['EMEA'],            // the group the rows belong to; leave out for the top level
  add: [newRow], addIndex: 0, // optional position
  update: [changedRow],
  remove: [{ caseId: 'C-1' }],
});
// result.status: 'Applied' | 'StoreNotFound' (that group isn't loaded) | 'StoreLoading' | 'Cancelled' (isApplyServerSideTransaction)
```

For high-frequency feeds use `grid.applyServerSideTransactionAsync(tx, callback)`: transactions
arriving within `asyncTransactionWaitMillis` (default 50 ms) are applied together in one redraw.
`grid.flushServerSideTransactions()` applies them at once.

Updates change rows in place and flash the cells when `enableCellChangeFlash` is on. Adds and
removes update the loaded rows and the row count; blocks after the first gap in the cache are
dropped and fetched again when scrolled to.

## Viewport row model

A different model for live data: the server knows every row and the grid tells it which rows are
on screen. The server then pushes data for those rows, as often as it changes.

```ts
createGrid(el, {
  rowModelType: 'viewport',
  viewportRowModelPageSize: 10,   // the range is rounded to this
  viewportRowModelBufferSize: 10, // extra rows either side
  viewportDatasource: {
    init({ setRowCount, setRowData }) {
      socket.on('count', setRowCount);
      socket.on('rows', setRowData); // { [rowIndex]: data }
    },
    setViewportRange(first, last) { socket.emit('subscribe', { first, last }); },
    destroy() { socket.close(); },
  },
});
```
