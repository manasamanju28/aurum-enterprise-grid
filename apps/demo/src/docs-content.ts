/**
 * The developer documentation shown at #/docs. Guide pages are written here; every feature page is
 * built from FEATURE_GUIDES (the same steps shown beside the live examples), and the reference pages
 * come from generated/api-reference.json, which `node scripts/gen-docs-reference.mjs` builds from the
 * real TypeScript types. Every snippet uses the public API as shipped.
 */
import { FEATURE_GUIDES, type GuideEdition } from './feature-guides';

export type DocBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'code'; code: string; label?: string }
  | { kind: 'list'; items: string[]; ordered?: boolean }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'note'; text: string; tone?: 'info' | 'tip' | 'warn' }
  | { kind: 'frameworks' }
  | { kind: 'reference'; table: ReferenceTable }
  | { kind: 'demo'; feature: string };

export type ReferenceTable = 'gridOptions' | 'colDef' | 'colGroupDef' | 'gridApi' | 'events';

export interface DocPage {
  slug: string;
  title: string;
  section: string;
  /** One sentence for the page header and search. */
  summary: string;
  edition?: GuideEdition;
  editionNote?: string;
  blocks: DocBlock[];
}

export const DOC_SECTIONS = ['Getting started', 'Core concepts', 'Data', 'Analysis', 'Interaction', 'Layout & style', 'AI & integrations', 'Reference'] as const;

const p = (text: string): DocBlock => ({ kind: 'p', text });
const h = (text: string): DocBlock => ({ kind: 'h', text });
const code = (c: string, label?: string): DocBlock => ({ kind: 'code', code: c, label });
const list = (items: string[], ordered = false): DocBlock => ({ kind: 'list', items, ordered });
const note = (text: string, tone: 'info' | 'tip' | 'warn' = 'info'): DocBlock => ({ kind: 'note', text, tone });

/* ------------------------------------------------------------------ *
 * Getting started
 * ------------------------------------------------------------------ */

const GETTING_STARTED: DocPage[] = [
  {
    slug: 'introduction',
    title: 'Introduction',
    section: 'Getting started',
    summary: 'What Aurum Grid is, which packages to install, and how the two editions fit together.',
    blocks: [
      p('Aurum Grid is a data grid for web apps. It shows, edits and analyses tabular data in React, Angular, Vue or plain JavaScript, from a few rows to millions.'),
      p('Everything is configured with one options object: your rows (`rowData`), your columns (`columnDefs`) and any features you switch on. The same object works in every framework, so examples on this site port directly.'),
      h('Packages'),
      { kind: 'table', head: ['Package', 'What it is', 'Edition'], rows: [
        ['`@aurum-grid/core`', 'The grid: sorting, filtering, editing, selection, pagination, themes, CSV export, infinite scrolling.', 'Community (free)'],
        ['`@aurum-grid/react`', 'React component `<AurumGrid>` and helpers for React cell renderers, editors and filters.', 'Community (free)'],
        ['`@aurum-grid/angular`', 'Standalone Angular component `<aurum-grid-angular>` and Angular component bridges.', 'Community (free)'],
        ['`@aurum-grid/vue`', 'Vue 3 component `<AurumGrid>` and Vue component bridges.', 'Community (free)'],
        ['`@aurum-grid/vanilla`', 'The `<aurum-grid>` web component, for any framework or none.', 'Community (free)'],
        ['`@aurum-grid/enterprise`', 'Grouping, pivoting, server-side rows, tree data, Excel and PDF export, range selection, master/detail, explain and compare, and more.', 'Enterprise'],
        ['`@aurum-grid/charts`', 'Charts made from the grid\'s cells, plus sparklines.', 'Enterprise'],
        ['`@aurum-grid/ai`', 'Plain-language commands and an AI agent that can drive the grid.', 'Enterprise'],
        ['`@aurum-grid/dashboard`, `@aurum-grid/gantt`', 'Dashboard layouts and a Gantt chart built on the grid.', 'Enterprise'],
      ] },
      h('Editions'),
      list([
        '**Community** is free under the MIT licence, for any project.',
        '**Enterprise** adds the advanced features. It runs as a 30-day free trial without a key; after that a licence is $200 per developer per year, with unlimited end users.',
      ]),
      note('Every feature page in these docs is labelled Community or Enterprise, so you can see at a glance what needs a licence.', 'tip'),
      h('Where to go next'),
      list(['[Installation](#/docs?p=installation): your first grid in a few minutes.', '[Your framework](#/docs?p=react): React, Angular, Vue or JavaScript.', '[Column definitions](#/docs?p=columns): the most important options.']),
    ],
  },
  {
    slug: 'installation',
    title: 'Installation',
    section: 'Getting started',
    summary: 'Install the package, include the stylesheet and render your first grid.',
    edition: 'community',
    blocks: [
      h('1. Install'),
      code('npm install @aurum-grid/core', 'Terminal'),
      p('`pnpm add` and `yarn add` work the same way. The core package has no runtime dependencies.'),
      h('2. Include the stylesheet once'),
      code(`import '@aurum-grid/core/styles.css';`),
      h('3. Give the grid a height'),
      p('The grid fills its container, so the container needs a height. For a grid that grows with its rows instead, set `domLayout: \'autoHeight\'`.'),
      code(`<div id="grid" style="height: 480px"></div>`, 'HTML'),
      h('4. Create the grid'),
      code(`import { createGrid } from '@aurum-grid/core';

const rowData = [
  { make: 'Tesla', model: 'Model Y', price: 64950, electric: true },
  { make: 'Ford', model: 'F-Series', price: 33850, electric: false },
  { make: 'Toyota', model: 'Corolla', price: 29600, electric: false },
];

const columnDefs = [
  { field: 'make', filter: 'text' },
  { field: 'model' },
  { field: 'price', type: 'numericColumn', valueFormatter: (p) => '$' + p.value.toLocaleString() },
  { field: 'electric' },
];

const grid = createGrid(document.querySelector('#grid'), {
  rowData,
  columnDefs,
  defaultColDef: { sortable: true, resizable: true, flex: 1 },
});`, 'main.js'),
      p('`createGrid` returns the grid API. Use it to read and change the grid at any time, for example `grid.getSelectedRows()` or `grid.setGridOption(\'rowData\', newRows)`.'),
      h('5. Add Enterprise (optional)'),
      code(`npm install @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';
registerEnterprise(); // before you create any grid`),
      p('See [Enterprise and licence keys](#/docs?p=licence) for how the trial and keys work.'),
    ],
  },
  {
    slug: 'react',
    title: 'React',
    section: 'Getting started',
    summary: 'Use the <AurumGrid> component, React cell renderers, editors and filters.',
    edition: 'community',
    blocks: [
      code('npm install @aurum-grid/react @aurum-grid/core', 'Terminal'),
      p('`<AurumGrid>` takes every grid option as a prop. When a prop changes (a new `rowData` array, new `columnDefs`), only that option is updated.'),
      code(`import { useMemo, useRef } from 'react';
import { AurumGrid, type AurumGridRef } from '@aurum-grid/react';
import '@aurum-grid/core/styles.css';

export function Trades({ rows }) {
  const gridRef = useRef<AurumGridRef>(null);
  const columnDefs = useMemo(() => [
    { field: 'trader', filter: 'text' },
    { field: 'desk' },
    { field: 'pnl', type: 'numericColumn' },
  ], []);

  return (
    <AurumGrid
      ref={gridRef}
      rowData={rows}
      columnDefs={columnDefs}
      rowSelection="multiple"
      height={480}
      onSelectionChanged={() => console.log(gridRef.current?.api?.getSelectedRows())}
    />
  );
}`, 'Trades.tsx'),
      note('Keep `columnDefs` and other objects stable with `useMemo` (or define them outside the component). A new object on every render means the grid re-applies it every render.', 'tip'),
      h('React components inside cells'),
      code(`import { reactCellRenderer, reactCellEditor } from '@aurum-grid/react';

const Pnl = ({ value }) => <b style={{ color: value < 0 ? 'crimson' : 'green' }}>{value}</b>;

const columnDefs = [
  { field: 'pnl', cellRenderer: reactCellRenderer(Pnl) },
  { field: 'note', editable: true, cellEditor: reactCellEditor(MyNoteEditor, { popup: true }) },
];`),
      p('Renderers are mounted through portals, so React context (themes, stores, routers) works inside cells. Use `reactFilter` for a custom filter and `reactComponent` for status bar panels, tool panels and overlays.'),
      h('Hook alternative'),
      code(`import { useAurumGrid } from '@aurum-grid/react';

const { ref, api } = useAurumGrid({ rowData, columnDefs });
return <div ref={ref} style={{ height: 400 }} />;`),
    ],
  },
  {
    slug: 'angular',
    title: 'Angular',
    section: 'Getting started',
    summary: 'Use the standalone <aurum-grid-angular> component with inputs, outputs and Angular cell components.',
    edition: 'community',
    blocks: [
      code('npm install @aurum-grid/angular @aurum-grid/core', 'Terminal'),
      p('Add the stylesheet in `angular.json`:'),
      code(`"styles": ["node_modules/@aurum-grid/core/dist/styles.css", "src/styles.css"]`, 'angular.json'),
      code(`import { Component } from '@angular/core';
import { AurumGridAngular, type ColDef, type Grid } from '@aurum-grid/angular';

@Component({
  selector: 'app-trades',
  standalone: true,
  imports: [AurumGridAngular],
  template: \`
    <aurum-grid-angular
      [columnDefs]="columnDefs"
      [rowData]="rows"
      [height]="480"
      rowSelection="multiple"
      (gridReady)="api = $event"
      (selectionChanged)="onSelection()" />
  \`,
})
export class TradesComponent {
  api: Grid | null = null;
  rows = [{ trader: 'Ada', desk: 'Rates', pnl: 1200 }];
  columnDefs: ColDef[] = [{ field: 'trader' }, { field: 'desk' }, { field: 'pnl', type: 'numericColumn' }];
  onSelection() { console.log(this.api?.getSelectedRows()); }
}`, 'trades.component.ts'),
      p('Common options have their own inputs (`columnDefs`, `rowData`, `defaultColDef`, `rowSelection`, `getRowId`, `theme`, `pagination`, `quickFilterText` and more). Pass any other option through `[gridOptions]`. Common events are outputs: `(cellClicked)`, `(cellValueChanged)`, `(selectionChanged)`, `(sortChanged)`, `(filterChanged)` and more.'),
      h('Angular components inside cells'),
      code(`import { angularCellRenderer } from '@aurum-grid/angular';

@Component({ standalone: true, template: '<b [class.neg]="params.value < 0">{{ params.value }}</b>' })
export class PnlCell { @Input() params: any; }

columnDefs = [{ field: 'pnl', cellRenderer: angularCellRenderer(PnlCell) }];`),
      p('Dependency injection works in cell components. `angularCellEditor`, `angularFilter` and `angularComponent` cover editors, filters and panels. Angular 20 to 22 are supported.'),
    ],
  },
  {
    slug: 'vue',
    title: 'Vue',
    section: 'Getting started',
    summary: 'Use the Vue 3 <AurumGrid> component and Vue components inside cells.',
    edition: 'community',
    blocks: [
      code('npm install @aurum-grid/vue @aurum-grid/core', 'Terminal'),
      code(`<script setup>
import { ref } from 'vue';
import { AurumGrid } from '@aurum-grid/vue';
import '@aurum-grid/core/styles.css';

const api = ref(null);
const rowData = ref([{ trader: 'Ada', desk: 'Rates', pnl: 1200 }]);
const columnDefs = [{ field: 'trader' }, { field: 'desk' }, { field: 'pnl', type: 'numericColumn' }];
</script>

<template>
  <AurumGrid :options="{ rowData, columnDefs, rowSelection: 'multiple' }" :height="480" @grid-ready="api = $event" />
</template>`, 'Trades.vue'),
      p('The `options` object is watched: replacing `rowData`, `columnDefs`, `theme` or any other option updates just that option.'),
      h('Vue components inside cells'),
      code(`import { vueCellRenderer } from '@aurum-grid/vue';
import PnlCell from './PnlCell.vue'; // receives a \`params\` prop

const columnDefs = [{ field: 'pnl', cellRenderer: vueCellRenderer(PnlCell) }];`),
      p('Your app context (plugins, Pinia, i18n) is available inside cell components. `vueCellEditor`, `vueFilter` and `vueComponent` cover editors, filters and panels.'),
    ],
  },
  {
    slug: 'javascript',
    title: 'JavaScript & web component',
    section: 'Getting started',
    summary: 'Use createGrid directly, or the <aurum-grid> element in Svelte, server-rendered pages or no framework at all.',
    edition: 'community',
    blocks: [
      h('Plain JavaScript'),
      code(`import { createGrid } from '@aurum-grid/core';
import '@aurum-grid/core/styles.css';

const grid = createGrid(document.getElementById('grid'), { rowData, columnDefs });
grid.addEventListener('cellValueChanged', (e) => save(e.data));`),
      h('Web component'),
      code('npm install @aurum-grid/vanilla @aurum-grid/core', 'Terminal'),
      code(`<aurum-grid id="trades" theme="dark" style="height: 400px"></aurum-grid>

<script type="module">
  import { defineAurumGridElement } from '@aurum-grid/vanilla';
  import '@aurum-grid/core/styles.css';
  defineAurumGridElement(); // registers <aurum-grid>

  const el = document.getElementById('trades');
  el.options = { rowData, columnDefs };
  el.addEventListener('agrid-selectionChanged', (e) => console.log(e.detail.api.getSelectedRows()));
</script>`, 'index.html'),
      list([
        'Attributes: `theme`, `quick-filter` and `aria-label`.',
        'Every grid event is also a DOM event named `agrid-<event>`; `agrid-ready` fires when the grid is created.',
        'Plain cell renderers can return a string, a DOM node, an `{ element, destroy }` object, or a class with `getGui()`.',
      ]),
    ],
  },
  {
    slug: 'licence',
    title: 'Enterprise and licence keys',
    section: 'Getting started',
    summary: 'Register Enterprise, run the 30-day trial and add your licence key.',
    edition: 'enterprise',
    blocks: [
      code(`npm install @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise({ licenseKey: import.meta.env.VITE_AURUM_LICENSE });`, 'main.ts'),
      list([
        'Call `registerEnterprise()` once, before you create any grid.',
        'With no key, Enterprise runs as a **30-day free trial** with every feature on.',
        'With a valid key the trial watermark goes away. The key is checked in the browser: no calls to a licence server.',
        'Pricing is **$200 per developer per year**, with unlimited end users and every Enterprise feature included.',
      ]),
      h('Load only what you use'),
      code(`import { registerEnterprise, PivotModule, ExcelExportModule } from '@aurum-grid/enterprise';
registerEnterprise({ licenseKey, modules: [PivotModule, ExcelExportModule] });`),
      p('Registering a subset keeps your bundle smaller. The full list of modules is exported from `@aurum-grid/enterprise`.'),
      note('Keep the key in an environment variable rather than committing it to source control.', 'warn'),
    ],
  },
];

/* ------------------------------------------------------------------ *
 * Core concepts
 * ------------------------------------------------------------------ */

const CORE: DocPage[] = [
  {
    slug: 'rows',
    title: 'Row data and updates',
    section: 'Core concepts',
    summary: 'Pass rows, give them ids, and update them efficiently with transactions.',
    edition: 'community',
    blocks: [
      p('Rows are plain objects in an array: `rowData`. Each column reads one field (or a computed value) from each row.'),
      h('Give each row an id'),
      code(`createGrid(el, {
  rowData,
  getRowId: ({ data }) => data.tradeId,
});`),
      p('With ids, the grid keeps selection, open groups and scroll position when rows change, and updates only the rows that changed.'),
      h('Replace all rows'),
      code(`grid.setGridOption('rowData', freshRows);`),
      h('Add, update or remove a few rows'),
      code(`grid.applyTransaction({
  add: [{ tradeId: 'T-901', trader: 'Ada', pnl: 0 }],
  update: [{ tradeId: 'T-100', trader: 'Ada', pnl: 1540 }],
  remove: [{ tradeId: 'T-007' }],
});`),
      p('For streams of updates (prices, ticks), `applyTransactionAsync` batches many small transactions into one redraw.'),
      h('Reading rows back'),
      list(['`grid.getSelectedRows()`: the selected rows.', '`grid.forEachNode((node) => …)`: every row, in data order.', '`grid.getDisplayedRowCount()`: rows after filtering and grouping.', '`grid.getRowNode(id)`: one row by id.']),
      h('Very large or remote data'),
      p('For data that should stay on the server, use [infinite scrolling](#/docs?p=infinite), the [server-side row model](#/docs?p=datasource) or the [viewport row model](#/docs?p=viewport).'),
    ],
  },
  {
    slug: 'columns',
    title: 'Column definitions',
    section: 'Core concepts',
    summary: 'Choose which fields to show and how: values, formatting, sizing, types and groups.',
    edition: 'community',
    blocks: [
      code(`const columnDefs = [
  { field: 'trader', headerName: 'Trader', pinned: 'left' },
  { field: 'notional', type: 'numericColumn', valueFormatter: (p) => p.value.toLocaleString() },
  { headerName: 'P&L %', valueGetter: (p) => p.data.pnl / p.data.notional, valueFormatter: "(x * 100).toFixed(1) + '%'" },
  { field: 'desk', filter: 'set', enableRowGroup: true },
];`),
      { kind: 'table', head: ['Property', 'What it does'], rows: [
        ['`field`', 'The row property to show. Dots read nested values: `\'address.city\'`.'],
        ['`headerName`', 'Header text. Defaults to the field name, split into words.'],
        ['`valueGetter`', 'Work the value out from the row instead of reading a field.'],
        ['`valueFormatter`', 'Turn the value into display text. A function, or an expression string with `x` as the value.'],
        ['`width`, `minWidth`, `flex`', 'Fixed width, a minimum, or a share of the free space.'],
        ['`sortable`, `resizable`, `filter`, `editable`', 'Switch interactions on or off for the column.'],
        ['`type`', 'Reuse settings: built-in `numericColumn`, `rightAligned`, `dateColumn`, or your own `columnTypes`.'],
        ['`cellRenderer`, `cellEditor`', 'Your own display or editing component.'],
        ['`hide`, `pinned`, `lockPosition`', 'Visibility, pinning left or right, and fixed position.'],
      ] },
      h('Defaults for every column'),
      code(`createGrid(el, {
  columnDefs,
  defaultColDef: { sortable: true, resizable: true, filter: true, minWidth: 100, flex: 1 },
  columnTypes: { money: { type: 'numericColumn', valueFormatter: (p) => '$' + p.value.toFixed(2) } },
});`),
      h('Column groups'),
      code(`const columnDefs = [
  { field: 'trader' },
  { headerName: 'Position', children: [
    { field: 'notional' },
    { field: 'pnl', columnGroupShow: 'open' }, // only when the group is expanded
  ] },
];`),
      note('Expression strings such as `"data.qty * data.price"` are evaluated by a built-in safe evaluator, never by eval: they can only read the values they are given and call an allow-list of methods (toFixed, toUpperCase, Math.round…). That keeps column definitions loaded from a server safe, and they work under a strict Content-Security-Policy. For anything more, pass a function.', 'tip'),
      p('Every column property is listed in the [column properties reference](#/docs?p=ref-column).'),
    ],
  },
  {
    slug: 'api',
    title: 'The grid API',
    section: 'Core concepts',
    summary: 'Read and change the grid from your code after it is created.',
    edition: 'community',
    blocks: [
      p('`createGrid` returns the API. Framework components hand it to you in their ready event (`onGridReady` in React, `(gridReady)` in Angular, `@grid-ready` in Vue).'),
      code(`const grid = createGrid(el, options);

grid.setGridOption('quickFilterText', 'emea');   // change any option
grid.setFilterModel({ desk: { filterType: 'set', values: ['Rates'] } });
grid.applyColumnState({ state: [{ colId: 'pnl', sort: 'desc' }] });
grid.exportDataAsCsv({ fileName: 'trades.csv' });
grid.sizeColumnsToFit();`),
      h('Save and restore what the user did'),
      code(`// save
localStorage.setItem('trades-view', JSON.stringify(grid.getState()));

// restore when the grid is created
createGrid(el, { ...options, initialState: JSON.parse(localStorage.getItem('trades-view') ?? '{}') });

// or apply later
grid.setState(savedState);`),
      p('The state holds column order, widths, pinning and sorting, filters, the quick filter, pagination, selection and open groups.'),
      p('Every method is listed in the [grid API reference](#/docs?p=ref-api).'),
    ],
  },
  {
    slug: 'events',
    title: 'Events',
    section: 'Core concepts',
    summary: 'React to clicks, edits, selection, sorting, filtering and more.',
    edition: 'community',
    blocks: [
      p('Listen with a callback option, or add and remove listeners on the API at any time.'),
      code(`createGrid(el, {
  ...options,
  onCellValueChanged: (e) => save(e.data),
  onSelectionChanged: (e) => showCount(e.api.getSelectedRows().length),
});

const stop = grid.addEventListener('sortChanged', (e) => track('sort', e.api.getColumnState()));
stop(); // remove it again

grid.addEventListener('*', (e) => console.log(e.type)); // every event`),
      { kind: 'table', head: ['Event', 'When it fires'], rows: [
        ['`gridReady`', 'The grid is created and its first rows are in place.'],
        ['`cellClicked`, `cellDoubleClicked`, `rowClicked`', 'The user clicks a cell or a row.'],
        ['`cellValueChanged`', 'An edit, paste, fill or undo changed a value.'],
        ['`selectionChanged`', 'Rows were selected or deselected.'],
        ['`sortChanged`, `filterChanged`', 'Sorting or filtering changed.'],
        ['`columnMoved`, `columnResized`, `columnVisible`, `columnPinned`', 'The user rearranged columns.'],
        ['`rowGroupOpened`', 'A group or tree row was opened or closed.'],
        ['`paginationChanged`', 'The page or page size changed.'],
        ['`stateUpdated`', 'Anything that `getState()` saves changed: a good moment to save the view.'],
      ] },
      p('Every event the grid fires is listed in the [events reference](#/docs?p=ref-events).'),
    ],
  },
  {
    slug: 'themes',
    title: 'Themes and styling',
    section: 'Core concepts',
    summary: 'Pick a built-in theme, tune it with parameters, or style it with CSS.',
    edition: 'community',
    blocks: [
      code(`import { themeLight, colorSchemeDarkBlue, iconSetMaterial } from '@aurum-grid/core';

createGrid(el, {
  ...options,
  theme: themeLight.withParams({ accentColor: '#0f766e', headerBackgroundColor: '#ecfdf5', spacing: 9 }),
});

// change it later
grid.setGridOption('theme', themeLight.withPart(colorSchemeDarkBlue).withPart(iconSetMaterial));`),
      list([
        'Built-in themes: `themeAurum`, `themeIvory`, `themeLight`, `themeDark`, `themeMaterial`, `themeFluent`, `themeBootstrap`, `themeHighContrast`, and three style themes: `themeNeumorphism` (soft raised surfaces), `themeLiquidGlass` (frosted, translucent layers) and `themeClaymorphism` (puffy pastel cards). A theme name string (`theme: \'liquid-glass\'`) works too. The style themes keep WCAG AA text contrast; liquid glass turns solid for people who ask for reduced transparency and in browsers without blur.',
        'Colour schemes such as `colorSchemeLightWarm`, `colorSchemeDark` and `colorSchemeDarkBlue`, and icon sets, are parts you add with `withPart`.',
        '`withParams(params, \'dark\')` sets values for dark mode only.',
        'Every value is also a CSS variable, so you can override it in your own stylesheet.',
      ]),
      note('The [Theme builder](#/themes) lets you design a theme visually and copy the code.', 'tip'),
    ],
  },
  {
    slug: 'components',
    title: 'Custom cells, editors and filters',
    section: 'Core concepts',
    summary: 'Put your own components in cells, editors, filters, headers, tooltips and panels.',
    edition: 'community',
    blocks: [
      code(`const columnDefs = [
  // a function returning text or a DOM node
  { field: 'status', cellRenderer: (p) => \`<span class="pill \${p.value}">\${p.value}</span>\` },
  // a class with getGui() (and optional refresh/destroy)
  { field: 'rating', cellRenderer: StarRenderer },
  // built-in editors
  { field: 'desk', editable: true, cellEditor: 'select', cellEditorParams: { values: ['Rates', 'FX', 'Credit'] } },
];`),
      p('In a framework, wrap a component with its bridge: `reactCellRenderer`, `angularCellRenderer` or `vueCellRenderer` (and the matching `…CellEditor`, `…Filter` and `…Component` helpers).'),
      p('See [Custom components](#/docs?p=feature-components) for a complete walk-through with editors and filters.'),
    ],
  },
];

CORE.push({
  slug: 'security',
  title: 'Security checklist',
  section: 'Core concepts',
  summary: 'What Aurum Grid does for you, and what your app and server must still do, for regulated environments such as banking.',
  blocks: [
    h('What the grid does'),
    list([
      'Cell text, headers, tooltips and menus are always set as text, never as HTML. The library never uses innerHTML, eval or new Function, and works under a strict Content-Security-Policy with Trusted Types.',
      'Expression strings in column definitions use a safe evaluator (no code execution).',
      'CSV and other exports neutralise spreadsheet formulas (cells starting with = + - @).',
      'Imports refuse zip bombs, XML entity attacks and oversized files; field names like __proto__ are renamed.',
      'Saved state and shared view links are validated before they are applied.',
      'PDF links are limited to https, http and mailto.',
    ]),
    h('What your app must do'),
    list([
      '**Authorise on the server.** The grid only shows what you send it. Never send a user rows or columns they may not see: masking in the grid is a display control.',
      '**Treat server-side requests as untrusted.** Bind filter values and group keys as query parameters; check every column id against an allow-list; cap page sizes.',
      '**Keep a strict CSP.** See the recommended policy on the [Security page](#/security). Add \'wasm-unsafe-eval\' only if you turn on PDF text shaping.',
      '**Stream the audit trail** to your SIEM with onRecord; the browser copy is for display.',
      '**Keep the licence key in an environment variable**, not in source control.',
      '**Commission an independent penetration test** of your application (in the UK, a CREST-accredited firm). Our own review is in docs/security-review.md.',
    ]),
  ],
});

/* ------------------------------------------------------------------ *
 * Feature pages, built from the guides shown beside each live example
 * ------------------------------------------------------------------ */

const FEATURES: Array<{ id: string; title: string; section: DocPage['section'] }> = [
  { id: 'filtering', title: 'Filtering', section: 'Analysis' },
  { id: 'grouping', title: 'Grouping & aggregation', section: 'Analysis' },
  { id: 'group-totals', title: 'Subtotals & group layouts', section: 'Analysis' },
  { id: 'pivot', title: 'Pivoting', section: 'Analysis' },
  { id: 'ss-pivot', title: 'Server-side pivoting', section: 'Analysis' },
  { id: 'charts', title: 'Integrated charts', section: 'Analysis' },
  { id: 'formulas', title: 'Formulas & calculated columns', section: 'Analysis' },
  { id: 'explain', title: 'Explain this number', section: 'Analysis' },
  { id: 'compare', title: 'Compare with a snapshot', section: 'Analysis' },
  { id: 'smart-data', title: 'Colour rules, insights & data check', section: 'Analysis' },
  { id: 'import', title: 'Import & export studio', section: 'Data' },
  { id: 'exports', title: 'Exports: CSV, Excel and PDF', section: 'Data' },
  { id: 'infinite', title: 'Infinite scrolling', section: 'Data' },
  { id: 'datasource', title: 'Server-side row model', section: 'Data' },
  { id: 'tree', title: 'Tree data', section: 'Data' },
  { id: 'ss-tree', title: 'Server-side tree & transactions', section: 'Data' },
  { id: 'viewport', title: 'Viewport row model', section: 'Data' },
  { id: 'selection', title: 'Selection & clipboard', section: 'Interaction' },
  { id: 'editing', title: 'Editing & undo', section: 'Interaction' },
  { id: 'fill', title: 'Fill handle', section: 'Interaction' },
  { id: 'drag', title: 'Row dragging', section: 'Interaction' },
  { id: 'find-notes', title: 'Find, notes & toolbar', section: 'Interaction' },
  { id: 'views', title: 'Managing views', section: 'Interaction' },
  { id: 'components', title: 'Custom components', section: 'Interaction' },
  { id: 'master', title: 'Master / detail', section: 'Layout & style' },
  { id: 'pinning', title: 'Pinning & column groups', section: 'Layout & style' },
  { id: 'spanning', title: 'Row spanning', section: 'Layout & style' },
  { id: 'layout', title: 'Row numbers, wrapping & pinned rows', section: 'Layout & style' },
  { id: 'languages', title: 'Languages & theme objects', section: 'Layout & style' },
  { id: 'rtl', title: 'Right-to-left', section: 'Layout & style' },
  { id: 'a11y', title: 'Keyboard & accessibility', section: 'Layout & style' },
  { id: 'ai-commands', title: 'Ask the grid in plain language', section: 'AI & integrations' },
  { id: 'ai-agent', title: 'AI agent with your own model', section: 'AI & integrations' },
  { id: 'mcp', title: 'MCP server for AI assistants', section: 'AI & integrations' },
];

/** Feature ids that have a live example on the Features page. */
const HAS_DEMO = new Set(['filtering', 'grouping', 'group-totals', 'pivot', 'ss-pivot', 'charts', 'formulas', 'explain', 'compare', 'smart-data', 'import', 'exports', 'infinite', 'tree', 'ss-tree', 'viewport', 'selection', 'editing', 'fill', 'drag', 'find-notes', 'views', 'components', 'master', 'pinning', 'spanning', 'layout', 'languages', 'rtl', 'a11y', 'ai-commands', 'ai-agent', 'mcp']);

function featurePage(f: (typeof FEATURES)[number]): DocPage | null {
  const g = FEATURE_GUIDES[f.id];
  if (!g) return null;
  const blocks: DocBlock[] = [];
  g.steps.forEach((s, i) => {
    blocks.push(h(`${i + 1}. ${s.title}`));
    blocks.push(p(s.body));
    if (s.code) blocks.push(code(s.code));
  });
  if (g.tryIt.length) {
    blocks.push(h('Try it'));
    blocks.push(list(g.tryIt));
  }
  if (HAS_DEMO.has(f.id)) blocks.push({ kind: 'demo', feature: f.id });
  return { slug: `feature-${f.id}`, title: f.title, section: f.section, summary: g.summary, edition: g.edition, editionNote: g.editionNote, blocks };
}

/* ------------------------------------------------------------------ *
 * Reference
 * ------------------------------------------------------------------ */

const REFERENCE: DocPage[] = [
  { slug: 'ref-options', title: 'Grid options', section: 'Reference', summary: 'Every option you can pass to createGrid or set later with setGridOption.', blocks: [{ kind: 'reference', table: 'gridOptions' }] },
  { slug: 'ref-column', title: 'Column properties', section: 'Reference', summary: 'Every property of a column definition (columnDefs and defaultColDef).', blocks: [{ kind: 'reference', table: 'colDef' }] },
  { slug: 'ref-column-group', title: 'Column group properties', section: 'Reference', summary: 'Every property of a column group (a column definition with children).', blocks: [{ kind: 'reference', table: 'colGroupDef' }] },
  { slug: 'ref-api', title: 'Grid API', section: 'Reference', summary: 'Every method on the grid object returned by createGrid.', blocks: [{ kind: 'reference', table: 'gridApi' }] },
  { slug: 'ref-events', title: 'Events', section: 'Reference', summary: 'Every event the grid fires, with the callback option that listens for it.', blocks: [{ kind: 'reference', table: 'events' }] },
];

export const DOC_PAGES: DocPage[] = [
  ...GETTING_STARTED,
  ...CORE,
  ...FEATURES.map(featurePage).filter((x): x is DocPage => !!x),
  ...REFERENCE,
];

export const DEFAULT_DOC = 'introduction';

/** Old short links and feature ids both resolve: ?p=grouping → the Grouping page. */
export function findDoc(slug: string | null): DocPage {
  if (!slug) return DOC_PAGES[0];
  return DOC_PAGES.find((d) => d.slug === slug) ?? DOC_PAGES.find((d) => d.slug === `feature-${slug}`) ?? DOC_PAGES[0];
}
