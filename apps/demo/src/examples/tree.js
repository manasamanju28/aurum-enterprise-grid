import { createGrid } from '@a-grid/core';

// Tree data: each row carries its path; folders are created automatically.
export default function example(container, { theme }) {
  const rowData = [
    { path: ['a-grid', 'src', 'grid.ts'], size: 84_000, kind: 'ts' },
    { path: ['a-grid', 'src', 'filters.ts'], size: 31_000, kind: 'ts' },
    { path: ['a-grid', 'src', 'enterprise', 'pivot.ts'], size: 22_000, kind: 'ts' },
    { path: ['a-grid', 'src', 'enterprise', 'excel.ts'], size: 18_000, kind: 'ts' },
    { path: ['a-grid', 'docs', 'guide.md'], size: 9_000, kind: 'md' },
    { path: ['a-grid', 'tests', 'grid.test.ts'], size: 26_000, kind: 'ts' },
  ];

  const grid = createGrid(container, {
    theme,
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
