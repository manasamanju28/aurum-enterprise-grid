import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { createGridChart, enableChartMenu } from '@aurum-grid/charts';
import { makeTrades } from './data.js';

registerEnterprise(); // set filters and row grouping are in @aurum-grid/enterprise

// Integrated charts, two ways:
//  1. A chart that follows the ticked rows (below the grid).
//  2. Right-click any row → "Chart N selected rows" → pick a chart type.
export default function example(container, { theme }) {
  // Grid on top, chart underneath. min-height: 0 lets the grid shrink to its row and
  // scroll inside itself instead of growing to fit all 1,000 rows.
  container.style.display = 'grid';
  container.style.gridTemplateRows = 'minmax(0, 1fr) auto';
  container.style.gridTemplateColumns = 'minmax(0, 1fr)'; // never wider than the page on phones
  container.style.gap = '12px';
  const gridEl = document.createElement('div');
  gridEl.style.minHeight = '0';
  const chartEl = document.createElement('div');
  container.append(gridEl, chartEl);

  const grid = createGrid(gridEl, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    ariaLabel: 'Trades to chart',
    rowData: makeTrades(1000, 21),
    rowSelection: 'multiple',
    defaultColDef: { sortable: true },
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade ID', checkboxSelection: true, headerCheckboxSelection: true },
      { field: 'desk', filter: 'set' },
      { field: 'region', filter: 'set' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn' },
    ],
  });

  // 1. A linked chart: ticking or unticking rows updates it.
  const chart = createGridChart(grid, chartEl, { categoryColId: 'desk', valueColIds: ['pnl'], type: 'column', source: 'selection', height: 230, title: 'P&L of ticked rows, by desk' });

  // 2. "Chart" on the right-click menu, with every chart type.
  const removeMenu = enableChartMenu(grid, { categoryColId: 'desk', valueColIds: ['pnl'] });

  // Start with a few rows ticked so the chart isn't empty.
  grid.setNodesSelected({ nodes: [0, 1, 2, 3, 5, 8].map((i) => grid.getDisplayedRowAtIndex(i)), newValue: true });

  return () => {
    removeMenu();
    chart.destroy();
    grid.destroy();
  };
}
