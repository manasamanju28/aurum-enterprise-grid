import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// CSV, JSON, XML and Excel exports follow the current sort, filters and columns.
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(25, 16),
    columnDefs: [{ field: 'tradeId' }, { field: 'desk' }, { field: 'quantity', type: 'numericColumn' }, { field: 'pnl', type: 'numericColumn' }],
  });
  log(grid.getDataAsCsv().split('\n').slice(0, 4).join('\n'));
  // grid.exportDataAsCsv({ fileName: 'trades.csv' });
  // grid.exportDataAsExcel({ fileName: 'trades.xlsx', sheetName: 'Trades' });
  return () => grid.destroy();
}
