# Charts & dashboards

`createChart(el, { type, data, categoryKey, series })` — types: column, bar, stacked column/bar, line, area, combo, pie,
donut, scatter, bubble, histogram, heatmap, waterfall, funnel, gauge, radar, treemap, sunburst, sankey (and more: see
`CHART_TYPES`). Charts have tooltips, a togglable
legend, an accessible hidden data table, keyboard-focusable points when `onPointClick` is set, and `selectedCategory`
for cross-filter highlighting. `createChartToolbar` renders the aligned **Chart: [type]** toolbar.

**Sankey** (`type: 'sankey'`): one row per flow, `categoryKey` is the source, `targetKey` the destination and the
first series the size. Flows between the same pair are summed; a flow that would close a loop is dropped (so the
chart always reads left to right). Without `targetKey`, each category flows into each series.

```ts
createChart(el, { type: 'sankey', data: flows, categoryKey: 'from', targetKey: 'to', series: [{ key: 'amount' }] });
```

`createGridChart(grid, el, { categoryColId, valueColIds, source: 'filtered' | 'selection' })` stays in sync with the grid.

`@aurum-grid/dashboard`: `compact`, `moveItem`, `resizeItem`, `addItem`, `stackLayout` (12-column deterministic layout),
`runQuery` (filter/group/aggregate/sort/limit), `formatKpi` + `kpiDelta`, `CrossFilterState` (toggle/remove/clear/apply,
with source-widget exclusion), `serializeDashboard`/`parseDashboard` (validated).


## Integrated chart window

```ts
import { openIntegratedChart } from '@aurum-grid/charts';

createGrid(el, {
  rowSelection: 'multiple',
  // Adds "Chart …" to the right-click menu, with a submenu of chart types.
  onChartRequest: ({ api, chartType }) => openIntegratedChart(api, { chartType }),
});
```

The window opens over the grid. It charts the cell range if there is one, else the selected rows, else the rows in view. It stays linked to the grid as you change the selection, filters or values.

The arrow on its right edge shows or hides the settings panel:
- **Chart:** all 29 chart types.
- **Set up:** category, series, aggregation and rows.
- **Customize:** title, palette, legend, labels, trend, forecast and highlights.

Options: `chartType`, `categoryColId`, `valueColIds`, `agg`, `source`, `linked`, `panelOpen`, `valueFormat`, `download`, `onClose`.
