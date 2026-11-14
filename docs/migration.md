# Migrating from AG Grid

```bash
npx @aurum-grid/migrate ./src          # dry run: prints every change and warning
npx @aurum-grid/migrate ./src --write  # apply
```
Rewrites imports (`ag-grid-community`, `ag-grid-enterprise`, `ag-grid-react`, `ag-grid-angular`, `ag-grid-vue3`, styles), `AgGridReact` → `AurumGrid`,
`AgGridAngular` / `<ag-grid-angular>` → `AurumGridAngular` / `<aurum-grid-angular>`,
`new Grid(el, opts)` → `createGrid(el, opts)`, `columnApi.*` → grid API, `setColumnVisible` → `setColumnsVisible`.
It scans `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.vue`, `.html`, `.css` and `.scss` files. It warns (and does not guess) for framework components, Angular inputs, integrated charts, theming API objects, Enterprise registration and licence keys.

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
