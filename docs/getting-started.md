# Getting started

1. `npm install @a-grid/core` (add `@a-grid/react`, `@a-grid/vue` or `@a-grid/vanilla` for your framework).
2. Import the stylesheet once: `import '@a-grid/core/styles.css'`.
3. Give the container a height (the grid fills it), or set `domLayout: 'autoHeight'`.
4. `createGrid(el, { columnDefs, rowData })` returns the grid API.

## Vanilla / web component (also Angular, Svelte)

```html
<a-grid id="g" theme="dark" style="height: 400px"></a-grid>
<script type="module">
  import { defineAGridElement } from '@a-grid/vanilla';
  import '@a-grid/core/styles.css';
  defineAGridElement();
  const el = document.getElementById('g');
  el.options = { columnDefs: [{ field: 'name' }], rowData: [{ name: 'Ada' }] };
  el.addEventListener('agrid-selectionChanged', (e) => console.log(e.detail.api.getSelectedRows()));
</script>
```
In Angular add `CUSTOM_ELEMENTS_SCHEMA` and bind `[options]="gridOptions"`.

## Vue 3

```vue
<AGrid :options="{ columnDefs, rowData }" height="500px" @grid-ready="api = $event" />
```

## Framework cell renderers
- React: `cellRenderer: reactCellRenderer(MyComponent)` — rendered through portals so context works.
- Vue: `cellRenderer: vueCellRenderer(MyComponent)` — receives `params` as a prop.
- Plain: a function returning a string/Node, a `{ element, destroy }` object, or a class with `getGui()`.
Renderers are destroyed when rows recycle or the grid is destroyed.
