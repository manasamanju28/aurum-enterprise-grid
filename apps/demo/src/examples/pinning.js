import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Pinned columns and column groups.
export default function example(container, { theme }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(300, 19),
    defaultColDef: { resizable: true, sortable: true },
    columnDefs: [
      { field: 'tradeId', pinned: 'left' },
      { headerName: 'Trade', children: [{ field: 'desk' }, { field: 'instrument' }, { field: 'currency' }, { field: 'side' }] },
      { headerName: 'Economics', children: [{ field: 'quantity', type: 'numericColumn' }, { field: 'price', type: 'numericColumn' }, { colId: 'notional', formula: '=quantity*price', type: 'numericColumn' }] },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', pinned: 'right' },
    ],
  });
  return () => grid.destroy();
}
