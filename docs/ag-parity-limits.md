# AG Grid parity: known limits inside supported features

`docs/ag-grid-parity.md` checks names: every grid option, column property, API method, row node member,
column member and event. This page lists the places where a supported name does not yet do everything
AG Grid 36.3 does. It is updated with each parity batch.

## Export

- **PDF (`getDataAsPdf`, `exportDataAsPdf`)**
  - Your own TrueType fonts (`fonts`) are embedded as a subset, so a PDF carries only the letters it uses. Text in any script the font covers works, with copy and search.
  - Arabic letters are joined (initial, medial, final and lam-alef forms), and right-to-left text is put in reading order.
  - Scripts that need full OpenType shaping (for example Devanagari, Kannada, Tamil and Thai) are drawn letter by letter, without their ligatures or vowel re-ordering.
  - OpenType fonts with CFF outlines (`.otf`) are not accepted; use a TrueType (`.ttf`) font.
  - Times italic text is measured with the upright Times widths.
- **Excel**
  - Column outlines come from `columnGroupShow: 'open'` only.

## Integrated charts

- **`getChartImageDataURL`** returns SVG straight away (`fileFormat: 'image/svg+xml'`). For PNG / JPEG it returns the image drawn in the background after the chart's last change, or `undefined` for the first moments after the chart opens: browsers can't turn a chart into a PNG instantly. `downloadChart` always waits for the image.

## Groups and tree data

- **Managed row dragging with `getDataPath`** needs the Aurum Grid option `setDataPath`, so the grid can write each moved row's new path into your data. Trees from `treeDataParentIdField` or `treeDataChildrenField` need nothing extra.
