import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Row selection, cell ranges and the status bar (Sum / Avg / Count of the range).
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(200, 14),
    rowSelection: 'multiple',
    statusBar: true,
    columnDefs: [
      { field: 'tradeId', checkboxSelection: true, headerCheckboxSelection: true },
      { field: 'desk' },
      { field: 'quantity', type: 'numericColumn', editable: true },
      { field: 'pnl', type: 'numericColumn', editable: true },
    ],
    onSelectionChanged: (e) => log(`${e.api.getSelectedNodes().length} rows selected`),
  });
  grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 4, columnStart: 'quantity', columnEnd: 'pnl' });
  return () => grid.destroy();
}
