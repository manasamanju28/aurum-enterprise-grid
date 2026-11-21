import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Explain this number: right-click any total, subtotal, pivot cell or formula and choose
// "Explain this number" to see the rows (or cells) that went into it, largest first.
export default function example(container, { theme, log }) {
  const money = (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : '');
  const grid = createGrid(container, {
    theme,
    rowData: makeTrades(240, 21),
    getRowId: ({ data }) => data.tradeId,
    autoSizeStrategy: { type: 'fitGridWidth' },
    groupDefaultExpanded: 1,
    grandTotalRow: 'pinnedBottom',
    columnDefs: [
      { field: 'desk', rowGroup: true, hide: true },
      { field: 'tradeId', headerName: 'Trade' },
      { field: 'trader' },
      { field: 'quantity', type: 'numericColumn', aggFunc: 'sum', valueFormatter: money },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', aggFunc: 'sum', valueFormatter: money },
      { colId: 'notional', headerName: 'Notional', type: 'numericColumn', formula: '=quantity*price', aggFunc: 'sum', valueFormatter: money },
    ],
  });
  // open the explanation for the first desk's P&L total
  const timer = setTimeout(() => {
    const desk = grid.getDisplayedRowAtIndex(0);
    if (!desk) return;
    const ex = grid.explainCell({ rowNode: desk, colKey: 'pnl' });
    log(`${ex.summary}. ${ex.checks}`);
    grid.showCellExplanation({ rowNode: desk, colKey: 'pnl' });
  }, 300);
  return () => { clearTimeout(timer); grid.destroy(); };
}
