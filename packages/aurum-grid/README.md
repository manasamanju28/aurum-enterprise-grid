# aurum-grid

**Aurum Grid** is an enterprise JavaScript data grid with an AG Grid–style API, plus:
- pivoting and range selection;
- integrated charts and dashboards;
- a Gantt view;
- private AI tools that run in the browser.

This package installs the whole suite with one import.

```bash
npm install aurum-grid
```

```js
import { createGrid } from 'aurum-grid';
import 'aurum-grid/styles.css';

const grid = createGrid(document.querySelector('#grid'), {
  theme: 'aurum',
  columnDefs: [
    { field: 'desk', rowGroup: true },
    { field: 'qty', type: 'numericColumn', editable: true, aggFunc: 'sum' },
    { colId: 'notional', formula: '=qty*price', type: 'numericColumn' },
  ],
  rowData,
  rowSelection: 'multiple',
  statusBar: true,
});
```

Enterprise modules are registered automatically. AI helpers are under the `ai` namespace:
`import { ai } from 'aurum-grid'; ai.parseGridCommand('only EMEA', columns)`.

## From a CDN

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/aurum-grid@0.2.0/dist/aurum-grid.css">
<script src="https://cdn.jsdelivr.net/npm/aurum-grid@0.2.0/dist/aurum-grid.umd.js"></script>
<script>
  AurumGrid.createGrid(document.getElementById('grid'), { columnDefs, rowData });
</script>
```

## Frameworks

Use `@aurum-grid/react`, `@aurum-grid/angular` (Angular 20–22), `@aurum-grid/vue`, or `@aurum-grid/vanilla` (the `<aurum-grid>` web component).
They accept the same options object.

## Licence

`aurum-grid` is **Aurum Grid Enterprise** in one package (Enterprise features are registered when you import it).
You can evaluate free for 30 days. After that, a licence costs **$200 per developer per year**.
For the free, MIT-licensed Community edition install `@aurum-grid/core` instead.

```js
import { LicenseManager } from 'aurum-grid';
LicenseManager.setLicenseKey('AGRID1....');
```

An unlicensed or expired copy shows a small watermark. It never breaks your app. See LICENSE.md.
