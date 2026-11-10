import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Pivot: desks down the side, regions across the top, sum of P&L in the cells.
export default function example(container, { theme }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(2000, 9),
    defaultColDef: { resizable: true, sortable: true, valueFormatter: (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : p.value ?? '') },
    columnDefs: [{ field: 'desk' }, { field: 'region' }, { field: 'currency' }, { field: 'pnl', headerName: 'P&L', type: 'numericColumn' }],
    onGridReady: ({ api }) => {
      api.setPivotMode(true, { rows: ['desk'], columns: ['region'], values: [{ colId: 'pnl', aggFunc: 'sum' }], totals: true });
    },
  });
  return () => grid.destroy();
}
