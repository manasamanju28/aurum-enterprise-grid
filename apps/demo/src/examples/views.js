import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise(); // saved views are in @aurum-grid/enterprise

// Saved views capture columns, sort, filters and grouping (stored per gridKey).
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    gridKey: 'docs-views',
    rowData: makeTrades(300, 12),
    defaultColDef: { sortable: true, resizable: true },
    columnDefs: [{ field: 'tradeId' }, { field: 'desk', filter: 'set' }, { field: 'region', filter: 'set' }, { field: 'pnl', type: 'numericColumn' }],
  });
  grid.setSortModel([{ colId: 'pnl', sort: 'desc' }]);
  grid.setColumnFilterModel('region', { filterType: 'set', values: ['EMEA'] });
  grid.saveView('Top EMEA P&L');
  log(`Saved views: ${grid.listViews().map((v) => v.name).join(', ')}`);
  return () => grid.destroy();
}
