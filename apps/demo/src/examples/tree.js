import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise(); // tree data needs @aurum-grid/enterprise

// Tree data: each row carries its path; folders are created automatically.
export default function example(container, { theme }) {
  const rowData = [
    { path: ['aurum-grid', 'src', 'grid.ts'], size: 84_000, kind: 'ts' },
    { path: ['aurum-grid', 'src', 'filters.ts'], size: 31_000, kind: 'ts' },
    { path: ['aurum-grid', 'src', 'enterprise', 'pivot.ts'], size: 22_000, kind: 'ts' },
    { path: ['aurum-grid', 'src', 'enterprise', 'excel.ts'], size: 18_000, kind: 'ts' },
    { path: ['aurum-grid', 'docs', 'guide.md'], size: 9_000, kind: 'md' },
    { path: ['aurum-grid', 'tests', 'grid.test.ts'], size: 26_000, kind: 'ts' },
  ];

  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData,
    treeData: true,
    getDataPath: (row) => row.path,
    groupDefaultExpanded: -1,
    autoGroupColumnDef: { headerName: 'File', width: 260 },
    columnDefs: [
      { field: 'size', type: 'numericColumn', aggFunc: 'sum', valueFormatter: (p) => `${Math.round(p.value / 1024)} KB` },
      { field: 'kind', width: 90 },
    ],
  });
  return () => grid.destroy();
}
