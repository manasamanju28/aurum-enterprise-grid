# AG Grid parity: known limits inside supported features

`docs/ag-grid-parity.md` checks names: every grid option, column property, API method, row node member,
column member and event. This page lists the places where a supported name does not yet do everything
AG Grid 36.3 does. It is updated with each parity batch.

## Export

- **PDF (`getDataAsPdf`, `exportDataAsPdf`)**
  - The PDF uses the PDF standard fonts (Helvetica, Times, Courier) with WinAnsi text. Characters outside that set are written as `?`.
  - Custom TrueType fonts (`fonts`) are not supported yet.
  - Images (`addImageToCell`, images in headers and footers) are not supported yet.
  - Text shaping by `language` / `direction` is not supported yet. `direction: 'rtl'` reverses the column order only.
  - Times widths are approximated from Helvetica, so text in Times can be cut a little early or late.
- **Excel**
  - `addImageToCell` is not supported yet.
  - Column outlines come from `columnGroupShow: 'open'` only.
- **`exportedRows: 'all'` with row grouping or tree data** exports the rows that pass the filters (grouped). Without grouping it exports every row, as AG Grid does.

## Integrated charts

- **`getChartImageDataURL`** returns SVG straight away (`fileFormat: 'image/svg+xml'`). For PNG / JPEG it returns the PNG the chart drew in the background after its last change, or `undefined` until that is ready. `downloadChart` always waits for the image.
- **`suppressChartRanges`** has no effect: the grid does not highlight a chart's cell range.
- **`seriesChartTypes`** and **`switchCategorySeries`** are not supported yet. Combination charts (`columnLineCombo`, `areaColumnCombo`, `customCombo`) are drawn as column charts.
- **`chartThemeOverrides`** uses the title text, the legend and data labels. Other overrides are not applied yet.
- **`customChartThemes`** uses the palette fills (or the base theme's colours).
- **`aggFunc`** in chart params takes `'sum' | 'avg' | 'count' | 'min' | 'max'`. A function is not supported yet.

## Filtering

- **`findOptions.searchDetail`** counts matches in detail grids. Next / Previous do not step into detail grids yet.

## Groups and tree data

- **Managed row dragging with tree data** works with `treeDataParentIdField` and `treeDataChildrenField`. It does not work with `getDataPath`.
