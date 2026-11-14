import { createGrid } from '@aurum-grid/core';
import { registerEnterprise, createMemoryServerSideDatasource } from '@aurum-grid/enterprise';
import { makeTrades } from './data.js';

registerEnterprise();

// Server-side pivoting (Enterprise). The grid sends pivotMode and pivotCols with each request;
// the server aggregates and returns pivotResultFields such as "EMEA_pnl", which the grid turns
// into column groups. createMemoryServerSideDatasource does this in the browser for the demo;
// in production your API (or SQL with GROUP BY + CASE) does it.
export default function example(container, { theme, log }) {
  container.style.display = 'grid';
  container.style.gridTemplateRows = 'auto minmax(0, 1fr)';
  container.style.gridTemplateColumns = 'minmax(0, 1fr)'; // keep the grid inside the container
  container.style.gap = '10px';
  const bar = document.createElement('div');
  bar.className = 'toolbar';
  const gridEl = document.createElement('div');
  gridEl.style.minHeight = '0';
  container.append(bar, gridEl);

  const datasource = createMemoryServerSideDatasource(makeTrades(20_000, 31), {
    latencyMs: 250,
    onRequest: (r) => log?.(`getRows: pivot ${r.pivotMode ? 'on' : 'off'}, groups [${r.groupKeys.join(' / ')}]`),
  });
  const grid = createGrid(gridEl, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowModelType: 'serverSide',
    serverSideDatasource: datasource,
    pivotMode: true,
    columnDefs: [
      { field: 'desk', rowGroup: true, hide: true },
      { field: 'region', pivot: true },
      { field: 'currency', pivot: true },
      { field: 'pnl', headerName: 'P&L', aggFunc: 'sum', type: 'numericColumn', valueFormatter: (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : '') },
    ],
    autoGroupColumnDef: { headerName: 'Desk', minWidth: 240 },
  });

  let on = true;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'btn btn-toggle is-on';
  toggle.setAttribute('aria-pressed', 'true');
  toggle.textContent = 'Pivot mode';
  toggle.onclick = () => {
    on = !on;
    toggle.classList.toggle('is-on', on);
    toggle.setAttribute('aria-pressed', String(on));
    grid.setGridOption('pivotMode', on);
  };
  bar.append(toggle);
  return () => grid.destroy();
}
