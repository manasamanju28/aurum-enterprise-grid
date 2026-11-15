# Migrating from AG Grid

```bash
npx @aurum-grid/migrate ./src          # dry run: prints every change and warning
npx @aurum-grid/migrate ./src --write  # apply
```
Rewrites imports (`ag-grid-community`, `ag-grid-enterprise`, `ag-grid-react`, `ag-grid-angular`, `ag-grid-vue3`, styles), `AgGridReact` → `AurumGrid`,
`AgGridAngular` / `<ag-grid-angular>` → `AurumGridAngular` / `<aurum-grid-angular>`,
`new Grid(el, opts)` → `createGrid(el, opts)`, `columnApi.*` → grid API, `setColumnVisible` → `setColumnsVisible`.
It scans `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.vue`, `.html`, `.css` and `.scss` files. It renames the built-in filters (`agTextColumnFilter` → `'text'`, `agNumberColumnFilter` → `'number'`, `agDateColumnFilter` → `'date'`, `agSetColumnFilter` → `'set'`, `agMultiColumnFilter` → `'multi'`). It warns (and does not guess) for framework components, Angular inputs, integrated charts, theme objects, locale text, multi filter parts, Enterprise registration and licence keys.

## What carries over with the same names

Most options keep their AG Grid names: `pinnedTopRowData` / `pinnedBottomRowData`, `rowNumbers`, `wrapText`, `autoHeight`, `wrapHeaderText`, `autoHeaderHeight`, `colSpan`, `isFullWidthRow` + `fullWidthCellRenderer`, `groupTotalRow`, `groupDisplayType`, `groupHideOpenParents`, `statusBar.statusPanels` (with the `agTotalRowCountComponent`… panel names), `localeText` / `getLocaleText`, `loadingOverlayComponent` / `noRowsOverlayComponent`, `headerComponent`, `floatingFilterComponent`, `tooltipComponent`, `cellRendererSelector`, and custom filters written to the `IFilter` contract (`init`, `getGui`, `isFilterActive`, `doesFilterPass`, `getModel`, `setModel`).

Different shape or name — check these by hand:
- **Locale keys** are Aurum Grid's own (see `LOCALE_EN` in `@aurum-grid/core`); an AG Grid locale object needs its keys mapped. German, French and Spanish packs ship as `LOCALE_DE`, `LOCALE_FR`, `LOCALE_ES`.
- **Theme objects:** `themeQuartz`, `themeAlpine` and `themeBalham` exist, but they are our nearest built-in looks, not copies. `.withParams()` accepts the common parameters (`accentColor`, `backgroundColor`, `foregroundColor`, `borderColor`, `headerBackgroundColor`, `headerTextColor`, `oddRowBackgroundColor`, `rowHoverColor`, `selectedRowBackgroundColor`, `fontFamily`, `fontSize`, `rowHeight`, `headerHeight`, `spacing`, `wrapperBorderRadius`); theme parts (`withPart`) are not supported.
- **Multi filter:** built-in parts only (`'text'`, `'number'`, `'date'`, `'set'`); its model is `{ filterType: 'multi', filterModels: [...] }`.
- **React / Vue / Angular components:** wrap them — `reactComponent(MyHeader)`, `reactFilter(MyFilter, { doesFilterPass })` (and the Vue / Angular equivalents).
- **Our own option names** for features that work differently: `colDef.groupInterval` (date grouping), `groupRowEditable` (aggregation editing), `rowDragRegroup` (dragging rows between groups), `showValuesAs`, `sortAbsolute`, `cellFormulas`, `enableCalculatedColumns`, `cellNotes`, `quickAccessToolbar`, `findBar`, `columnSelection`.

## One prompt for an AI coding assistant

```bash
npx @aurum-grid/migrate --write --prompt   # run in the project root
```

After the rewrite, this writes `AURUM_MIGRATION_PROMPT.md` next to your `package.json`. Give it to
your assistant (Claude Code, Cursor, Copilot and similar) as the whole task. It contains:

- the AG Grid packages to remove and the Aurum Grid packages to install, using your package manager
  (npm, pnpm or yarn, from your lock file);
- whether the project needs Enterprise, and the one `registerEnterprise()` call that replaces
  `LicenseManager` and `ModuleRegistry.registerModules`;
- every line the rewrite left, as `file:line` with what to do;
- checks by hand (styles, container height, `.ag-` CSS and test selectors);
- your own `typecheck`, `lint`, `build` and `test` scripts to run, and a report to finish with.

The prompt never contains your source code or licence keys. The same is available from the MCP
server (`ag_grid_migration_prompt` takes `packageJson`, `packageManager` and optional `files`;
`migrate_ag_grid_code` converts a snippet) and on the website's compatibility page.
