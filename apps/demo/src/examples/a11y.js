import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Full keyboard support and ARIA grid semantics are on by default.
export default function example(container, { theme }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    ariaLabel: 'Trades',
    rowData: makeTrades(100, 20),
    rowSelection: 'multiple',
    columnDefs: [{ field: 'tradeId' }, { field: 'desk' }, { field: 'quantity', type: 'numericColumn', editable: true }, { field: 'pnl', type: 'numericColumn' }],
  });
  grid.setViewMode('comfortable'); // 'compact' | 'grid' | 'comfortable'
  return () => grid.destroy();
}
