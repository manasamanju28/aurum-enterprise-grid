import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Infinite row model: rows load in blocks from your server as the user scrolls.
export default function example(container, { theme }) {
  const all = makeTrades(50_000, 17);
  const datasource = {
    getRows({ startRow, endRow, sortModel, successCallback }) {
      // Replace this with fetch('/api/trades?start=...&end=...&sort=...')
      setTimeout(() => {
        let rows = all;
        const s = sortModel[0];
        if (s) rows = [...rows].sort((a, b) => (a[s.colId] > b[s.colId] ? 1 : -1) * (s.sort === 'desc' ? -1 : 1));
        successCallback(rows.slice(startRow, endRow), rows.length);
      }, 300);
    },
  };
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowModelType: 'infinite',
    datasource,
    cacheBlockSize: 100,
    getRowId: ({ data }) => data.tradeId,
    columnDefs: [{ field: 'tradeId' }, { field: 'desk' }, { field: 'trader' }, { field: 'pnl', type: 'numericColumn' }],
  });
  return () => grid.destroy();
}
