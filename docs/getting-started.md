# Getting started

1. `npm install @aurum-grid/core` (add `@aurum-grid/react`, `@aurum-grid/angular`, `@aurum-grid/vue` or `@aurum-grid/vanilla` for your framework).
2. Import the stylesheet once: `import '@aurum-grid/core/styles.css'`.
3. Give the container a height (the grid fills it), or set `domLayout: 'autoHeight'`.
4. `createGrid(el, { columnDefs, rowData })` returns the grid API.

## Angular (20 to 22)

Use the standalone component from `@aurum-grid/angular`; see [packages/angular/README.md](../packages/angular/README.md) for renderers and form editors.

```ts
import { AurumGridAngular } from '@aurum-grid/angular';
// in a standalone component: imports: [AurumGridAngular]
// <aurum-grid-angular [columnDefs]="columnDefs" [rowData]="rows" [height]="400" (gridReady)="api = $event" />
```

## Vanilla / web component (also Svelte and others)

```html
<aurum-grid id="g" theme="dark" style="height: 400px"></aurum-grid>
<script type="module">
  import { defineAurumGridElement } from '@aurum-grid/vanilla';
  import '@aurum-grid/core/styles.css';
  defineAurumGridElement();
  const el = document.getElementById('g');
  el.options = { columnDefs: [{ field: 'name' }], rowData: [{ name: 'Ada' }] };
  el.addEventListener('agrid-selectionChanged', (e) => console.log(e.detail.api.getSelectedRows()));
</script>
```
The web component also works in Angular with `CUSTOM_ELEMENTS_SCHEMA`, but `@aurum-grid/angular` is the better fit.

## Vue 3

```vue
<AurumGrid :options="{ columnDefs, rowData }" height="500px" @grid-ready="api = $event" />
```

## Framework cell renderers
- React: `cellRenderer: reactCellRenderer(MyComponent)` — rendered through portals so context works.
- Angular: `cellRenderer: angularCellRenderer(MyComponent)` — the component declares `@Input() params`; dependency injection works.
- Vue: `cellRenderer: vueCellRenderer(MyComponent)` — receives `params` as a prop.
- Plain: a function returning a string/Node, a `{ element, destroy }` object, or a class with `getGui()`.
Renderers are destroyed when rows recycle or the grid is destroyed.
