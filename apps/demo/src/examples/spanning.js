import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Row spanning: equal neighbouring values merge into one tall cell.
// Turn it on with enableCellSpan, then mark the columns with spanRows.
export default function example(container, { theme }) {
  const rows = makeTrades(200, 23).sort((a, b) => a.desk.localeCompare(b.desk) || a.region.localeCompare(b.region));
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    enableCellSpan: true,
    rowData: rows,
    columnDefs: [
      { field: 'desk', spanRows: true },
      // A custom rule: only merge regions inside the same desk
      { field: 'region', spanRows: ({ nodeA, nodeB, valueA, valueB }) => valueA === valueB && nodeA.data.desk === nodeB.data.desk },
      { field: 'tradeId' },
      { field: 'trader' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn' },
    ],
  });
  return () => grid.destroy();
}
