import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Text, number and date filters with a floating filter row under the headers (all free in Community).
// Enterprise adds the set filter (pick values from a list): filter: 'set' after registerEnterprise().
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(5000, 15),
    defaultColDef: { sortable: true, resizable: true, floatingFilter: true },
    columnDefs: [
      { field: 'tradeId' },
      { field: 'desk', filter: 'text' },
      { field: 'quantity', type: 'numericColumn', filter: 'number' },
      { field: 'pnl', type: 'numericColumn', filter: 'number' },
      { field: 'tradeDate', filter: 'date' },
    ],
    onFilterChanged: (e) => log(`${e.api.getFilteredSortedLeaves().length} rows match`),
  });
  grid.setFilterModel({ pnl: { filterType: 'number', type: 'greaterThan', filter: 0 } });
  return () => grid.destroy();
}
