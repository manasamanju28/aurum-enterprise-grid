# API reference (summary)

The full typed surface is `GridApi` in `packages/core/src/api.ts`; names follow AG Grid where an equivalent exists.

**Options (selection):** `columnDefs`, `defaultColDef`, `rowData`, `getRowId`, `rowModelType` (`clientSide` | `infinite` | `serverSide` | `viewport`),
`datasource`, `rowSelection`, `enableClickSelection` (default: off when checkboxes are used, so clicks don't clear ticks), `suppressRowClickSelection`, `rowMultiSelectWithClick`, `rowHeight`, `getRowHeight`, `headerHeight`, `quickFilterText`, `isExternalFilterPresent`/`doesExternalFilterPass`,
`pagination`, `paginationPageSize`, `treeData` + `getDataPath`, `groupDefaultExpanded`, `autoGroupColumnDef`, `rowGroupPanelShow`,
`masterDetail` + `detailCellRenderer`, `rowDragManaged`, `undoRedoCellEditing`, `batchEditing`, `enableCellChangeFlash`,
`suppressRowVirtualisation`, `suppressColumnVirtualisation`, `theme`, `statusBar`, `zebraRows`, `domLayout`, `licenseKey`, `editType` (`cell|fullRow`), `singleClickEdit`,
`initialState`, `grandTotalRow` (`top|bottom`), `groupTotalRow` (`bottom` subtotals), `groupDisplayType` (`singleColumn|multipleColumns|groupRows`), `groupHideOpenParents`, `rowDragRegroup`, `enableCellTextSelection`, `suppressClipboardPaste`, `processCellForClipboard`, `processCellFromClipboard`, `enableCellSpan`, `enableRtl`, `enableFillHandle`, `highlightQuickFilterMatches`, `tooltipShowDelay`, `tooltipHideDelay`, `tooltipShowMode` (`standard|whenTruncated`), `autoSizeStrategy` (`{ type: 'fitGridWidth', defaultMinWidth? }`), `enableCharts` (with `IntegratedChartsModule`), and `on<Event>` callbacks.
Layout: `rowNumbers` (`true` or `{ headerName, width, enableRowResizer }`), `isFullWidthRow` + `fullWidthCellRenderer`, `pinnedTopRowData`, `pinnedBottomRowData`, `enableRowPinning` (`true|'top'|'bottom'`) + `isRowPinnable`.
Components: `loadingOverlayComponent`, `noRowsOverlayComponent` (+ `…Params`), `statusBar: { statusPanels: [{ statusPanel, statusPanelParams, align }] }`.
Text: `localeText`, `getLocaleText` (packs: `LOCALE_EN`, `LOCALE_DE`, `LOCALE_FR`, `LOCALE_ES`).
Newer features: `findSearchValue`, `findBar`, `quickAccessToolbar` (`true` or `{ items }`), `cellNotes` (`true` or `{ readOnly, author }`), `cellFormulas`, `enableCalculatedColumns`, `columnSelection`, `autoGenerateColumnDefs` (default on when `columnDefs` is missing).
Themes: `theme` takes a name, tokens, or a theme object (`themeLight.withParams({ accentColor, headerBackgroundColor, spacing… })`, `createTheme()`; `themeQuartz` / `themeAlpine` / `themeBalham` are our nearest looks).

**ColDef:** `field`, `colId`, `headerName`, `width`/`minWidth`/`maxWidth`/`flex`, `hide`, `pinned`, `sortable`, `comparator`,
`filter` (`text|number|date|set|boolean`), `floatingFilter`, `editable`, `cellEditor` (`text|number|date|select|richSelect|multiSelect|checkbox|largeText`, or a custom editor class / factory — see [editing](editing.md)),
`cellEditorParams` (object or function of the row), `cellEditorSelector`, `cellEditorPopup`, `cellEditorPopupPosition`, `refData`, `tooltipField`, `tooltipValueGetter`, `mask` (`full|last4|email|initials|pan|fn`),
`validator`, `valueGetter` (function or expression string), `formula`, `valueFormatter`, `valueSetter`, `valueParser`,
`cellRenderer`, `cellClass`, `cellClassRules`, `cellStyle`, `aggFunc`, `rowGroup`, `enableRowGroup`, `checkboxSelection`,
`headerCheckboxSelection`, `rowDrag`, `lockPosition`, `suppressSizeToFit`. Column groups: `{ headerName, children: [...] }`.
Also: `wrapText`, `autoHeight`, `wrapHeaderText`, `autoHeaderHeight`, `colSpan`, `cellRendererSelector`, `cellRendererParams`, `editableHeader`,
`headerComponent`, `floatingFilterComponent`, `tooltipComponent` (+ `…Params`), `filter: 'multi'` (`filterParams.filters`) or your own `IFilter` component,
`filterParams.dateRanges` / `suppressDateRanges`, `sortAbsolute`, `groupInterval` (`year|quarter|month|week|day|hour` or a function), `groupRowEditable` + `groupRowValueSetter`, `showValuesAs` (`percentOfGrandTotal|percentOfParentTotal|percentOfRowTotal`).

**Custom components** are AG Grid style: a class with `init(params)`, `getGui()`, optional `refresh(params)` and `destroy()`, or a function returning an element (or `{ element, destroy }`). Filters implement `isFilterActive`, `doesFilterPass`, `getModel`, `setModel` (and may call `params.filterChangedCallback()`). React: `reactComponent`, `reactFilter`; Vue: `vueComponent`, `vueFilter`; Angular: `angularComponent`, `angularFilter`.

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
- Theme/state: `setTheme`, `getTheme`, `getState`, `setState`, `setViewMode` (`grid|compact|comfortable`), `getAuditLog`, `announce`. Grid state also keeps pinned rows, cell notes and selected columns.
- Pinned rows: `getPinnedTopRowCount`, `getPinnedBottomRowCount`, `getPinnedTopRow`, `getPinnedBottomRow`, `setRowPinned(node, 'top'|'bottom'|null)`, `isRowPinned`.
- Row heights: `node.setRowHeight(px)`, `onRowHeightChanged`, `resetRowHeights`.
- Find: `findNext`, `findPrevious`, `findGoTo(n)`, `findClearActive`, `findGetTotalMatches`, `findGetActiveMatch`, `openFindBar`, `closeFindBar`.
- Notes: `setCellNote(rowId, colId, text|null)`, `getCellNote`, `getCellNotes`, `showCellNoteEditor`.
- Formulas: `isFormulaCell`, `getCellFormula`, `getCellAddress`, `addCalculatedColumn`, `updateCalculatedColumn`, `removeCalculatedColumn`, `showCalculatedColumnEditor`.
- Columns: `setColumnsSelected`, `getSelectedColumns`, `clearColumnSelection`, `setColumnShowValuesAs`, `startHeaderEdit`, `getColumnFilterInstance`, `isColumnFilterActive`.
- Overlays: `showLoadingOverlay`, `showNoRowsOverlay`, `hideOverlay`. Text: `t(key, default, vars)`.

**Row nodes** (as in AG Grid): `node.setSelected(value, clearSelection?)`, `node.isSelected()`, `node.setDataValue(colKey, value)`,
`node.setData(data)` / `node.updateData(data)`, `node.setExpanded(open)`, `node.isExpandable()`, plus `id`, `data`, `rowIndex`, `level`, `group`,
`expanded`, `parent`, `allLeafChildren`, `childrenAfterFilter`, `aggData`.

**Events:** `gridReady`, `modelUpdated`, `rowDataUpdated`, `selectionChanged`, `cellValueChanged`, `cellEditRejected`,
`sortChanged`, `filterChanged`, `columnResized/Moved/Visible/Pinned`, `rowGroupOpened`, `rowDragMove/End/Cancel`,
`cellClicked`, `cellFocused`, `paginationChanged`, `bodyScroll`, `themeChanged`, `pendingEditsChanged`, `loadError`, `gridPreDestroyed`,
`columnHeaderNameChanged`, `pinnedRowDataChanged`, `rowHeightChanged`, `findChanged`, `cellNoteChanged`, `columnSelectionChanged`, `columnValueChanged`.
`addEventListener('*', fn)` receives all of them.

**Charts on the right-click menu** (`@aurum-grid/charts`): `enableChartMenu(grid, options?)` adds "Chart N selected rows" (or "Chart range" / "Chart rows in view") with every chart type; it returns a function that removes it. Or register `IntegratedChartsModule` once and set `enableCharts: true` per grid. `chartMenuItems(grid, open)` builds the submenu if you assemble your own menu.

**Frameworks:** `@aurum-grid/react` (`<AurumGrid>`, `reactCellRenderer`, `reactCellEditor`, `reactComponent`, `reactFilter`), `@aurum-grid/angular` (`<aurum-grid-angular>`, `angularCellRenderer`, `angularCellEditor`, `angularComponent`, `angularFilter`; Angular 20–22), `@aurum-grid/vue` (`<AurumGrid :options>`, `vueCellRenderer`, `vueCellEditor`, `vueComponent`, `vueFilter`), `@aurum-grid/vanilla` (`defineAurumGridElement()` → `<aurum-grid>`).
