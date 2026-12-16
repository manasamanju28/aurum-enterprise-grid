import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { createAgent, createOpenAIChatAdapter, gridTools } from '@aurum-grid/ai';
import { makeTrades } from './data.js';

registerEnterprise(); // set filters and row grouping are in @aurum-grid/enterprise

// An AI agent that changes the grid by calling tools — with YOUR model.
//
// How it works:
//  • gridTools(grid) gives the model three tools: get_grid_schema, set_grid_state, query_grid.
//  • Every tool call is checked against a JSON schema before it runs.
//  • Masked columns are never sent to the model.
//  • Point `endpoint` at your own proxy (keep API keys on your server, never in the browser).
//
// This preview uses a tiny scripted "model" so it runs without an account. Swap in the
// commented adapter to use any OpenAI-compatible endpoint (OpenAI, Azure OpenAI, a local model…).
export default function example(container, { theme, log }) {
  container.style.display = 'grid';
  container.style.gridTemplateRows = 'auto minmax(0, 1fr)';
  container.style.gridTemplateColumns = 'minmax(0, 1fr)';
  container.style.gap = '10px';
  const bar = document.createElement('div');
  bar.className = 'toolbar';
  const ask = document.createElement('button');
  ask.className = 'btn btn-primary';
  ask.textContent = 'Ask: "Show the biggest losses first"';
  bar.append(ask);
  const gridEl = document.createElement('div');
  gridEl.style.minHeight = '0';
  container.append(bar, gridEl);

  const grid = createGrid(gridEl, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    ariaLabel: 'Trades',
    rowData: makeTrades(300, 9),
    defaultColDef: { sortable: true, filter: true, enableRowGroup: true },
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade ID' },
      { field: 'desk', filter: 'set', enableRowGroup: true },
      { field: 'trader', mask: 'initials' }, // masked: the agent can't read these values
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', filter: 'number', aggFunc: 'sum' },
    ],
  });

  // --- Real model (uncomment and remove the scripted adapter below) ---
  // const adapter = createOpenAIChatAdapter({
  //   endpoint: 'https://your-proxy.example.com/v1/chat/completions',
  //   model: 'your-model-id',
  // });

  // --- Scripted stand-in so this example runs offline ---
  let turn = 0;
  const adapter = {
    name: 'scripted demo model',
    chat: async () => {
      turn += 1;
      if (turn === 1) return { toolCalls: [{ id: 'c1', name: 'get_grid_schema', arguments: {} }] };
      if (turn === 2) return { toolCalls: [{ id: 'c2', name: 'set_grid_state', arguments: { state: { filter: { pnl: { type: 'number', operator: 'lessThan', value: 0 } }, sort: [{ colId: 'pnl', sort: 'asc' }] } } }] };
      return { text: 'Filtered to losing trades and sorted the biggest losses first.' };
    },
  };

  const agent = createAgent({
    adapter,
    tools: gridTools(grid),
    approve: ({ name }) => window.confirm(`Allow the AI to run "${name}"?`), // only asked for risky tools
    onEvent: (e) => { if (e.type === 'tool') log(`tool ${e.name} → ${e.error ? 'refused: ' + e.error : 'ok'}`); },
  });

  ask.onclick = async () => {
    turn = 0;
    ask.disabled = true;
    try {
      log(`AI: ${await agent.send('Show the biggest losses first')}`);
    } finally {
      ask.disabled = false;
    }
  };

  return () => grid.destroy();
}
