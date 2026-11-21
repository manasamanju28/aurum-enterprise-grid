import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Compare with a snapshot: reconcile today's rows with yesterday's file. Changed cells are
// amber (hover for the old value), new rows green, removed rows struck through at the bottom.
export default function example(container, { theme, log }) {
  const today = makeTrades(60, 5);
  // yesterday: a few P&L figures differ, one trade is new today, one trade was removed
  const yesterday = today.slice(1).map((t, i) => (i % 9 === 3 ? { ...t, pnl: Math.round(t.pnl * 0.8), status: 'Pending' } : { ...t }));
  yesterday.push({ ...today[5], tradeId: 'T-099999', trader: 'A. Schmidt', pnl: 1250 });
  const grid = createGrid(container, {
    theme,
    rowData: today,
    getRowId: ({ data }) => data.tradeId,
    autoSizeStrategy: { type: 'fitGridWidth' },
    statusBar: { statusPanels: [{ statusPanel: 'agTotalRowCountComponent' }, { statusPanel: 'agAggregationComponent' }] },
    columnDefs: [{ field: 'tradeId', headerName: 'Trade' }, { field: 'trader' }, { field: 'desk' }, { field: 'status' }, { field: 'pnl', headerName: 'P&L', type: 'numericColumn' }],
    onComparisonChanged: (e) => e.comparison && log(`${e.comparison.changed.length} changed cells, ${e.comparison.added.length} added, ${e.comparison.removed.length} removed`),
  });
  grid.compareWith(yesterday, { tolerance: 0.5 });
  log(grid.getComparisonCsv().split('\r\n').slice(0, 4).join('\n'));
  return () => grid.destroy();
}
