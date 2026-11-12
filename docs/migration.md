# Migrating from AG Grid

```bash
npx @aurum-grid/migrate ./src          # dry run: prints every change and warning
npx @aurum-grid/migrate ./src --write  # apply
```
Rewrites imports (`ag-grid-community`, `ag-grid-enterprise`, `ag-grid-react`, `ag-grid-vue3`, styles), `AgGridReact` → `AurumGrid`,
`new Grid(el, opts)` → `createGrid(el, opts)`, `columnApi.*` → grid API, `setColumnVisible` → `setColumnsVisible`.
It warns (and does not guess) for the parts of the server-side row model that are not supported yet (pivoting, tree data, transactions), fill handle, framework components, integrated charts, theming API objects and licence keys.
