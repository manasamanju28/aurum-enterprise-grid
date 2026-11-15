import { createGrid } from '@aurum-grid/core';

// Calculated columns use a safe formula language (parsed, never eval'd). The Notes column takes
// cell formulas: type "=" to start one (try =SUM(C1:C5) or =price*2). The column menu has
// "Add calculated column…".
export default function example(container, { theme }) {
  const rowData = ['Widget', 'Gadget', 'Sprocket', 'Flange', 'Gizmo'].map((name, i) => ({
    sku: `SKU-${100 + i}`, name, quantity: 5 + i * 7, price: 9.5 + i * 3.25, discount: (i % 3) * 0.05,
    check: i === 0 ? '=SUM(C1:C5)' : i === 1 ? '=IF(price > 12, "premium", "standard")' : '',
  }));
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData,
    getRowId: ({ data }) => data.sku,
    enableCellChangeFlash: true,
    cellFormulas: true,
    enableCalculatedColumns: true,
    columnDefs: [
      { field: 'sku', width: 100 },
      { field: 'name', width: 120 },
      { field: 'quantity', type: 'numericColumn', editable: true },
      { field: 'price', type: 'numericColumn', editable: true },
      { field: 'discount', type: 'numericColumn', editable: true },
      { colId: 'total', headerName: 'Total', type: 'numericColumn', formula: '=ROUND(quantity*price*(1-discount), 2)' },
      { field: 'check', headerName: 'Notes (cell formulas)', editable: true, width: 180 },
    ],
  });
  return () => grid.destroy();
}
