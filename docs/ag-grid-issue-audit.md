# AG Grid issue audit

We took the most-discussed and most-upvoted issues from AG Grid's public GitHub tracker
(`api.github.com/search/issues?q=repo:ag-grid/ag-grid`, sorted by comments and by reactions, plus
searches for *accessibility*, *memory leak* and *editor*) and turned each one that applies to
Aurum Grid into an automated test.

Tests:

- `packages/core/test/ag-grid-issues.test.ts` (27 unit tests)
- `e2e/ag-grid-issues.spec.ts` (8 tests in a real Chromium browser, using the published bundle)
- `packages/core/test/custom-editors.test.ts` (13 editor tests)

Run them with `pnpm test` and `pnpm e2e`.

**Result column:**

- **Fixed in 0.5** means the test failed on 0.4.0 and the code was changed.
- **Passed** means Aurum Grid already behaved correctly.
- **Not applicable** means the issue is about something Aurum Grid doesn't have, for example Angular 1.

## Results

| AG Grid issue | What users reported | Result |
|---|---|---|
| #9556 *Do you hate your users?* (most upvoted ever) | Constant breaking changes between versions | **New guard:** the test suite fails if a public export or grid API method disappears. See the stability policy below |
| #46 | Header checkbox to select / unselect all rows | Passed (selects filtered rows; mixed state shown) |
| #369 | Multiple row selection using Shift | Passed |
| #2224 | Preventing row selection | Passed (`isRowSelectable`, also respected by Select all) |
| #8813 | Row selection checkboxes rendered after pinned columns | Passed |
| #2889 | Column IDs incorrect after dynamic columnDefs update | Passed |
| #1564 | Save / restore group expand state | Passed (`getState().expandedGroupIds`) |
| #1785 | Initial table state in grid properties | **Fixed in 0.5:** new `initialState` option |
| #5370 | State mixed up with several grids on a page | Passed |
| #2320 | Allow custom attributes in colDef without console messages | Passed |
| #45, #1791 | Totaliser / total footer row | **Fixed in 0.5:** new `grandTotalRow: 'top' \| 'bottom'`. Our `groupIncludeTotalFooter` option was declared but did nothing; it now works |
| #839 | Highlight searched text | **Fixed in 0.5:** `highlightQuickFilterMatches` |
| #87 | Allow browser text selection for copy / paste | **Fixed in 0.5:** `enableCellTextSelection` |
| #415, #3225 | Show content on hover; configurable tooltip delay | **Fixed in 0.5:** `tooltipField`, `tooltipValueGetter`, `tooltipShowDelay`, `tooltipHideDelay`, `tooltipShowMode: 'whenTruncated'`. Tooltips also appear on keyboard focus |
| #6271 | Screen readers don't announce search results | Passed ("N rows match" is announced) |
| #11861 | Hidden ARIA container makes the page taller | Passed (live region is visually hidden) |
| #12547 | Accessibility: keyboard trap | Passed with `tabNavigation: 'leave'` (browser test: Tab in, Tab out, Shift+Tab back). The default follows AG Grid: Tab moves cell by cell and leaves after the last cell. |
| #2667, #4114 | Buttons inside cells not usable with the keyboard | **Fixed in 0.5:** Enter moves into the cell's buttons, Tab cycles them, Escape returns. In-cell buttons are no longer Tab stops |
| #2634 | Horizontal scrolling only works over rows, not the header | Passed (browser test) |
| #1173, #1293 | Grid in a hidden tab has zero height / wrong column widths | Passed (browser test) |
| #6562, #2588 | "ResizeObserver loop limit exceeded" errors | Passed (browser test, repeated resizing, zero console errors) |
| #8587, #1956, #3762 | Memory leaks; listeners not removed | Passed (destroy() removes every document/window listener, even with a popup open) |
| #13689 | Removing row data leaves detached DOM elements | Passed |
| #2030 | Errors when calling the API after destroy | Passed |
| #2275 | Infinite model sends two requests on start-up | Passed (one request) |
| #2167 | valueGetter called with undefined data while loading | Passed |
| #2750 | Reloading the datasource loses filters and sort | Passed |
| #1228, #1372 | Select editor with keys and labels | **Fixed in 0.5:** `refData` and `{ value, label }` options for select, richSelect and multiSelect |
| #3193, #1671 | Combo box / multi-select inside a cell | **Fixed in 0.5:** built-in `richSelect` (searchable) and `multiSelect` |
| #903 | Conflict between editable cell and custom renderer | Passed |
| #4926 | `key` param of editor params doesn't work | **Fixed in 0.5:** `eventKey` passed to custom editors |
| #15781 | Repeated startEditingCell drops cellEditorSelector params | Passed (new `cellEditorSelector`) |
| #6744 | "Cannot use import statement outside a module" | **Fixed in 0.5:** `aurum-grid` now has a CommonJS build (`require('aurum-grid')`) as well as ESM |
| #1459, #13273 | Bundle too large / can't be split | Measured: the complete CDN bundle (grid, enterprise, charts, AI, Gantt, dashboards) is 121 KB gzipped. Scoped `@aurum-grid/*` packages allow importing only what you use |
| #3535, #4820, #690, #1234 | Blazor, Angular Ivy, Aurelia, AngularJS | Blazor, Aurelia and AngularJS: not applicable. Angular (20–22) is supported by `@aurum-grid/angular`, compiled in partial-Ivy mode so it isn't affected by the View Engine/Ivy migration issues |
| #610 | Right-to-left languages | **Not yet supported.** On the roadmap (needed for Arabic and Hebrew markets) |
| #2361 | Multi-line header cells with auto height | **Not yet supported.** On the roadmap |
| #13425, #15505, #14373 | Scrollbar clipped at zoom / focus ring overlap / Firefox overlay scrollbar | Not tested automatically (needs visual testing across browsers) |

## API stability policy (our answer to #9556)

- **Semantic versioning.** Removing or renaming a public export, grid option or API method only happens in a major version.
- **Enforced in code.** The "API stability" test in `ag-grid-issues.test.ts` lists the public exports and grid methods. Removing one fails CI.
- **Deprecations, not breakage.** Old options keep working with a `@deprecated` note for at least one major version. For example, `groupIncludeTotalFooter` still works and maps to `grandTotalRow: 'bottom'`.
- **Themes.** Theme tokens and CSS class names are part of the public API under the same rules.
