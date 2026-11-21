/**
 * Step-by-step "how to use" for every example on the Features page. Each guide is what a developer
 * needs to add the feature to their own app: what to install, what to register, the options to set,
 * and what to try in the preview. Code snippets are minimal and match the runnable examples.
 */

export type GuideEdition = 'community' | 'enterprise';

export interface GuideStep {
  title: string;
  body: string;
  code?: string;
}

export interface FeatureGuide {
  /** One sentence: what it is and when to use it. */
  summary: string;
  edition: GuideEdition;
  /** Shown under the edition badge, e.g. which part is free. */
  editionNote?: string;
  steps: GuideStep[];
  /** What to try in the preview. */
  tryIt: string[];
}

const INSTALL_CORE: GuideStep = {
  title: 'Install',
  body: 'Add the free Community package. It has no dependencies.',
  code: 'npm install @aurum-grid/core',
};
const INSTALL_ENT: GuideStep = {
  title: 'Install and register Enterprise',
  body: 'Add the Enterprise package and call registerEnterprise() once, before you create grids. Without a licence key it runs as a 30-day trial.',
  code: `npm install @aurum-grid/core @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
registerEnterprise({ licenseKey: import.meta.env.VITE_AURUM_LICENSE });`,
};
const CREATE = (options: string): GuideStep => ({
  title: 'Create the grid',
  body: 'Give the grid a container with a height, then pass your options. The same options work in React, Angular, Vue and the web component.',
  code: `import { createGrid } from '@aurum-grid/core';

const grid = createGrid(document.querySelector('#grid'), {
${options}
});`,
});

export const FEATURE_GUIDES: Record<string, FeatureGuide> = {
  'ai-commands': {
    summary: 'Let users type what they want to see ("only EMEA, top 10 by P&L") and turn it into sorts, filters and grouping. Runs in the browser with built-in rules: no AI account and no data leaves the page.',
    edition: 'enterprise',
    steps: [
      { ...INSTALL_ENT, code: `npm install @aurum-grid/core @aurum-grid/enterprise @aurum-grid/ai\n\nimport { registerEnterprise } from '@aurum-grid/enterprise';\nregisterEnterprise();` },
      CREATE(`  rowData,\n  columnDefs: [{ field: 'desk', filter: 'set' }, { field: 'pnl', filter: 'number' }],`),
      {
        title: 'Turn text into grid actions',
        body: 'parseGridCommand understands your columns; applyGridActions applies the result and returns a description you can show.',
        code: `import { parseGridCommand, applyGridActions } from '@aurum-grid/ai';

// tell the parser your columns, and the values it should recognise
const columns = [
  { field: 'desk', type: 'set', values: ['FX', 'Rates', 'Credit'] },
  { field: 'pnl', headerName: 'P&L', type: 'number', synonyms: ['profit'] },
];
const parsed = parseGridCommand('only FX, sort by pnl desc', columns);
if (parsed.kind === 'command') applyGridActions(grid, parsed.actions, parsed.descriptions);`,
      },
    ],
    tryIt: ['Click a suggested prompt such as "Group by desk".', 'Type "pnl over 20000" and press Apply.', 'Click Reset to clear everything.'],
  },
  'ai-agent': {
    summary: 'Connect your own AI model (OpenAI-compatible, Azure, a local model) as an agent that changes the grid through checked tool calls.',
    edition: 'enterprise',
    steps: [
      { ...INSTALL_ENT, code: `npm install @aurum-grid/core @aurum-grid/enterprise @aurum-grid/ai` },
      {
        title: 'Give the model grid tools',
        body: 'gridTools(grid) exposes get_grid_schema, set_grid_state and query_grid. Every call is validated against a JSON schema, and masked columns are never sent to the model.',
        code: `import { createAgent, createOpenAIChatAdapter, gridTools } from '@aurum-grid/ai';

const agent = createAgent({
  adapter: createOpenAIChatAdapter({ endpoint: '/api/ai/chat', model: 'your-model' }),
  tools: gridTools(grid),
  approve: ({ name }) => confirm(\`Allow "\${name}"?\`), // asked only for risky tools
});
const reply = await agent.send('Show the biggest losses first');`,
      },
      { title: 'Keep keys on your server', body: 'Point endpoint at your own proxy route. Never put an AI API key in browser code.' },
    ],
    tryIt: ['Press the Ask button: a scripted model calls the tools so the example runs offline.', 'Watch the log: each tool call and whether it was allowed.'],
  },
  mcp: {
    summary: 'Let AI assistants such as Claude Desktop, Cursor or VS Code read your grid data through the Model Context Protocol, read-only by default.',
    edition: 'enterprise',
    steps: [
      { title: 'Save your data as JSON or CSV', body: 'An array of row objects, or a CSV file with a header row.' },
      {
        title: 'Add the server to your AI app',
        body: 'In the app\'s MCP settings, add this entry. Use an absolute path.',
        code: `{
  "mcpServers": {
    "trades": { "command": "npx", "args": ["@aurum-grid/mcp", "--data", "/abs/path/trades.json"] }
  }
}`,
      },
      { title: 'Ask questions', body: 'The assistant can list columns, filter, group and total. Add --allow-write only if it may change rows (in memory, never the file).' },
    ],
    tryIt: ['Read the messages: each → is a request from the AI app, each ← is the server\'s answer.', 'The last call asks for a column that does not exist and is refused.'],
  },
  import: {
    summary: 'Turn CSV or Excel files into a typed, editable grid, and save changes to a REST endpoint.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      {
        title: 'Build a grid from a file',
        body: 'parseDelimited reads CSV/TSV; buildImportedGrid detects column types (numbers with commas, dates) and returns columnDefs and rowData.',
        code: `import { parseDelimited, buildImportedGrid } from '@aurum-grid/enterprise';

const [header, ...rows] = parseDelimited(csvText);
const imported = buildImportedGrid(header, rows, { fileName: 'trades.csv', fileType: 'csv' });
createGrid(el, { rowData: imported.rowData, columnDefs: imported.columnDefs });`,
      },
      {
        title: 'Save edits (optional)',
        body: 'createGridSync posts the grid once, then sends debounced updates.',
        code: `const sync = createGridSync({ endpoint: '/api/grids', debounceMs: 400 });
await sync.create(imported.payload);`,
      },
    ],
    tryIt: ['Edit a cell and watch the sync status in the log.', 'Try the Import page for drag-and-drop of your own file.'],
  },
  exports: {
    summary: 'Download what the user sees (current sort, filters and columns) as CSV, JSON or XML, as a styled Excel file with images, or as a PDF in any language with your own font and logo.',
    edition: 'community',
    editionNote: 'CSV, JSON and XML are free. Excel (.xlsx) and PDF need Enterprise.',
    steps: [
      INSTALL_CORE,
      {
        title: 'Export',
        body: 'Exports follow the grid\'s current state. Cells starting with = + - @ are escaped so spreadsheets don\'t run them as formulas.',
        code: `grid.exportDataAsCsv({ fileName: 'trades.csv' });
const json = grid.getDataAsJson();

// Enterprise:
grid.exportDataAsExcel({ fileName: 'trades.xlsx', sheetName: 'Trades' });`,
      },
      {
        title: 'Images, logos and any language (Enterprise)',
        body: 'Put an image in any cell, header or footer. For PDF, give your own TrueType (.ttf) or OpenType (.otf) fonts: Arabic, Hebrew, Cyrillic, Greek and more are embedded (only the letters used), with right-to-left text in reading order. Register several fonts and each piece of text uses the one that has its letters.',
        code: `grid.exportDataAsExcel({
  addImageToCell: (rowIndex, column, value) =>
    column.getColId() === 'country' ? { image: { id: value, base64: flags[value], imageType: 'png', width: 20, height: 12 }, value } : undefined,
});
grid.exportDataAsPdf({
  fonts: [{ family: 'Noto Sans', faces: [{ data: await (await fetch('/NotoSans.ttf')).arrayBuffer() }] }],
  defaultCellStyle: { fontFamily: 'Noto Sans' },
  headerFooterConfig: { all: { header: [{ value: 'Acme Ltd', image: { id: 'logo', base64: logo, imageType: 'png', height: 14 } }] } },
});`,
      },
      {
        title: 'Hindi, Kannada, Tamil, Thai and other complex scripts (Enterprise)',
        body: 'Turn on full text shaping once (it uses the free harfbuzzjs package, loaded only when you call this). Conjuncts, vowel signs and stacked marks then come out right, and copy and search work in the PDF. It also makes .otf fonts embed only the letters used. With a Content-Security-Policy, add \'wasm-unsafe-eval\' to script-src.',
        code: `npm install harfbuzzjs

import * as harfbuzz from 'harfbuzzjs';
import subsetWasm from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url'; // Vite; or serve the file and pass its URL
import { enablePdfShaping } from '@aurum-grid/enterprise';
await enablePdfShaping({ harfbuzz, subsetWasm });

grid.exportDataAsPdf({ fonts: [
  { family: 'Noto Sans Devanagari', faces: [{ data: devanagariTtf }] },
  { family: 'Noto Sans Kannada', faces: [{ data: kannadaTtf }] },
] });`,
      },
    ],
    tryIt: ['The log shows the first CSV lines.', 'Click "PDF in any language, with a logo": the title is in five scripts, the subtitle in Hindi and Kannada.', 'Right-click a cell and choose Export.'],
  },
  infinite: {
    summary: 'Load rows page by page from your server as the user scrolls. Good for long, flat lists.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  rowModelType: 'infinite',
  cacheBlockSize: 100,
  datasource: {
    getRows: async ({ startRow, endRow, sortModel, filterModel, successCallback, failCallback }) => {
      try {
        const res = await fetch(\`/api/trades?from=\${startRow}&to=\${endRow}\`);
        const { rows, total } = await res.json();
        successCallback(rows, total);
      } catch { failCallback(); }
    },
  },
  columnDefs: [{ field: 'tradeId' }, { field: 'pnl' }],`),
      { title: 'Sort and filter on the server', body: 'sortModel and filterModel arrive with each request. Apply them in your query. Need grouping or aggregation on the server? Use the server-side row model (Enterprise).' },
    ],
    tryIt: ['Scroll fast: placeholder rows appear and fill in as blocks load.', 'Sort a column: the cache reloads from the start.'],
  },
  datasource: {
    summary: 'For data sets too large to send to the browser: the grid asks your server for one block of rows at a time, and grouping, sorting, filtering and totals run on the server. A group\'s rows are fetched only when it is opened.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowModelType: 'serverSide',
  cacheBlockSize: 100,
  columnDefs: [
    { field: 'region', rowGroup: true, hide: true },
    { field: 'status', filter: 'set' },
    { field: 'exposure', aggFunc: 'sum' },
    { field: 'caseId' },
  ],
  getRowId: ({ data, parentKeys }) => [...(parentKeys ?? []), data.caseId ?? data.region].join('/'),
  serverSideDatasource: {
    getRows: async ({ request, success, fail }) => {
      try {
        const res = await fetch('/api/cases', { method: 'POST', body: JSON.stringify(request) });
        const { rows, total } = await res.json();
        success({ rowData: rows, rowCount: total });
      } catch { fail(); }
    },
  },`),
      {
        title: 'Answer the request on your server',
        body: 'The request has startRow / endRow, rowGroupCols, groupKeys (the group being opened; [] is the top level), valueCols with their aggFunc, sortModel and filterModel. While groupKeys is shorter than rowGroupCols, return one row per group with its totals (and childCount); otherwise return the leaf rows.',
        code: `-- groupKeys = [], rowGroupCols = [region]  → top-level groups
SELECT region, COUNT(*) AS "childCount", SUM(exposure) AS exposure
FROM cases WHERE <filters> GROUP BY region ORDER BY region
LIMIT :endRow - :startRow OFFSET :startRow;`,
      },
      {
        title: 'Keep the server safe',
        body: 'Everything in the request comes from the browser, so treat it as untrusted: bind group keys and filter values as query parameters (never paste them into SQL), check every colId and field against an allow-list of your column names before using it in ORDER BY or GROUP BY, cap endRow - startRow, and apply the user\'s own data permissions on the server: the grid only shows what you return.',
      },
    ],
    tryIt: ['Open the Big data page: a million rows, grouped and totalled on the server model.', 'See "Server-side tree & transactions" and "Server-side pivoting" for the other server modes.'],
  },
  tree: {
    summary: 'Show hierarchies (files, org charts, accounts) where each row says where it sits.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  treeData: true,
  getDataPath: (row) => row.path, // ['Company', 'Sales', 'EMEA']
  groupDefaultExpanded: -1,        // open every level
  autoGroupColumnDef: { headerName: 'Name' },
  columnDefs: [{ field: 'size', aggFunc: 'sum' }],`),
      { title: 'Load folders from a server instead?', body: 'For deep or very large trees use server-side tree data: see "Server-side tree & transactions".' },
    ],
    tryIt: ['Open and close folders with the mouse, or with ←/→ on the keyboard.', 'Folder sizes are sums of their files.'],
  },
  'ss-tree': {
    summary: 'Load each folder of a tree from your server when it is opened, and apply live changes to loaded rows without reloading.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowModelType: 'serverSide',
  treeData: true,
  isServerSideGroup: (data) => data.isFolder,
  getServerSideGroupKey: (data) => data.id,
  getRowId: ({ data, parentKeys = [] }) => [...parentKeys, data.id].join('/'),
  serverSideDatasource: {
    getRows: async ({ request, success, fail }) => {
      // request.groupKeys is the folder path being opened ([] = top level)
      const rows = await api.children(request.groupKeys);
      success({ rowData: rows, rowCount: rows.length });
    },
  },`),
      {
        title: 'Apply server pushes',
        body: 'When your server says a row changed (for example over a WebSocket), update just that row. Use the async version for busy feeds.',
        code: `grid.applyServerSideTransaction({ route: ['Technology'], update: [row] });
grid.applyServerSideTransactionAsync({ route: ['Technology'], add: [newRow] });`,
      },
    ],
    tryIt: ['Open Technology: the log shows one request for that folder.', 'Press "Platform +1": the cell updates and flashes without a reload.'],
  },
  viewport: {
    summary: 'For live data (prices, order books, monitoring): the grid tells your server which rows are on screen, and the server pushes updates for only those rows.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowModelType: 'viewport',
  viewportRowModelPageSize: 10,
  viewportRowModelBufferSize: 10,
  viewportDatasource: {
    init({ setRowCount, setRowData }) {
      socket.on('count', setRowCount);
      socket.on('rows', setRowData); // { [rowIndex]: rowData }
    },
    setViewportRange(first, last) { socket.emit('subscribe', { first, last }); },
    destroy() { socket.close(); },
  },
  enableCellChangeFlash: true,`),
    ],
    tryIt: ['Watch prices tick on the visible rows.', 'Scroll: the server switches to the new range and only those rows update.'],
  },
  grouping: {
    summary: 'Group rows by one or more columns with totals per group; users can drag columns into the group bar.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowGroupPanelShow: 'always',
  groupDefaultExpanded: 1,
  defaultColDef: { enableRowGroup: true },
  columnDefs: [
    { field: 'desk', rowGroup: true, hide: true },
    { field: 'region', rowGroup: true, hide: true },
    { field: 'pnl', aggFunc: 'sum' },
    { field: 'price', aggFunc: 'avg' },
  ],`),
    ],
    tryIt: ['Drag the Currency header into the bar above the grid.', 'Remove a group by clicking × on its chip.', 'Use Expand all / Collapse all from the right-click menu.'],
  },
  pivot: {
    summary: 'Turn values of one column into columns (regions across, desks down) with totals.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  columnDefs: [{ field: 'desk' }, { field: 'region' }, { field: 'pnl' }],
  onGridReady: ({ api }) => api.setPivotMode(true, {
    rows: ['desk'], columns: ['region'],
    values: [{ colId: 'pnl', aggFunc: 'sum' }], totals: true,
  }),`),
      { title: 'Data on a server?', body: 'Use server-side pivoting so the database does the totals: see "Server-side pivoting".' },
    ],
    tryIt: ['Sort by a region column.', 'Change what is pivoted by calling api.setPivotMode(true, { … }) again.'],
  },
  'ss-pivot': {
    summary: 'Pivot millions of rows by letting your server (or SQL) do the aggregation; the grid builds the column groups from what it returns.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowModelType: 'serverSide',
  pivotMode: true,
  columnDefs: [
    { field: 'desk', rowGroup: true, hide: true },
    { field: 'region', pivot: true },
    { field: 'pnl', aggFunc: 'sum' },
  ],
  serverSideDatasource,`),
      {
        title: 'Return pivot result fields',
        body: 'The request carries pivotMode and pivotCols. Return one field per pivot value and value column, joined with "_", and list them.',
        code: `success({
  rowData: [{ desk: 'FX', EMEA_pnl: 1200, APAC_pnl: -40 }],
  rowCount: 1,
  pivotResultFields: ['EMEA_pnl', 'APAC_pnl'],
});`,
      },
    ],
    tryIt: ['Turn Pivot mode off and on: the original columns come back.', 'Open a desk: the server is asked for that group only.'],
  },
  charts: {
    summary: 'Chart the rows a user picks, or any range, with a right-click "Chart" menu. Charts follow the grid as it changes.',
    edition: 'enterprise',
    steps: [
      { ...INSTALL_ENT, code: `npm install @aurum-grid/core @aurum-grid/enterprise @aurum-grid/charts` },
      {
        title: 'Add a linked chart and the chart menu',
        body: 'createGridChart draws from the selection, a range or all rows; enableChartMenu adds every chart type to the right-click menu.',
        code: `import { createGridChart, enableChartMenu } from '@aurum-grid/charts';

createGridChart(grid, chartEl, { categoryColId: 'desk', valueColIds: ['pnl'], type: 'column', source: 'selection' });
enableChartMenu(grid, { categoryColId: 'desk', valueColIds: ['pnl'] });`,
      },
    ],
    tryIt: ['Tick more rows: the chart updates.', 'Right-click the grid → Chart → pick a type.', 'Pick Combination: in Set up, give each series its own type (column, line, area, stacked) and axis.'],
  },
  formulas: {
    summary: 'Formula columns (=quantity*price), cell formulas typed into any cell (=SUM(C1:C5)), and a dialog where users add their own calculated columns. No eval: formulas are parsed and checked.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  cellFormulas: true,            // cells starting with "=" are worked out
  enableCalculatedColumns: true, // column menu → Add calculated column…
  columnDefs: [
    { field: 'quantity', editable: true },
    { field: 'price', editable: true },
    { colId: 'total', headerName: 'Total', formula: '=ROUND(quantity*price, 2)' },
    { field: 'check', editable: true },
  ],`),
      {
        title: 'Add a column from code (optional)',
        body: 'The same as the dialog. A bad formula throws, so check it first.',
        code: `grid.addCalculatedColumn({ headerName: 'Margin', formula: 'ROUND((price - cost) / price, 3)' });`,
      },
      {
        title: 'Know the rules',
        body: 'In cell formulas, A1 references use the columns in definition order and the rows in rowData order (sorting does not change them). Errors show as #REF!, #DIV/0!, #CYCLE! or #NAME?.',
      },
    ],
    tryIt: ['Edit a quantity: Total recalculates and flashes.', 'Double-click a Notes cell and type =SU — the formula editor suggests SUM and shows the result as you type.', 'Open a column menu → Add calculated column…'],
  },
  explain: {
    summary: 'Show how any total, subtotal, pivot cell or formula got its value: the rows or cells that went in, largest first, and a check that they add up. An Aurum Grid extra.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  columnDefs: [
    { field: 'desk', rowGroup: true, hide: true },
    { field: 'pnl', aggFunc: 'sum' },
    { colId: 'notional', formula: '=quantity*price', aggFunc: 'sum' },
  ],
  grandTotalRow: 'pinnedBottom',`),
      {
        title: 'Right-click, or call it yourself',
        body: '"Explain this number" is in the context menu of every cell it can explain. Set suppressExplainCell: true to hide it.',
        code: `const ex = grid.explainCell({ rowNode, colKey: 'pnl' });
// { kind: 'aggregate', summary: 'Sum of P&L over 48 rows in FX', parts: [...], checks: '48 values add up to 1,204,330' }
grid.showCellExplanation({ rowNode, colKey: 'pnl' }); // the panel next to the cell`,
      },
    ],
    tryIt: ['Read the panel that opens on the first desk, then click a trade in it to go to that row.', 'Right-click the pinned grand total → Explain this number.', 'Right-click a Notional cell to see the formula and the values it used.'],
  },
  compare: {
    summary: 'Reconcile the grid against earlier data (yesterday\'s file, a saved copy): changed cells, new rows and removed rows are marked, counted in the status bar and exportable. An Aurum Grid extra.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  getRowId: ({ data }) => data.tradeId, // rows are matched by id
  statusBar: true,
  columnDefs,
  rowData: today,`),
      {
        title: 'Compare, export the differences, stop comparing',
        body: 'Numbers within the tolerance count as equal. The comparison stays live as rows are edited or updated.',
        code: `const result = grid.compareWith(yesterday, { tolerance: 0.01 });
// { added: ['T-100060'], removed: [...], changed: [{ rowId, colId, before, after }], changedRows, unchanged }
const csv = grid.getComparisonCsv();
grid.clearComparison();`,
      },
    ],
    tryIt: ['Hover an amber cell to see yesterday\'s value.', 'Scroll to the bottom: the removed trade is struck through.', 'Edit a P&L back to its old value: the mark goes away.'],
  },
  'smart-data': {
    summary: 'Tools your users see straight away: colour rules (highlights, data bars, colour scales, icons) set up from the column menu, column insights (blanks, repeats, spread, top values; click to filter) and a data check that finds problems and takes you to them. An Aurum Grid extra.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  statusBar: true,
  columnDefs,
  rowData,
  // optional: rules to start with (users add their own from the column menu; saved with getState())
  formatRules: [
    { colId: 'quantity', type: 'dataBar' },
    { colId: 'pnl', type: 'colorScale' },
    { colId: 'pnl', type: 'greaterThan', value: 50000, style: { background: '#d1fae5', bold: true } },
    { colId: 'status', type: 'equals', value: 'Cancelled', style: { color: '#b42318' }, applyToRow: true },
  ],`),
      {
        title: 'Column insights and the data check from code',
        body: 'Both are also in the menus: Column insights and Colour rules… in every column menu, Check data in the right-click menu. Set suppressSmartDataMenu: true to hide them.',
        code: `const profile = grid.getColumnProfile('pnl');
// { rows, blanks, distinct, duplicateValues, type, numbers: { min, max, mean, median, sum, stdDev }, top, histogram }
const issues = grid.checkDataQuality({ required: ['trader'], unique: ['tradeId'] });
// [{ kind: 'duplicate', colId: 'tradeId', rowIds: [...], message: 'Trade: 1 values appear more than once' }, ...]
grid.showDataQuality({ required: ['trader'], unique: ['tradeId'] }); // panel + marked cells`,
      },
    ],
    tryIt: ['Open the Desk column menu → Column insights, then click "Rates" to filter to it.', 'Open the P&L menu → Colour rules… → Greater than 50000.', 'Right-click any cell → Check data, then click a problem to go to it.'],
  },
  'group-totals': {
    summary: 'Subtotal rows, one group column per level, date grouping by month, Show Values As percentages, totals you can edit, and dragging rows between groups.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  groupDisplayType: 'multipleColumns', // or 'singleColumn' | 'groupRows'
  groupTotalRow: 'bottom',             // a subtotal under each open group
  grandTotalRow: 'pinnedBottom',
  rowDragManaged: true,
  rowDragRegroup: true,                // drop rows into another group
  columnDefs: [
    { field: 'desk', rowGroup: true, hide: true },
    { field: 'tradeDate', rowGroup: true, hide: true, groupInterval: 'month' },
    { field: 'tradeId', rowDrag: true },
    { field: 'pnl', aggFunc: 'sum', groupRowEditable: true },
    { colId: 'share', field: 'pnl', aggFunc: 'sum', showValuesAs: 'percentOfGrandTotal' },
  ],`),
      {
        title: 'Hide open parents (optional)',
        body: "With 'multipleColumns', groupHideOpenParents: true hides an open group's own row and shows its name on its first child.",
        code: `groupHideOpenParents: true,`,
      },
    ],
    tryIt: ['Double-click a month total in the P&L column and type a new number: the trades change in proportion.', 'Drag a trade by its handle into another month.', 'Open the Share column menu → Show values as → % of parent group total.'],
  },
  layout: {
    summary: 'Row numbers with a row resizer, text that wraps with rows that grow, wrapped headers, cells that span columns, full-width rows, and rows pinned above and below the body.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  rowNumbers: { enableRowResizer: true },
  pinnedTopRowData: [{ tradeId: 'Target', pnl: 250000 }],
  pinnedBottomRowData: [{ tradeId: 'Total', pnl: total }],
  enableRowPinning: true,             // right-click → Pin row to top / bottom
  isFullWidthRow: ({ rowNode }) => !!rowNode.data?.section,
  fullWidthCellRenderer: ({ data }) => data.section,
  columnDefs: [
    { field: 'trader', colSpan: ({ data }) => (data?.status === 'Cancelled' ? 2 : 1) },
    { field: 'note', wrapText: true, autoHeight: true, wrapHeaderText: true, autoHeaderHeight: true },
  ],`),
      {
        title: 'Change a row height from code (optional)',
        body: 'Set it on the row, then let the grid lay the rows out again. resetRowHeights() undoes every change.',
        code: `grid.getRowNode('T-100004').setRowHeight(80);
grid.onRowHeightChanged();`,
      },
    ],
    tryIt: ['Scroll: the target and total rows stay in place.', 'Right-click a row → Pin row to top.', 'Drag the bottom edge of a row number to make that row taller.'],
  },
  components: {
    summary: 'Use your own header, filter, floating filter, tooltip, overlay, status-bar and tool-panel components. They are classes with init / getGui / destroy (or functions), so any framework can supply them.',
    edition: 'community',
    editionNote: 'Custom side-bar tool panels need Enterprise (the side bar is an Enterprise feature).',
    steps: [
      INSTALL_CORE,
      {
        title: 'Write a filter',
        body: 'A filter says whether it is active, which rows pass, and how to save and restore its model.',
        code: `class BetweenFilter {
  init(p) { this.p = p; this.min = null; this.el = document.createElement('input'); /* call p.filterChangedCallback() on input */ }
  getGui() { return this.el; }
  isFilterActive() { return this.min != null; }
  doesFilterPass({ node }) { return this.p.getValue(node) >= this.min; }
  getModel() { return this.isFilterActive() ? { min: this.min } : null; }
  setModel(m) { this.min = m?.min ?? null; }
}`,
      },
      CREATE(`  statusBar: { statusPanels: [{ statusPanel: 'agTotalAndFilteredRowCountComponent' }, { statusPanel: MyPanel, align: 'right' }] },
  noRowsOverlayComponent: NothingHere,
  columnDefs: [
    { field: 'pnl', headerComponent: MoneyHeader, filter: BetweenFilter, tooltipComponent: TradeTip },
  ],`),
      {
        title: 'In React, Vue or Angular',
        body: 'Wrap your framework component; it receives the same params as props (Vue / Angular: a params input).',
        code: `import { reactComponent, reactFilter } from '@aurum-grid/react';
{ field: 'pnl', headerComponent: reactComponent(MoneyHeader),
  filter: reactFilter(Between, { doesFilterPass: ({ model, value }) => value >= model.min }) }`,
      },
    ],
    tryIt: ['Click the £ P&L header to sort.', 'Open the P&L filter and type a minimum: the status bar shows the P&L in view.', 'Hover a trade id for the custom tooltip.'],
  },
  'find-notes': {
    summary: 'Find across every cell, a quick access toolbar of one-click actions, notes on any cell, renaming columns in place and selecting whole columns.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  findBar: true,                          // Ctrl+F, Enter / F3 for the next match
  quickAccessToolbar: { items: ['undo', 'redo', 'find', 'clearFilters', 'exportCsv'] },
  cellNotes: { author: 'You' },           // right-click a cell → Add note…
  columnSelection: true,                  // Ctrl+Space or Alt+click a header
  defaultColDef: { editableHeader: true }, // double-click a header to rename`),
      {
        title: 'Search from your own UI (optional)',
        body: 'Set the text, then move between matches. Notes are saved in getState() with the rest of the grid state.',
        code: `grid.setGridOption('findSearchValue', 'Rossi');
grid.findNext();
grid.findGetTotalMatches();           // e.g. 37
grid.setCellNote('T-100003', 'pnl', 'Includes a one-off fee');`,
      },
    ],
    tryIt: ['Press Enter in the find bar to jump to the next “Rossi”.', 'Right-click a P&L cell → Add note…, then hover it.', 'Double-click the Desk header and rename it.'],
  },
  languages: {
    summary: 'Every built-in word (menus, filters, status bar, pager, screen-reader text) in your users\' language, and theme objects you can tune with withParams().',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  localeText: LOCALE_DE, // or LOCALE_FR, LOCALE_ES, or your own { key: 'text' }
  theme: themeLight.withParams({ accentColor: '#0f766e', headerBackgroundColor: '#ecfdf5', spacing: 9 }),`),
      {
        title: 'Translate on the fly (optional)',
        body: 'getLocaleText is called for every string, with the key and the English default. LOCALE_EN lists every key.',
        code: `getLocaleText: ({ key, defaultValue }) => i18n.t(\`grid.\${key}\`, { defaultValue }),`,
      },
    ],
    tryIt: ['Pick Deutsch, then open a column menu.', 'Open the Desk filter: the multi filter shows rules and a value list in the chosen language.', 'Press Brand theme.'],
  },
  filtering: {
    summary: 'Text, number and date filters that open from each column header\'s funnel icon, an optional filter row under the headers, and a quick filter that searches every column.',
    edition: 'community',
    editionNote: 'The set filter (pick values from a list) needs Enterprise.',
    steps: [
      INSTALL_CORE,
      CREATE(`  defaultColDef: { sortable: true, filter: true }, // click a header's funnel to filter
  // optional: floatingFilter: true adds an always-visible filter row under the headers
  columnDefs: [
    { field: 'desk', filter: 'text' },
    { field: 'pnl', filter: 'number' },
    { field: 'tradeDate', filter: 'date' },
  ],`),
      {
        title: 'Filter from code',
        body: 'Filter models are plain JSON, so you can save them, share them and load them later.',
        code: `grid.setFilterModel({ pnl: { filterType: 'number', type: 'greaterThan', filter: 0 } });
grid.setGridOption('quickFilterText', 'emea');`,
      },
    ],
    tryIt: ['Type in a filter box under a header.', 'Open a column\'s filter for more conditions, and combine two with AND / OR.'],
  },
  views: {
    summary: 'Let users save the way they set up a grid (columns, sort, filters, grouping) by name, and share it as a link.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  gridKey: 'trades', // views are stored per gridKey
  columnDefs,
  rowData,`),
      {
        title: 'Save, apply and share',
        body: 'Views are kept in localStorage by default; pass viewStorage to store them elsewhere.',
        code: `grid.saveView('Top EMEA P&L');
grid.applyView('Top EMEA P&L');
const token = grid.exportView('Top EMEA P&L'); // put it in a link
grid.importView(token, { apply: true });`,
      },
    ],
    tryIt: ['The log lists the saved view.', 'Change the sort, then run grid.applyView(\'Top EMEA P&L\') in the Code tab to get it back.'],
  },
  selection: {
    summary: 'Row selection with checkboxes, Excel-style cell ranges, and live Sum / Avg / Count of the range in the status bar.',
    edition: 'enterprise',
    editionNote: 'Row selection and checkboxes are free. Cell ranges and the range totals need Enterprise.',
    steps: [
      INSTALL_ENT,
      CREATE(`  rowSelection: 'multiple',
  statusBar: true,
  columnDefs: [
    { field: 'tradeId', checkboxSelection: true, headerCheckboxSelection: true },
    { field: 'quantity' },
    { field: 'pnl' },
  ],
  onSelectionChanged: (e) => console.log(e.api.getSelectedRows()),`),
    ],
    tryIt: ['Drag across cells to select a range; the status bar shows its totals.', 'Shift+click to extend, Ctrl/Cmd+C to copy (pastes cleanly into Excel).'],
  },
  editing: {
    summary: 'Edit cells with text, number, date and select editors, with validation, undo / redo and change flashes.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  undoRedoCellEditing: true,
  enableCellChangeFlash: true,
  columnDefs: [
    { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values: ['Booked', 'Settled'] } },
    { field: 'quantity', editable: true, validator: (v) => (v > 0 ? null : 'Must be positive') },
  ],
  onCellValueChanged: (e) => save(e.data),`),
      { title: 'Paste from Excel', body: 'Ctrl/Cmd+V pastes a block from Excel or Google Sheets. Each value goes through your parser and validator, and the paste is one undo step.' },
    ],
    tryIt: ['Double-click a Quantity cell and type -5: the message explains why it is refused.', 'Ctrl/Cmd+Z undoes, Ctrl/Cmd+Y redoes.'],
  },
  fill: {
    summary: 'Drag the corner of a selection to continue a series (1, 2 → 3, 4…) or copy values, like Excel.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  enableFillHandle: true,
  undoRedoCellEditing: true,
  columnDefs: [{ field: 'week', editable: true }, { field: 'forecast', editable: true }],`),
      { title: 'Listen for fills (optional)', body: 'Each value goes through the column\'s parser, validator and editable rule.', code: `grid.addEventListener('fillEnd', (e) => console.log(e.applied, 'cells filled'));` },
    ],
    tryIt: ['Select the first two Forecast cells, then drag the small square at the corner down.', 'Hold Alt while dragging to copy instead of continuing the series.', 'Ctrl+D fills down; one Ctrl+Z undoes the whole fill.'],
  },
  drag: {
    summary: 'Let users reorder rows by dragging a handle (with the mouse, or with the keyboard).',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  rowDragManaged: true,
  columnDefs: [{ field: 'task', rowDrag: true }, { field: 'owner' }],
  onRowDragEnd: (e) => saveOrder(e.api.getRowData()),`),
    ],
    tryIt: ['Drag a row by its handle.', 'Keyboard: focus a cell in the row and press Alt+Shift+↑ or Alt+Shift+↓.'],
  },
  master: {
    summary: 'Expand a row to show details underneath: another grid, a form or any HTML.',
    edition: 'enterprise',
    steps: [
      INSTALL_ENT,
      CREATE(`  masterDetail: true,
  detailRowHeight: 170,
  detailCellRenderer: ({ data }) => {
    const el = document.createElement('div');
    const detail = createGrid(el, { rowData: data.lines, columnDefs: [{ field: 'sku' }, { field: 'qty' }] });
    return { element: el, destroy: () => detail.destroy() };
  },`),
    ],
    tryIt: ['Click the arrow at the start of an order row.', 'The detail grid is a full grid: sort it, resize it, select in it.'],
  },
  pinning: {
    summary: 'Keep key columns in view while scrolling, and group related columns under a shared header.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  columnDefs: [
    { field: 'tradeId', pinned: 'left' },
    { headerName: 'Economics', children: [{ field: 'quantity' }, { field: 'price' }] },
    { field: 'pnl', pinned: 'right' },
  ],`),
    ],
    tryIt: ['Scroll sideways: pinned columns stay put.', 'Drag a header to move it; drag its edge to resize; double-click the edge to fit.'],
  },
  spanning: {
    summary: 'Merge equal neighbouring cells into one tall cell, for reports grouped by a column.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  enableCellSpan: true,
  columnDefs: [
    { field: 'desk', spanRows: true },
    // your own rule: merge regions only inside the same desk
    { field: 'region', spanRows: ({ valueA, valueB, nodeA, nodeB }) => valueA === valueB && nodeA.data.desk === nodeB.data.desk },
    { field: 'pnl' },
  ],`),
      { title: 'Sort first', body: 'Spanning merges neighbours, so sort by the spanned columns for the clearest result. Screen readers hear the span through aria-rowspan.' },
    ],
    tryIt: ['Look at Desk and Region: each value appears once for its whole block of rows.', 'Scroll down: the next desk starts a new merged cell.'],
  },
  rtl: {
    summary: 'Right-to-left layout for Arabic, Hebrew, Persian and Urdu: columns, pinning, scrolling and arrow keys all mirror.',
    edition: 'community',
    steps: [INSTALL_CORE, CREATE(`  enableRtl: true,\n  columnDefs,\n  rowData,`)],
    tryIt: ['Press → and ←: focus follows the reading direction.', 'Resize a column from its left edge.'],
  },
  a11y: {
    summary: 'Built for keyboards and screen readers: full ARIA grid roles, announcements for sorts, filters and edits, and themes that pass WCAG 2.2 AA contrast.',
    edition: 'community',
    steps: [
      INSTALL_CORE,
      CREATE(`  ariaLabel: 'Trades', // name the grid for screen readers
  columnDefs,
  rowData,`),
      { title: 'Nothing else to set up', body: 'Keyboard navigation, focus management and announcements are on by default. The High contrast theme and reduced motion follow the user\'s system settings.' },
    ],
    tryIt: ['Tab into the grid and use the arrow keys, Home/End and Page Up/Down.', 'Press Enter to edit and Escape to cancel.', 'Turn on a screen reader (VoiceOver, NVDA) and sort a column.'],
  },
};
