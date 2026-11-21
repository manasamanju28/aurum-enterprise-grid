# AG Grid parity: known limits inside supported features

`docs/ag-grid-parity.md` checks names: every grid option, column property, API method, row node member,
column member and event. This page lists the places where a supported name does not yet do everything
AG Grid 36.3 does. It is updated with each parity batch.

**There are no known limits.** The last ones were closed in 0.8:

- **PDF text in complex scripts** (Devanagari, Kannada, Tamil, Telugu, Bengali, Thai and others): shaped with
  HarfBuzz once `enablePdfShaping({ harfbuzz })` is called (optional `harfbuzzjs` package). Text that mixes
  scripts is drawn in runs, each with a registered font that has its letters; copy and search use ActualText.
- **OpenType fonts with CFF outlines (`.otf`)**: embedded as `FontFile3 /OpenType` (subset when HarfBuzz's
  subsetter is loaded, otherwise whole).
- **Times italic / bold italic widths**: exact Adobe metrics for every WinAnsi character (codes 32–255) in all
  standard fonts.
- **Excel column outlines**: nested column groups give nested outline levels (`outlineLevelCol`).
- **`getChartImageDataURL` PNG / JPEG**: drawn synchronously onto a canvas; ready the moment it is asked for.
- **Managed row dragging with `getDataPath`**: works without `setDataPath` when the path comes from an array
  field or a delimited string (`d => d.path`, `d => d.path.split('/')`, one level down too); `setDataPath`
  remains for paths built any other way.

Notes:

- PDF shaping runs HarfBuzz as WebAssembly: under a Content-Security-Policy add `'wasm-unsafe-eval'` to
  `script-src`. Nothing else in Aurum Grid needs it.
