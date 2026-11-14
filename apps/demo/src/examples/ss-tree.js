import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise();

// Server-side tree data and transactions (Enterprise).
// • Tree data: the server returns one folder at a time. isServerSideGroup says which rows are
//   folders; request.groupKeys is the folder path the grid is asking for.
// • Transactions: when the server tells you a row changed (e.g. over a WebSocket), apply it to the
//   rows already loaded without reloading anything.
const ORG = {
  '': [{ name: 'Operations', folder: true }, { name: 'Technology', folder: true }, { name: 'CEO office', headcount: 6 }],
  Operations: [{ name: 'Settlements', folder: true }, { name: 'Reconciliations', headcount: 14 }],
  'Operations/Settlements': [{ name: 'EMEA', headcount: 22 }, { name: 'APAC', headcount: 17 }],
  Technology: [{ name: 'Platform', headcount: 31 }, { name: 'Data', headcount: 12 }, { name: 'Security', headcount: 9 }],
};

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

  const grid = createGrid(gridEl, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowModelType: 'serverSide',
    treeData: true,
    isServerSideGroup: (d) => !!d.folder,
    getServerSideGroupKey: (d) => d.name,
    getRowId: ({ data, parentKeys = [] }) => [...parentKeys, data.name].join('/'),
    autoGroupColumnDef: { headerName: 'Team', field: 'name' },
    enableCellChangeFlash: true,
    columnDefs: [{ field: 'headcount', type: 'numericColumn' }],
    serverSideDatasource: {
      getRows(p) {
        // Replace with fetch(`/api/org?path=${p.request.groupKeys.join('/')}`)
        const path = p.request.groupKeys.join('/');
        log?.(`getRows: ${path || '(top level)'}`);
        const rows = ORG[path] ?? [];
        setTimeout(() => p.success({ rowData: rows, rowCount: rows.length }), 300);
      },
    },
  });

  const button = (label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = label;
    b.onclick = onClick;
    bar.append(b);
  };
  let hires = 0;
  button('Hire into Technology', () => {
    hires += 1;
    const r = grid.applyServerSideTransaction({ route: ['Technology'], add: [{ name: `New team ${hires}`, headcount: 1 }] });
    log?.(`add → ${r?.status}${r?.status === 'StoreNotFound' ? ' (open Technology first)' : ''}`);
  });
  button('Platform +1', () => {
    const node = grid.getRowNode('Technology/Platform');
    const r = grid.applyServerSideTransaction({ route: ['Technology'], update: [{ name: 'Platform', headcount: (node?.data?.headcount ?? 31) + 1 }] });
    log?.(`update → ${r?.status}`);
  });
  return () => grid.destroy();
}
