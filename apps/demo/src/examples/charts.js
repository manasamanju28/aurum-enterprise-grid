import { createGrid } from '@aurum-grid/core';
import { createGridChart } from '@aurum-grid/charts';
import { makeTrades } from './data.js';

// An integrated chart that follows the grid's filters and selection.
export default function example(container, { theme }) {
  container.style.display = 'grid';
  container.style.gridTemplateRows = '1fr 220px';
  const gridEl = document.createElement('div');
  const chartEl = document.createElement('div');
  container.append(gridEl, chartEl);

  const grid = createGrid(gridEl, {
    theme,
    rowData: makeTrades(1000, 21),
    rowSelection: 'multiple',
    defaultColDef: { floatingFilter: true, sortable: true },
    columnDefs: [{ field: 'tradeId', checkboxSelection: true }, { field: 'desk', filter: 'set' }, { field: 'region', filter: 'set' }, { field: 'pnl', type: 'numericColumn' }],
  });
  const chart = createGridChart(grid, chartEl, { categoryColId: 'desk', valueColIds: ['pnl'], type: 'column', source: 'selection', height: 210 });
  return () => {
    chart.destroy();
    grid.destroy();
  };
}
