import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { parseGridCommand, applyGridActions } from '@aurum-grid/ai';
import { makeTrades, DESKS, REGIONS } from './data.js';

registerEnterprise(); // set filters and row grouping are in @aurum-grid/enterprise

// "Ask the grid": type what you want to see, in plain English.
// This runs entirely in the browser with Aurum Grid's built-in rules — no AI account, no data leaves the page.
// To use a real AI model instead, see the "AI agent with your own model" example.
export default function example(container, { theme, log }) {
  container.style.display = 'grid';
  container.style.gridTemplateRows = 'auto minmax(0, 1fr)';
  container.style.gridTemplateColumns = 'minmax(0, 1fr)';
  container.style.gap = '10px';

  // 1. A small form: one text box and a few ready-made prompts.
  const form = document.createElement('form');
  form.className = 'toolbar';
  form.setAttribute('role', 'search');
  const input = document.createElement('input');
  input.className = 'control';
  input.setAttribute('aria-label', 'Ask the grid');
  input.placeholder = 'e.g. only EMEA, sort by pnl desc';
  input.style.flex = '1 1 260px';
  const go = document.createElement('button');
  go.className = 'btn btn-primary';
  go.textContent = 'Apply';
  form.append(input, go);
  for (const prompt of ['Only FX and Rates', 'pnl over 20000', 'Group by desk', 'Top 10 by pnl', 'Reset']) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = prompt;
    chip.onclick = () => run(prompt);
    form.append(chip);
  }
  const gridEl = document.createElement('div');
  gridEl.style.minHeight = '0';
  container.append(form, gridEl);

  // 2. The grid.
  const grid = createGrid(gridEl, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    ariaLabel: 'Trades',
    rowData: makeTrades(500, 4),
    getRowId: ({ data }) => data.tradeId,
    defaultColDef: { sortable: true, filter: true, enableRowGroup: true },
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade ID' },
      { field: 'desk', filter: 'set' },
      { field: 'region', filter: 'set' },
      { field: 'trader' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', aggFunc: 'sum' },
    ],
  });

  // 3. Tell the parser about your columns (and the values it should recognise).
  const columns = [
    { field: 'desk', type: 'set', values: DESKS },
    { field: 'region', type: 'set', values: REGIONS },
    { field: 'trader', type: 'text' },
    { field: 'pnl', headerName: 'P&L', type: 'number', synonyms: ['profit', 'p&l'] },
  ];

  // 4. Turn the sentence into grid actions and apply them. Every step is reversible.
  function run(text) {
    const parsed = parseGridCommand(text, columns);
    if (parsed.kind !== 'command') {
      log(parsed.kind === 'question' ? `"${text}" is a question, not a view change. Try "only EMEA" or "sort by pnl".` : 'Type what you want to see.');
      return;
    }
    const result = applyGridActions(grid, parsed.actions, parsed.descriptions);
    log(`${text} → ${result.applied.join('; ')}`);
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    run(input.value);
  };

  return () => grid.destroy();
}
