import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Subtotal rows, one group column per level, months from a date column, percentages of the
// total, totals you can edit (double-click a group's P&L) and rows you can drag between groups.
export default function example(container, { theme, log }) {
  const money = (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : '');
  const grid = createGrid(container, {
    theme,
    rowData: makeTrades(400, 3),
    getRowId: ({ data }) => data.tradeId,
    autoSizeStrategy: { type: 'fitGridWidth' },
    groupDisplayType: 'multipleColumns',
    groupTotalRow: 'bottom',
    grandTotalRow: 'pinnedBottom',
    groupDefaultExpanded: 1,
    rowDragManaged: true,
    rowDragRegroup: true,
    undoRedoCellEditing: true,
    columnDefs: [
      { field: 'desk', rowGroup: true, hide: true },
      { colId: 'month', field: 'tradeDate', headerName: 'Month', rowGroup: true, hide: true, groupInterval: 'month' },
      { field: 'tradeId', headerName: 'Trade', rowDrag: true },
      { field: 'trader' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', aggFunc: 'sum', valueFormatter: money, groupRowEditable: true },
      { colId: 'share', field: 'pnl', headerName: 'Share of total', type: 'numericColumn', aggFunc: 'sum', showValuesAs: 'percentOfGrandTotal' },
    ],
    onCellValueChanged: (e) => e.source === 'aggregateEdit' && log(`Spread over the group: ${e.node.data.tradeId} → ${Math.round(e.newValue)}`),
    onRowDragEnd: (e) => e.overNode && log(`Moved ${e.node.data.tradeId} to ${e.overNode.key}`),
  });
  return () => grid.destroy();
}
