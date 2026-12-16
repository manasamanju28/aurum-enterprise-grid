# Changelog

## 0.9.0 — 2026-12-16

Aurum Grid is now **free and open source**. Every package — including `@aurum-grid/enterprise`, charts,
dashboards, Gantt, AI and the MCP server — is released under the MIT licence.

### Changed
- All packages are MIT licensed. No licence key, no trial, no watermark.
- `registerEnterprise()` simply registers the advanced modules. A `licenseKey` passed to it, or to the grid
  options, is ignored, so 0.8 apps keep working.
- The website's Pricing page is replaced by a Sponsor page (star, sponsor, contribute).

### Removed
- `@aurum-grid/license`, `LicenseManager`, `LicenseModule`, `TRIAL_DAYS`, `needsWatermark` and the grid's
  `setWatermark()` method. If you imported `LicenseManager`, delete those lines.
- The `license:keygen` and `license:issue` scripts.

## 0.8.1 — 2026-12-06

### Added
- Three style themes: neumorphism, liquid glass and claymorphism (`themeNeumorphism`, `themeLiquidGlass`, `themeClaymorphism`). All pass the same WCAG AA contrast audit as the other themes.
- `setStyles()` helper for setting styles under a strict Content Security Policy.

### Fixed
- Column filter and menu popups always open directly below their header, never flip above it, and stay attached while the page scrolls.
- Ctrl/Cmd+C and Ctrl/Cmd+X on a focused cell now copy in Safari and Firefox.
- Library styles no longer use `style.cssText`, which Safari blocks under a strict CSP.

### Security
- The `aurum-grid` package no longer ships the original TypeScript source inside its source maps (`sourcesContent` removed). Line mappings for debugging are unchanged.

### Website
- Filters open from the funnel on each column header (no always-on filter row); updated filtering guide text.
- Buy now opens secure Stripe checkout ($200 per developer per year); contact email added to the footer, Pricing and Security pages.
- `/.well-known/security.txt` for reporting vulnerabilities.
- Liquid Glass showcase; Privacy notice page; fonts are self-hosted instead of loaded from Google.
- AI Options menu takes focus when opened and closes with Escape.

### Tooling
- Strix AI security scans in CI (quick on pull requests, weekly full scan).

## 0.8.0 — 2026-11-22

### Security (see docs/security-review.md, 0.8 review)
- Expression strings in column definitions now use a safe evaluator: no eval or new Function, no access to globals, prototypes or the page. `setExpressionCompiler` opts back in to full JavaScript.
- PDF link annotations only for https, http and mailto.
- Saved state and shared view links are validated field by field before they are applied.
- Comparison and Gantt CSV exports neutralise spreadsheet formulas.
- Colour-rule colours and icon names from saved state are validated.

### Performance
- **Live updates scale to a million rows.** An update-only transaction on a flat list (no grouping, pivot or tree data) now re-filters and re-places just the changed rows instead of filtering and sorting every row. Rows that stay put are left alone, and only rows whose position changed are renumbered. A 50-row update at 100,000 rows: about 70 ms → 7 ms, or 34 ms when sorted by the changing column. In the benchmark, 1,000 updates a second at 100,000 rows: 480 handled → all 1,000, with frames under 30 ms (p95). Results are identical to a full refresh; a randomised test checks every sort and filter combination.
- Header redraws no longer walk every row to count selected and selectable rows.
- `rowData` is patched in place after update-only transactions instead of being rebuilt.

### Fixed
- **Grouping a million rows threw "Maximum call stack size exceeded"** (found by the new benchmark). Large groups, async transactions, pivot totals, duplicate merging, chart selections and row moves no longer spread data-sized arrays into function calls. New `insertAll(array, index, items)` helper.
- The safe expression evaluator also refuses the global object when it is passed in data under another name.
- Large data: `forEachNodeAfterFilter`, column insights, colour rules, the data check and selection updates were quadratic; aggregation, range totals, charts and formulas overflowed the stack above ~120,000 values; PDF export of very long cell text never finished.
- A circular object or an invalid Date in a cell no longer breaks rendering or exports.
- `setDataValue` on a total row no longer throws a misleading error.
- Colour rules keep text readable (4.5:1) when rules combine.
- Website: Get started and Accessibility pages no longer scroll sideways on phones; new Server-side row model and Security checklist docs pages.

### Added
- **Quality and speed page** on the website, built only from measured results in `docs/evidence/`: benchmark at 10k / 100k / 1M rows, a 30-minute live-update soak test, 200 create/destroy cycles, framework versions, test counts, coverage, mutation score and bundle sizes.
- Test tooling: `e2e/benchmark.spec.ts` (`BENCH=1`), `e2e/soak.spec.ts` (`SOAK_MINUTES`), `e2e/visual.spec.ts` (24 screenshots in light, dark and high contrast), `scripts/framework-matrix.mjs` (React 18.2–19, Vue 3.3–3.5, Angular 20–22), `pnpm size` (size budgets in CI), `pnpm mutation` (Stryker), coverage thresholds in `pnpm coverage`.
- CI: Firefox, WebKit (Safari's engine), Edge and mobile Safari jobs; weekly 30-minute soak; weekly framework matrix; OpenSSF Scorecard. (npm provenance stays off while the repository is private.)
- **Colour rules, column insights and data check** (`SmartDataModule`, Enterprise): end users add highlights, data bars, colour scales and icons from the column menu; one click profiles a column (and filters on a value); "Check data" finds blanks, duplicate keys, wrong types, stray spaces and outliers.
- **PDF in any script:** `enablePdfShaping({ harfbuzz })` shapes Devanagari, Kannada, Tamil, Thai and other complex scripts with HarfBuzz (optional `harfbuzzjs`); mixed-script text uses the right font for each run; copy and search via ActualText.
- **PDF `.otf` fonts** (CFF outlines), subset with HarfBuzz when loaded.
- **Core `cellStyle` hook** for modules that style cells inline.

### Changed
- `getChartImageDataURL` returns PNG / JPEG straight away (charts are drawn onto a canvas synchronously).
- Managed tree dragging with `getDataPath` no longer needs `setDataPath` when the path is an array or delimited-string field.
- Exact standard-font widths for every WinAnsi character (Times italic and bold italic included).
- Excel: nested column groups give nested column outline levels.

## Unreleased — AG Grid 36.3 parity

Every public AG Grid 36.3.0 grid option, column property, column group property, API method, row node member, column member and event is now in Aurum Grid. That is 1,119 names, and 0 are missing; see `docs/ag-grid-compatibility.md`. Known limits inside these features are listed in `docs/ag-parity-limits.md`.

### Added (parity batches 1–24)
- **Columns and headers:** column types, groups, Column API, expression strings, header options, auto-size strategies.
- **Rows:** row node members, row dragging (managed and unmanaged, drop zones, multi-row), pinned rows, sticky group rows.
- **Grouping, pivot and tree data:**
  - AG pivot behaviour, subtotals and grand totals;
  - `treeDataParentIdField` / `treeDataChildrenField`;
  - group options such as `groupHideParentOfSingleChild`.
- **Filtering:**
  - AG quick-filter rules;
  - filter handlers and component names;
  - filter buttons;
  - the advanced filter bar and builder.
- **Selection and editing:**
  - the `rowSelection` / `cellSelection` objects;
  - several cell ranges, fill handle, clipboard options;
  - validation, undo / redo events.
- **Server-side row model:** concurrent request limits, block cache, transactions, server-side selection and group-level state.
- **Export:**
  - CSV with AG's params;
  - styled Excel (styles, merges, outlines, tables, page setup, several sheets);
  - a real PDF writer (`getDataAsPdf`).
- **Charts:** range, pivot and cross-filter charts with the full chart API (`getChartModels`, `updateChart`, `restoreChart`, `downloadChart`…).
- **Menus, side bar and status bar:** AG menu item names, tool panels, `showContextMenu`.
- **Toolbar:** `toolbar` with find, quick filter, group and pivot panel items.
- **Formulas:** `formulaDataSource`, `refreshFormulas` and custom formula functions.
- **Find:** find with `searchDetail`, which steps through open detail grids.
- **Keyboard and focus:** keyboard navigation as in AG Grid.
- **Events:** 114 events.

### Added (closing the last gaps)
- **PDF export:**
  - your own TrueType fonts (subset, so a PDF carries only the letters it uses) in any script;
  - Arabic letter joining and right-to-left reading order;
  - JPEG and PNG images (with transparency) in cells, headers and footers (`addImageToCell`).
- **Excel export:**
  - images in cells (`addImageToCell`: size, offset, fit to cell, transparency, rotation, recolour);
  - header and footer pictures (`&[Picture]`).
- **Integrated charts:**
  - combination charts (`columnLineCombo`, `areaColumnCombo`, `customCombo` with `seriesChartTypes`), including per-series types and axes in the chart panel;
  - `switchCategorySeries` and `aggFunc` functions;
  - full `chartThemeOverrides` and custom chart theme overrides;
  - chart ranges highlighted in the grid (`suppressChartRanges` to turn off).
- **Theming API:**
  - `withPart`, `withoutPart`, `createPart`;
  - the AG colour schemes (`colorSchemeDark`, `colorSchemeDarkBlue`, `colorSchemeDarkWarm`, `colorSchemeLightWarm`, `colorSchemeLightCold`, `colorSchemeVariable`);
  - icon sets and `iconOverrides`;
  - input, tab, button and checkbox style parts.
- **Built-in renderer names:** `agSparklineCellRenderer` (line, area, bar; `SparklinesModule`), `agAnimateShowChangeCellRenderer`, `agAnimateSlideCellRenderer`.
- **`exportedRows: 'all'`** with row grouping or tree data now includes filtered-out rows.
- **Tree data:** managed dragging with `getDataPath` (with the new `setDataPath` option). Parent rows can be dragged too.

### Added (Aurum Grid extras)
- **Explain this number:** right-click a total, pivot cell or formula to see how it was worked out.
- **Compare with a snapshot:** reconcile the grid against earlier data.

### Changed
- **Integrated charts:** chart models report AG Grid's chart type names (`groupedColumn`, `columnLineCombo`, …).
- **Tab:** Tab now moves cell by cell, as in AG Grid. `tabNavigation: 'leave'` keeps the old one-Tab exit.
- **CSV export:** every value is quoted, as in AG Grid. The formula-injection guard stays on; `suppressFormulaEscape` turns it off.
- **Excel export:** `getDataAsExcel` returns a Blob.
- **Server-side transactions:** a transaction status is now `'Applied'`.

## 0.7.0 — 2026-11-15

Every feature on our AG Grid gap list, built into the existing grid. Everything that was there before still works the same way; the unit, timezone and browser suites all pass.

### Added — layout
- **Row numbers** (`rowNumbers`): a column at the start edge (right in RTL) numbering rows across pages; never exported or copied. `rowNumbers: { enableRowResizer: true }` lets users drag a row's bottom edge to change its height (double-click resets it).
- **Row heights:** `node.setRowHeight(px)`, `onRowHeightChanged()`, `resetRowHeights()`, and the `rowHeightChanged` event.
- **`wrapText` / `autoHeight`:** long text wraps and the row grows to fit (heights are measured, and rows below move).
- **`wrapHeaderText` / `autoHeaderHeight`:** header labels wrap and the header row grows.
- **`colSpan`:** a cell can cover the cells to its right (never past its pinned section).
- **Full-width rows:** `isFullWidthRow` + `fullWidthCellRenderer`.
- **Pinned rows:** `pinnedTopRowData`, `pinnedBottomRowData`, `getPinnedTopRow()`…; `enableRowPinning` adds *Pin row to top / bottom* and *Unpin row* to the context menu (`isRowPinnable` to limit it). Pinned rows are kept in grid state.
- **Automatic columns:** with no `columnDefs`, columns, number / date / boolean filters and alignment are inferred from the data (`autoGenerateColumnDefs: false` turns it off).

### Added — components and text
- **Custom components, AG Grid style** (a class with `init` / `getGui` / `refresh` / `destroy`, or a function): `headerComponent`, custom filters (`IFilter`), `floatingFilterComponent`, `tooltipComponent`, `loadingOverlayComponent`, `noRowsOverlayComponent`, `statusBar.statusPanels` (built-in panel names or your own), side-bar tool panels, and `cellRendererSelector`. `cellRendererParams` now reach the renderer.
- **React, Vue and Angular:** `reactComponent` / `reactFilter`, `vueComponent` / `vueFilter`, `angularComponent` / `angularFilter`.
- **Localisation:** every built-in string goes through `localeText` / `getLocaleText`; `LOCALE_EN` lists the keys (generated from the source, checked by a test), with `LOCALE_DE`, `LOCALE_FR` and `LOCALE_ES`.
- **Theme objects:** `createTheme()`, `themeLight.withParams({ accentColor, headerBackgroundColor, spacing… })`, `withScheme('dark')`; `themeQuartz` / `themeAlpine` / `themeBalham` as our nearest looks for code moving from AG Grid.

### Added — filtering, sorting, selection
- **Multi filter** (`filter: 'multi'`): rules and a value list together; a row must pass every part that is set.
- **Date ranges** in the date filter (Today, Last 7 days, This quarter, Year to date…), worked out each time the filter runs; `filterParams.dateRanges` chooses them or adds your own.
- **Absolute sort** (`colDef.sortAbsolute`), **BigInt** values (sorted, aggregated, edited and exported exactly) and **column selection** (`columnSelection`: Ctrl+Space, Alt+click a header, Ctrl+C copies the columns).

### Added — grouping (Enterprise)
- **Subtotals** (`groupTotalRow: 'bottom'`), **one column per group level** (`groupDisplayType: 'multipleColumns'`), **group rows** (`'groupRows'`) and **`groupHideOpenParents`**.
- **Date grouping and pivoting** by year, quarter, month, ISO week, day or hour (`colDef.groupInterval`).
- **Aggregation editing** (`groupRowEditable`): a new total is spread over the group's rows (in proportion for sums), as one undo step; `groupRowValueSetter` for your own rule.
- **Dragging rows between groups** (`rowDragRegroup`) changes the grouped values.
- **Show Values As:** % of grand total, % of parent group, % of row total (column menu or `colDef.showValuesAs`).
- **Server-side grand total row:** return `grandTotalData` with the top-level rows.

### Added — newer features
- **Find:** `findSearchValue`, `findNext()` / `findPrevious()` / `findGoTo()` / `findGetTotalMatches()` / `findGetActiveMatch()`, and an optional find bar (`findBar`, Ctrl+F, F3).
- **Quick access toolbar** (`quickAccessToolbar`): undo, redo, find, clear filters / sort, autosize, export and your own actions.
- **Cell notes** (`cellNotes`): add from the context menu, a corner mark shows them, hover reads them; kept in grid state and the audit log.
- **Column header rename** (`colDef.editableHeader`).
- **Calculated columns** (`enableCalculatedColumns`): add, edit and remove formula columns from the column menu, with a live preview.
- **Cell formulas** (`cellFormulas`): `=price*qty`, `=SUM(D1:D20)`, `IFERROR`, `CONCAT`…; spreadsheet errors (`#REF!`, `#DIV/0!`, `#CYCLE!`, `#NAME?`); a formula editor shows the cell address, the result as you type and suggestions.

### Fixed
- `openFilterPopup()` failed where `CSS.escape` is missing (some test environments and older browsers).
- `setState({ filterModel })` now restores custom filter components too.

### Not in this release
- Sorting in a web worker (see `docs/roadmap.md` for why), editing inside pinned rows, theme parts.

## 0.6.0 — 2026-11-10

A UX review of the whole product, Angular support, and a lower price.

### Fixed
- **Checkbox selection no longer clears itself.** In a multi-select grid with checkboxes, clicking a cell (for example to read it or to chart the ticked rows) cleared every tick except that row. Ticks are now the selection; clicking a cell leaves them alone, as in AG Grid's current versions. Shift+tick adds a range to the rows already ticked. **Behaviour change:** to select by clicking as well, set `enableClickSelection: true`.
- **Right-click "Chart" menu was invisible.** It only appeared if a developer set `onChartRequest`, so most grids never showed it, even though the site told people to right-click. See *Added* for the one-line way to turn it on.
- **Features page:** the Integrated charts example grew to 34,000 px (its grid had no height limit and rendered all 1,000 rows). Examples on phones no longer scroll sideways, and the formula box fits the screen.
- **Feedback button** covered the sidebar navigation (and grids on phones). It is now a slim tab on the right edge.
- **Accessibility:** extending the theme contrast check found 16 failing colour pairs across 6 built-in themes (for example accent text on selected rows, success green on selected rows, the status-bar label and the Gantt "Today" label). Each colour was moved by the smallest amount that passes WCAG AA. Every theme is now audited with axe on every release.
- **Group rows in themes with a dark header** (Bootstrap): the group-row tint mixed in the header colour and fell to 4.27:1 (group count 1.66:1). Group rows now sit between the row and hover colours, and `auditThemeContrast()` checks text on the hover colour too.
- **Website theme picker lost its accessible name below 1,360 px** (its label was `display: none`). The label is now visually hidden instead, and hides from 1,480 px so the navigation's *More* menu stays on screen.
- **Website code snippets:** the Vue and web-component examples didn't match the real APIs (Vue takes an `options` prop; the web component needs `defineAurumGridElement()`).
- **Angular renderers on first render:** cells drawn while the grid was being created showed `#ERROR` (found by the new Angular tests before release).

### Editions — Community (free, MIT) and Enterprise ($200 per developer per year)
- **Aurum Grid Community** — `@aurum-grid/core`, `react`, `angular`, `vue`, `vanilla` and `migrate` are now **MIT-licensed and free**. They have no licence check and never show a watermark.
- **Aurum Grid Enterprise** — `@aurum-grid/enterprise`, `charts`, `gantt`, `dashboard`, `ai`, `mcp`, `license` and `aurum-grid`, under the Enterprise licence with a 30-day trial.
- The row-grouping / aggregation / tree-data engine and the server-side row model moved into `@aurum-grid/enterprise` (`RowGroupingModule`, `ServerSideRowModelModule`). Master/detail, the set filter and bulk update are switched on by `MasterDetailModule`, `SetFilterModule` and `BulkUpdateModule`. `registerEnterprise()` registers all of them; `registerEnterprise({ licenseKey })` also sets the key.
- Asking for an Enterprise feature without Enterprise keeps the grid working without it and logs one console message naming the package. `hasEnterpriseFeature()` and `ENTERPRISE_FEATURES` are exported for apps that want to check.
- **Breaking:** `LicenseManager`, `TRIAL_DAYS` and `LicenseStatus` are no longer exported from `@aurum-grid/core`; import them from `@aurum-grid/enterprise` (or `aurum-grid`). `grid.getLicenseStatus()` is replaced by `LicenseManager.getStatus()`; the grid gains `setWatermark()`. `ServerSideRowModel` and `createMemoryServerSideDatasource` moved to `@aurum-grid/enterprise`. Guide: `docs/editions.md`.

### Added
- **Server-side tree data:** `treeData` with `isServerSideGroup` and `getServerSideGroupKey`; each folder loads from your server when opened, at any depth.
- **Server-side pivoting:** the `pivotMode` option and `pivot: true` columns are sent as `pivotMode` / `pivotCols`; return `pivotResultFields` and the grid builds the column groups, and restores the original columns when pivot mode is turned off. `createMemoryServerSideDatasource` implements it for prototypes.
- **Server-side transactions:** `applyServerSideTransaction({ route, add, addIndex, update, remove })` updates loaded rows without a reload and returns `Success`, `StoreNotFound` or `StoreLoading`; `applyServerSideTransactionAsync` batches a feed into one redraw (`asyncTransactionWaitMillis`, default 50 ms); `flushServerSideTransactions()`.
- **Viewport row model** (`rowModelType: 'viewport'`, Enterprise): the grid tells your server which rows are on screen (`setViewportRange`) and the server pushes data for just those rows. For live prices and monitors.
- **Fill handle** (Enterprise): `enableFillHandle: true` or `cellSelection: { handle: { mode: 'fill' } }`. Drag the selection's corner to continue a series (1, 2 → 3, 4…) or hold Alt to copy; Ctrl+D / Ctrl+R fill down and right. Each value goes through the column's parser, validator and `editable` rule, and the whole fill is one undo step (`grid.setCellValues(changes)` is public for the same purpose).
- **Row spanning** (Community): `enableCellSpan: true` and `colDef.spanRows` (`true` or your own rule). Merged cells carry `aria-rowspan`.
- **Right-to-left layouts** (Community): `enableRtl: true` mirrors columns, pinned sides, scrolling, resizing and arrow keys.
- **One-prompt migration:** `npx @aurum-grid/migrate --write --prompt` rewrites the code and writes `AURUM_MIGRATION_PROMPT.md` for an AI coding assistant: packages to swap, every line left to finish (file and line) and the project's own checks. The MCP server adds `migrate_ag_grid_code` and `ag_grid_migration_prompt`; the compatibility page builds the prompt from a pasted `package.json`. The codemod now converts Angular templates and imports (`ag-grid-angular` → `aurum-grid-angular`) and scans `.html` files.
- **Website:** Features examples for all of the above; the compatibility table marks them supported; a trademark notice in the footer.
- **`@aurum-grid/angular`:** a standalone `<aurum-grid-angular>` component, plus `angularCellRenderer()` and `angularCellEditor()` (forms in a popup, with dependency injection). Supports **Angular 20, 21 and 22**, the versions that still receive security fixes (Angular 19 and earlier have unpatched XSS and token-leak advisories). Built with the Angular 20 toolchain; the published package is tested on 20, 21 and 22. SSR-safe, works with or without zone.js, no third-party runtime dependencies.
- **Right-click charts in one line:** `enableChartMenu(grid)`, or register `IntegratedChartsModule` once and set `enableCharts: true` on any grid.
- **`autoSizeStrategy: { type: 'fitGridWidth' }`:** columns fill the grid's width and follow resizes, never below their minimum width; the user's own column widths win. New `suppressSizeToFit` column option.
- **Website: AI & integrations guides.** *Ask the grid* (runnable), *AI agent with your own model* (runnable, with the code to connect any OpenAI-compatible endpoint) and an *MCP server* guide with settings for AI apps, every option and tool, and a live console running the real server.
- **Website: remembers each visitor's choices.** Theme, every grid's layout (sorting, filters, column widths, order, visibility, pinning, grouping), dismissed tips and the chosen framework tab. **Reset demo settings** in the footer clears them.
- **Website: framework tabs** with checked snippets for React, Angular, Vue and the web component.
- **Server-side row model** (`rowModelType: 'serverSide'`) with the same `getRows({ request, success, fail })` contract as AG Grid. Grouping, sorting, filtering and aggregation run on the server; each group's rows load when it is opened; `refreshServerSide({ route, purge })`, `isServerSideGroupOpenByDefault`, `getChildCount`. Display lookups use a binary search over open groups, so 2,000,000 rows cost the same as 2,000. Server-side tree data, pivoting and transactions are covered below. Guide: `docs/server-side-row-model.md`. `createMemoryServerSideDatasource(rows)` answers the same requests from an array, for prototypes and tests.
- **`api.bulkUpdate({ colId, value, nodes? })`:** set one column on many rows (default: the selected rows). Each value goes through the column's parser, validator and `editable` rule; one undo step; one audit entry per cell; with `batchEditing` the changes wait for four-eyes approval.
- **Shareable saved views:** `exportView(name)` gives a URL-safe token and `importView(token, { apply })` saves it in another browser. Tokens are checked and carry no selection.
- **Sankey chart** (`type: 'sankey'`, `targetKey` for the destination) for ownership and money-flow views: flows are summed, loops are dropped, every band and node is keyboard-reachable when clickable, and a data table of flows is exposed to screen readers.
- **Website: Big data page** (*One million rows, server-side*). 1,000,000 (or 2,000,000) generated customer records on the server-side row model with multi-level grouping, a Sankey of where the value sits, and a benchmark you run in your browser. Numbers from one run are in `docs/benchmarks.md`.
- **Website: AG Grid compatibility page** with a live converter (the same code as `npx @aurum-grid/migrate`), the converted options running in Aurum Grid, and a feature-by-feature table that says what is supported, what has a different API and what isn't built yet.
- **Website: Accessibility page** listing what is tested on every release, what still needs people with screen readers, and what the checks have found and fixed.
- **Governance page:** tick accounts and set Status or Risk score on all of them; with "Require approval" on, they become drafts for the checker.
- **Migration codemod:** renames `agTextColumnFilter` / `agNumberColumnFilter` / `agDateColumnFilter` / `agSetColumnFilter`, rewrites `params.columnApi.x()` to `params.api.x()`, removes the duplicate stylesheet import, and warns on multi filters.

### Changed
- **Price: $200 per developer per year** (was $50). Update the price of your Stripe payment link to match.
- **Website navigation:** *Big data* and *Get started* are in the top bar; *People*, *Import* and *Security* moved to the *More* menu so *More* stays visible at 1440 px.
- **Website: two product videos** — *Aurum Grid Community* and *Aurum Grid Enterprise*, about two minutes each with chapters and a text version — replace the single six-minute tour. The Trades banner links to the Enterprise video.
- **Website: Community preview** — add `?edition=community` to any page to run the site with no Enterprise modules, exactly as `npm install @aurum-grid/core` behaves.
- **Website: Get started** page with a Community track (install, first grid, migration) and an Enterprise onboarding track (trial, buy, add the key, renew), and **Pricing** rebuilt around the two editions with a feature-by-feature comparison. Feature catalog examples that need Enterprise are marked.
- **The website opens in the light Ivory theme.** The dark Aurum theme is one click away and is remembered once chosen.
- `auditThemeContrast()` checks more colour pairs (accent, muted, success, danger and warning text on rows, hover and selection).


## 0.5.2 — 2026-10-31

### Website
- **Product tour video on the website:** a new Product tour page with chapter navigation, shareable chapter links (`#/tour?t=131`) and a text version of every chapter. A **Watch demo** button sits in the header, and a dismissible banner on the Trades page links to the tour.
- **Adding videos:** add an entry in `apps/demo/src/videos.ts`; see `docs/website.md`.

## 0.5.1 — 2026-10-30

Security release from an internal security review. Full report: `docs/security-review.md`. An independent penetration test is still recommended before customer due diligence.

### Fixed
- **Excel import zip-bomb guard** now counts bytes while decompressing, so a file that lies about its size is stopped before it can exhaust browser memory. Workbook XML containing a DTD is refused.
- **AI agent:** tools marked `requiresApproval` are now refused when no `approve` callback is configured. Previously they ran without asking.
- **AI argument validation** (`validateJson`): keys named after built-in object properties (`constructor`, `toString`, `__proto__`) no longer slip past `additionalProperties: false` or satisfy `required`; `NaN` and `Infinity` are rejected.
- **Studio report tools** validate their own arguments, so they're safe outside the agent harness. `validateReport` checks widgets, layout and filters.
- **Calculated-column formulas:** deep nesting now gives a clear `FormulaError` instead of a stack overflow. New `FORMULA_LIMITS`: 4,000 characters, 64 levels of nesting, bounded cache.
- **Field paths** never return inherited methods such as `toString` as cell values.
- **MCP server:** an invalid `--max-rows` no longer disables the row limit.

### Added
- **Agent limits:** `maxToolCallsPerTurn` (8), `maxHistory` (40), `maxAnswerChars` (8,000), and `maxTokens` on `createOpenAIChatAdapter` (1,024).
- **`h()` helper:** checks URLs on more attributes and never sets `srcdoc`.
- **36 seeded fuzz and abuse tests** covering formulas, field paths, exports, CSV/XLSX import, licence keys, AI state, the agent harness and the MCP server.
- **5 browser tests** with script-injection payloads in every rendering surface, and a real-browser zip-bomb test.

### Website and pipeline
- **Content-Security-Policy:** now enforces Trusted Types.
- **Headers:** added `Cross-Origin-Resource-Policy`; Permissions-Policy updated.
- **GitHub Actions:** pinned to commit SHAs; removed an unused token permission from the release workflow.
- **Developer tooling upgrades:**
  - Vitest 4.1.12
  - Playwright 1.64.1
  - Vite 6.4.5
  - esbuild 0.28.2

  `pnpm audit` across all dependencies now reports no known vulnerabilities (16 advisories before, all in tooling that is not shipped).


## 0.5.0 — 2026-10-30

### Custom cell editors (forms inside the grid)
- AG Grid-compatible `cellEditor` contract: `init`, `getGui`, `afterGuiAttached`, `getValue`, `isPopup`, `getPopupPosition`, `isCancelBeforeStart`, `isCancelAfterEnd`, `destroy`. Classes or factory functions.
- Popup editors (`cellEditorPopup`): Tab moves between form fields, Enter saves, Escape cancels, clicking outside saves; validators still apply.
- `reactCellEditor()` (controlled React components with `value` / `onValueChange` / `stopEditing`) and `vueCellEditor()`.
- Built-in `richSelect` (searchable ARIA combobox) and `multiSelect` (array values); `refData` and `{ value, label }` choices; `cellEditorParams` as a function of the row; `cellEditorSelector` per row.
- Custom editors work in full-row editing: inline in the cell, or popup editors opened from a button.

### Fixes and features from an audit of AG Grid's most-reported issues
See `docs/ag-grid-issue-audit.md`: 27 unit and 8 browser tests are named after the AG Grid issues they guard against.
- `grandTotalRow: 'top' | 'bottom'`. **Fix:** `groupIncludeTotalFooter` was declared but did nothing; it now shows the total row.
- `initialState`, `highlightQuickFilterMatches`, `enableCellTextSelection`.
- Cell tooltips: `tooltipField`, `tooltipValueGetter`, `tooltipShowDelay`, `tooltipHideDelay`, `tooltipShowMode: 'whenTruncated'`. They also appear on keyboard focus.
- Keyboard access to buttons inside cells: Enter moves into them, Tab cycles them, Escape returns. In-cell buttons are no longer Tab stops.
- `aurum-grid` now ships a CommonJS build (`require('aurum-grid')`) alongside ESM.
- An API-stability test fails CI if a public export or grid method is removed.

### Accessibility (WCAG 2.2 AA)
- New axe-core audit of every page, light and high-contrast themes, and open popups. Also scripted checks for keyboard trap, focus visibility, 24 px target size, reflow at 320 px, text spacing and reduced motion. See `docs/accessibility.md`.
- **Fixed:**
  - Interactive charts are a group of buttons, not an image.
  - The Gantt splitter now exposes its value.
  - The Gantt "Today" label meets contrast.
  - Header buttons are now 24 px.
  - Labelled file input; keyboard-focusable code samples; long code wraps on phones.

### Regulatory controls for banks (all opt-in)
- `mask: 'pan'`: card numbers show only the first 6 and last 4 digits (PCI DSS 3.4.1).
- The export policy now also covers **clipboard copying**: block per role, audit, optionally stamp.
- `createScreenWatermark` shows the viewer and time over the grid.
- `createPrivacyScreen` hides data after inactivity or when the tab is hidden, with optional re-authentication (supports PCI DSS 8.2.8).
- CycloneDX SBOM (`pnpm sbom`), attached to every GitHub release. The script enforces zero third-party runtime dependencies.
- `docs/compliance.md` maps each control to the regulation it supports, with sources.

### AI Studio
- `@aurum-grid/ai` **AI toolkit:** `getStructuredSchema`, `applyAiGridState`, `getAiGridState`, `validateJson`. An LLM can only change what the grid allows.
- `@aurum-grid/ai` **agents:** `createAgent` with tool calling, schema-validated arguments, approval for risky tools, a turn limit, and events for a visible tool trace. Also `createOpenAIChatAdapter` and `gridTools`.
- `@aurum-grid/dashboard` **Studio:**
  - data models joining several sources
  - safe calculated fields (`compileCalc`, no eval, own-property access only)
  - multi-page reports with page filters (`createReportStore`, `validateReport`)
  - `reportTools` for agents
- **Website:** new AI Studio page.
  - Edit or view mode, pages, page filters, calculated fields.
  - An agent that works without an AI account (built-in rules engine, labelled as such) or with your own model.
- **Website:** the Trades page gains a settlement-instructions form editor and a searchable counterparty picker. Governance gains a card column, copy blocking for auditors, watermark and idle-screen controls.

## 0.4.0 — 2026-10-29

### Editing — like AG Grid, plus review-before-save
- **Full-row editing** (`editType: 'fullRow'`): every editable cell in the row opens at once; Enter or ✓ saves the whole row as one undo step, Escape or ✕ cancels. All fields are validated before anything is written; errors show under the field. Clicking another row saves. API: `startEditingRow`, `saveRowEdit`, `cancelRowEdit`, `isRowEditing`, `getEditingRow`; events `rowEditingStarted`, `rowEditingStopped`, `rowValueChanged`.
- **`rowActionsRenderer()`**: a ready-made Edit / Save / Cancel / Delete column (accessible labels, optional confirm-before-delete).
- Single-click, double-click and full-row editing all work with `batchEditing` (changes stay highlighted until Save) and with the audit trail.

### New — workflow controls for banks (`@aurum-grid/enterprise`)
- **Maker-checker approvals** (`createApprovalWorkflow`): edits become drafts, the maker submits them with a reason, a different user approves or rejects (reason required). The four-eyes rule is enforced in code, and every step is audited.
- **Export policy** (`createExportPolicy`): allow or block CSV/Excel/PDF export by user or role, stamp exports with "Exported by … — Confidential", and audit every export including blocked attempts.
- **Cell comments & data-issue flags** (`createCellComments`): right-click → Add comment / Flag data issue; coloured cell corners, resolve, JSON export, audited.
- **Usage tracker** (`createUsageTracker`): records which grid features people use (sort, filter, edit, group, export…) and never cell values, so you can send it to your analytics tool.

### Website / demo
- **Import & edit** page: upload CSV/Excel, then edit cells or whole rows, add and delete rows, undo/redo, "review then save", and download the edited file.
- Trades: an Edit column (✎), a choice of editing mode (double-click, single click, whole row) and Review mode with a Save bar. Tips card for first-time visitors.
- Governance: role switcher (analyst = maker, compliance = checker, auditor = read-only), approvals panel, comments panel, export policy.
- **Feedback** button on every page (rating, topic, message, optional email) and "Was this page helpful?".
- **Privacy-first analytics**: nothing is sent unless `VITE_ANALYTICS_ENDPOINT` is set *and* the visitor consents; Global Privacy Control and Do Not Track are respected; no cookies; never grid data or typed text.
- **Usage insights** page: feature usage, pages, feedback and a live event log.
- Simpler navigation: secondary pages are in a "More" menu.


## 0.3.0 — 2026-10-29

### New — governance features for regulated teams
- **Column data masking** (`colDef.mask`: `'full' | 'last4' | 'email' | 'initials' | fn`) across cells, copy, CSV/JSON/XML/Excel, charts and the quick filter; sorting, filtering and editing are disabled while masked. Reveal per role with `api.setColumnsUnmasked()` / `unmaskedColumns`.
- **Tamper-evident audit trail** (`createAuditTrail`): who/when/old→new for every change, SHA-256 hash chain, `verify()`, per-cell history (context menu), JSON/CSV export and `onRecord` streaming to a SIEM. `verifyAuditChain()` checks archived logs.
- **Snapshot compare** (`takeSnapshot`, `compareSnapshots`, `highlightChanges`): changed cells, new and removed rows highlighted with a status-bar summary.
- **Anomaly detection** (`detectAnomalies`, `highlightAnomalies`): robust MAD-based outlier flags with plain-English reasons.

### Filtering
- The always-visible floating filter row is gone. Each header has a funnel button that opens an Excel-style popup: search box, (Select all), value checkboxes and optional text/number/date rules, with Clear and Done. `api.openFilterPopup(colId)`; `colDef.suppressHeaderFilterButton` to hide.
- Values in number/date filter lists sort numerically/chronologically; the column menu button no longer shifts or covers the header on hover.

### Security
- DOM builder applies styles through the CSSOM — the library now runs under `style-src 'self'` with no `'unsafe-inline'`, plus `require-trusted-types-for 'script'` (enforced by an automated browser test).
- Inline event-handler strings and `javascript:`/`vbscript:`/`data:text/html` URLs are refused; prototype paths are rejected on read as well as write.
- AI gateway requests never follow redirects and send no referrer; print/PDF export uses a constructable stylesheet (CSP-safe).
- Lint now bans `eval`, `new Function`, `outerHTML`, `insertAdjacentHTML` and `document.write` in addition to `innerHTML`.
- `LicenseManager.setPurchaseUrl()` adds a "Buy a licence" link to the evaluation watermark (https only).

### Website / demo
- Redesign for lower cognitive load: every block is a titled section with its actions right-aligned; inputs (recessed fields with icons) and buttons (raised) are visually distinct; dashboards split into tabs.
- New **Pricing** page (plans, developer calculator, checkout link, contact form, licence activation, FAQ), **Security** trust page and **Governance** demo.
- `netlify.toml` for automatic deploys with strict security headers; business settings via environment variables.
- `pnpm release <version>` bumps every package in one step.

## 0.2.0 — 2026-10-26

### Renamed
- The product is now **Aurum Grid**. Packages: `aurum-grid` (everything) and `@aurum-grid/*`; React/Vue component `AurumGrid`; web component `<aurum-grid>`; CDN global `window.AurumGrid`.

### Integrated charts
- Right-click selected rows or a cell range → **Chart** submenu (Column, Bar, Pie, Line, Area, X Y, Polar, Statistical, Hierarchical, Specialized, Funnel, Combination). It opens a chart window over the grid.
- The window's side panel (arrow toggle) has three tabs: **Chart** (every type, grouped with icons), **Set up** (category, series, aggregation, rows, live link) and **Customize** (title, palette, legend, labels, trend, forecast, highlights). It also exports PNG/SVG, maximises, drags and is keyboard accessible.
- `openIntegratedChart(api, options)` in `@aurum-grid/charts`.
- 10 new chart types, 29 in all: 100% stacked bar, stacked area, 100% stacked area, nightingale rose, radar area, radial bar, box plot, range bar, sunburst, pyramid.

### AI Copilot
- Builds charts from plain English, e.g. "Show P&L by desk as a donut", "heatmap of notional by desk and region", "box plot of salary by department".
- Every chart in a reply has a type picker.

### Dashboards
- Finance and People dashboards rebuilt with 18 and 15 widgets:
  - KPI tiles with sparklines;
  - stacked, waterfall, heatmap, gauge, cumulative area, box plot, treemap, nightingale, sunburst and scatter charts.


### New
- **`aurum-grid` package**: the whole suite in one install, plus a CDN build (`aurum-grid/umd` exposes `window.AurumGrid`) and one combined stylesheet (`aurum-grid/styles.css`).
- **AI**
  - Natural-language grid commands (`parseGridCommand` / `applyGridActions`) with undo. Examples: "Desk FX or Rates, sort by pnl desc", "Top 10 P&L".
  - AI Copilot engine with General, Analyst and Data-quality agents, slash commands, grouped quick prompts, saved prompts, and replies containing insight cards, tables and charts.
  - Data-cleaning planner (trim, numbers stored as text, inconsistent spellings, gaps, duplicates), applied only after approval and undoable.
  - Secure gateway provider with an explicit context policy and redaction.
- **Charts**
  - Forecast (Holt linear + 95% band), trend lines, automatic high/low highlights and reference lines.
  - Gauge targets and threshold bands, normalised radar, secondary axis, `normalizedColumn`.
  - Chart recommender with scores and reasons, chart explanations, and sparklines (including a cell renderer).
  - `ChartStudio` toolbar: type, customise, show data, SVG/PNG export.
- **Import & sync**
  - CSV and XLSX import with sheet picker, type inference, safe header names and a versioned JSON payload.
  - `GridSync`: POST, then debounced and serialised PUTs (latest edit wins), with clear states and retry.
- **Menus**: card-style context and column menus with aligned shortcut and icon columns, nested flyouts with hover intent, full keyboard support, and viewport clamping.
- **Export submenu**: CSV, Excel, JSON, XML, Print/PDF. New `setDownloadHandler` routes downloads in sandboxed hosts.

### Security
- WebSocket and REST endpoint validation; zip-bomb guard for XLSX; prototype-safe header names. See SECURITY.md.

## 0.1.0
- First release: core grid, enterprise modules, charts, dashboards, offline AI, Gantt, React/Vue/web-component adapters, migration codemod and MCP server.
