import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Colour rules, column insights and a data check, all from the column menu with no code.
// Rules can also be set in code (below) and are saved with the grid's state.
export default function example(container, { theme, log }) {
  const rows = makeTrades(120, 33);
  // a few real-world problems for the data check to find
  rows[7].trader = '';
  rows[12].tradeId = rows[11].tradeId;
  rows[20].desk = 'Rates ';
  rows[31].pnl = 'n/a';
  const grid = createGrid(container, {
    theme,
    rowData: rows,
    autoSizeStrategy: { type: 'fitGridWidth' },
    statusBar: true,
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade' },
      { field: 'trader' },
      { field: 'desk', filter: 'set' },
      { field: 'quantity', type: 'numericColumn' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn' },
      { field: 'status', filter: 'set' },
    ],
    formatRules: [
      { colId: 'quantity', type: 'dataBar' },
      { colId: 'pnl', type: 'colorScale' },
      { colId: 'pnl', type: 'iconSet', icons: 'arrows' },
      { colId: 'status', type: 'equals', value: 'Cancelled', style: { color: '#b42318', italic: true }, applyToRow: true },
    ],
  });
  const p = grid.getColumnProfile('desk');
  log(`Desk: ${p.distinct} desks, most common ${p.top[0].label} (${p.top[0].count} trades)`);
  const issues = grid.checkDataQuality({ required: ['trader'], unique: ['tradeId'] });
  log(`Data check: ${issues.map((i) => i.message).join(' · ')}`);
  return () => grid.destroy();
}
