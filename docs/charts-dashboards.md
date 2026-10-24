# Charts & dashboards

`createChart(el, { type, data, categoryKey, series })` — types: column, bar, stacked column/bar, line, area, combo, pie,
donut, scatter, bubble, histogram, heatmap, waterfall, funnel, gauge, radar, treemap. Charts have tooltips, a togglable
legend, an accessible hidden data table, keyboard-focusable points when `onPointClick` is set, and `selectedCategory`
for cross-filter highlighting. `createChartToolbar` renders the aligned **Chart: [type]** toolbar.

`createGridChart(grid, el, { categoryColId, valueColIds, source: 'filtered' | 'selection' })` stays in sync with the grid.

`@a-grid/dashboard`: `compact`, `moveItem`, `resizeItem`, `addItem`, `stackLayout` (12-column deterministic layout),
`runQuery` (filter/group/aggregate/sort/limit), `formatKpi` + `kpiDelta`, `CrossFilterState` (toggle/remove/clear/apply,
with source-widget exclusion), `serializeDashboard`/`parseDashboard` (validated).
