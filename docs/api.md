# API reference (summary)

The full typed surface is `GridApi` in `packages/core/src/api.ts`; names follow AG Grid where an equivalent exists.

**Options (selection):** `columnDefs`, `defaultColDef`, `rowData`, `getRowId`, `rowModelType` (`clientSide` | `infinite` | `serverSide` | `viewport`),
`datasource`, `rowSelection`, `enableClickSelection` (default: off when checkboxes are used, so clicks don't clear ticks), `suppressRowClickSelection`, `rowMultiSelectWithClick`, `rowHeight`, `getRowHeight`, `headerHeight`, `quickFilterText`, `isExternalFilterPresent`/`doesExternalFilterPass`,
`pagination`, `paginationPageSize`, `treeData` + `getDataPath`, `groupDefaultExpanded`, `autoGroupColumnDef`, `rowGroupPanelShow`,
`masterDetail` + `detailCellRenderer`, `rowDragManaged`, `undoRedoCellEditing`, `batchEditing`, `enableCellChangeFlash`,
`suppressRowVirtualisation`, `suppressColumnVirtualisation`, `theme`, `statusBar`, `zebraRows`, `domLayout`, `licenseKey`, `editType` (`cell|fullRow`), `singleClickEdit`,
`initialState`, `grandTotalRow` (`top|bottom`), `enableCellTextSelection`, `suppressClipboardPaste`, `processCellForClipboard`, `processCellFromClipboard`, `enableCellSpan`, `enableRtl`, `enableFillHandle`, `highlightQuickFilterMatches`, `tooltipShowDelay`, `tooltipHideDelay`, `tooltipShowMode` (`standard|whenTruncated`), `autoSizeStrategy` (`{ type: 'fitGridWidth', defaultMinWidth? }`), `enableCharts` (with `IntegratedChartsModule`), and `on<Event>` callbacks.

**ColDef:** `field`, `colId`, `headerName`, `width`/`minWidth`/`maxWidth`/`flex`, `hide`, `pinned`, `sortable`, `comparator`,
`filter` (`text|number|date|set|boolean`), `floatingFilter`, `editable`, `cellEditor` (`text|number|date|select|richSelect|multiSelect|checkbox|largeText`, or a custom editor class / factory — see [editing](editing.md)),
`cellEditorParams` (object or function of the row), `cellEditorSelector`, `cellEditorPopup`, `cellEditorPopupPosition`, `refData`, `tooltipField`, `tooltipValueGetter`, `mask` (`full|last4|email|initials|pan|fn`),
`validator`, `valueGetter` (function or expression string), `formula`, `valueFormatter`, `valueSetter`, `valueParser`,
`cellRenderer`, `cellClass`, `cellClassRules`, `cellStyle`, `aggFunc`, `rowGroup`, `enableRowGroup`, `checkboxSelection`,
`headerCheckboxSelection`, `rowDrag`, `lockPosition`, `suppressSizeToFit`. Column groups: `{ headerName, children: [...] }`.

**Methods by area**
- Lifecycle/options: `getGridOption`, `setGridOption`, `updateGridOptions`, `addEventListener`, `destroy`.
- Columns: `setColumnDefs`, `getColumns`, `setColumnsVisible`, `setColumnsPinned`, `setColumnWidths`, `moveColumns`, `autoSizeColumns`, `sizeColumnsToFit`, `getColumnState`, `applyColumnState`, `resetColumnState`.
- Rows: `setRowData`, `applyTransaction`, `applyTransactionAsync`, `getRowNode`, `forEachNode*`, `getDisplayedRowAtIndex`, `refreshCells`, `redrawRows`, `resetRowHeights`.
- Selection: `selectAll`, `selectAllFiltered`, `deselectAll`, `setNodesSelected`, `getSelectedNodes/Rows`.
- Sort/filter: `getSortModel`, `setSortModel`, `get/setFilterModel`, `setColumnFilterModel`, `setQuickFilter`, `addFilterHook`.
- Grouping: `setRowGroupColumns`, `setRowNodeExpanded`, `expandAll`, `collapseAll`.
- Editing: `startEditingCell`, `startEditingRow`, `saveRowEdit`, `cancelRowEdit`, `isRowEditing`, `getEditingRow`, `stopEditing`, `setCellValue`, `undoCellEditing`, `redoCellEditing`, `getPendingEdits`, `commitPendingEdits`, `cancelPendingEdits`.
- Navigation: `setFocusedCell`, `getFocusedCell`, `ensureIndexVisible`, `ensureColumnVisible`, `getRenderedRange`.
- Pagination: `paginationGoTo*`, `setPaginationPageSize`.
- Export/clipboard: `getDataAsCsv`, `exportDataAsCsv`, `getDataAsJson`, `getDataAsXml`, `copyToClipboard`, `copySelectedRowsToClipboard`, `copyFocusedCellToClipboard`, `pasteFromText`, `setCellValues`. Clipboard text uses the Excel / Google Sheets format, so multi-line cells survive a round trip; pasting one value into a cell range fills the range.
- Infinite: `setDatasource`, `refreshInfiniteCache`, `purgeInfiniteCache`.
- Theme/state: `setTheme`, `getTheme`, `getState`, `setState`, `setViewMode` (`grid|compact|comfortable`), `getAuditLog`, `announce`.

**Row nodes** (as in AG Grid): `node.setSelected(value, clearSelection?)`, `node.isSelected()`, `node.setDataValue(colKey, value)`,
`node.setData(data)` / `node.updateData(data)`, `node.setExpanded(open)`, `node.isExpandable()`, plus `id`, `data`, `rowIndex`, `level`, `group`,
`expanded`, `parent`, `allLeafChildren`, `childrenAfterFilter`, `aggData`.

**Events:** `gridReady`, `modelUpdated`, `rowDataUpdated`, `selectionChanged`, `cellValueChanged`, `cellEditRejected`,
`sortChanged`, `filterChanged`, `columnResized/Moved/Visible/Pinned`, `rowGroupOpened`, `rowDragMove/End/Cancel`,
`cellClicked`, `cellFocused`, `paginationChanged`, `bodyScroll`, `themeChanged`, `pendingEditsChanged`, `loadError`, `gridPreDestroyed`.
`addEventListener('*', fn)` receives all of them.

**Charts on the right-click menu** (`@aurum-grid/charts`): `enableChartMenu(grid, options?)` adds "Chart N selected rows" (or "Chart range" / "Chart rows in view") with every chart type; it returns a function that removes it. Or register `IntegratedChartsModule` once and set `enableCharts: true` per grid. `chartMenuItems(grid, open)` builds the submenu if you assemble your own menu.

**Frameworks:** `@aurum-grid/react` (`<AurumGrid>`, `reactCellRenderer`, `reactCellEditor`), `@aurum-grid/angular` (`<aurum-grid-angular>`, `angularCellRenderer`, `angularCellEditor`; Angular 20–22), `@aurum-grid/vue` (`<AurumGrid :options>`, `vueCellRenderer`, `vueCellEditor`), `@aurum-grid/vanilla` (`defineAurumGridElement()` → `<aurum-grid>`).
