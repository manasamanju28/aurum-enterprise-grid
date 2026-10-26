# Enterprise modules (opt-in)

```ts
import { registerEnterprise, RangeSelectionModule, ExcelExportModule } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';
registerEnterprise();                        // all modules
// or ModuleRegistry.register(RangeSelectionModule, ExcelExportModule)
```

| Module | API added to the grid |
| --- | --- |
| RangeSelection | `getCellRanges`, `addCellRange`, `clearRangeSelection`, `getRangeAggregates` (Sum/Avg/Count/Min/Max in the status bar), Ctrl+C copies the range |
| ExcelExport | `exportDataAsExcel`, `getDataAsExcel`, `importExcel(file)`, `exportDataAsPdf` (browser print dialog) |
| AdvancedFilter | `setAdvancedFilterModel`, `getAdvancedFilterExpression`, `showAdvancedFilterBuilder(anchor)` |
| Pivot | `setPivotMode(on, { rows, columns, values, totals })`, `computePivot()` pure helper |
| SideBar | option `sideBar`; `openToolPanel('columns'|'filters')`, `closeToolPanel` |
| ContextMenu | Excel/PDF/chart/expand/undo items in the right-click menu |
| SavedViews | `saveView`, `listViews`, `applyView`, `deleteView` (options `gridKey`, `viewStorage`) |

Helpers: `createStreamBuffer(grid)` (batched upserts), `connectWebSocketStream(grid, 'wss://…')`,
`createServerSideDatasource(fetcher)` (server sorting/filtering with abort + timeout).
