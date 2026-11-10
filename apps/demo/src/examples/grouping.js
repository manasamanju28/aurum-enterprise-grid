import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Row grouping with aggregation. Drag headers into the bar above the grid to regroup.
export default function example(container, { theme }) {
  const money = (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : '');
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(2000),
    rowGroupPanelShow: 'always',
    groupDefaultExpanded: 1,
    statusBar: true,
    autoGroupColumnDef: { headerName: 'Desk / Region', width: 220 },
    defaultColDef: { sortable: true, resizable: true, enableRowGroup: true },
    columnDefs: [
      { field: 'desk', rowGroup: true, hide: true },
      { field: 'region', rowGroup: true, hide: true },
      { field: 'trader' },
      { field: 'currency' },
      { field: 'quantity', type: 'numericColumn', aggFunc: 'sum', valueFormatter: money },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', aggFunc: 'sum', valueFormatter: money },
      { field: 'price', type: 'numericColumn', aggFunc: 'avg', valueFormatter: (p) => p.value?.toFixed(2) ?? '' },
    ],
  });
  return () => grid.destroy();
}
