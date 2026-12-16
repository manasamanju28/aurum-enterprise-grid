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

MIT, like every Aurum Grid package: free for personal and commercial use. No licence key, no trial, no watermark.
`aurum-grid` is the whole suite in one package (the advanced features are registered when you import it).

If Aurum Grid helps your team, please [star it on GitHub](https://github.com/manasamanju28/aurum-enterprise-grid) or [sponsor it](https://aurum-grid-enterprise.netlify.app/#/sponsor).
