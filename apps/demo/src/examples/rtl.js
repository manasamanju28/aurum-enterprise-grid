import { createGrid } from '@aurum-grid/core';

// Right-to-left layout for Arabic, Hebrew, Persian and Urdu.
// Columns run from the right, pinned columns swap sides and arrow keys follow the reading direction.
const rows = [
  { id: 'ق-1001', client: 'شركة النور', city: 'الرياض', amount: 125000, status: 'مؤكد' },
  { id: 'ق-1002', client: 'مؤسسة الأفق', city: 'جدة', amount: 84000, status: 'قيد الانتظار' },
  { id: 'ق-1003', client: 'دار السلام', city: 'دبي', amount: 230500, status: 'مؤكد' },
  { id: 'ق-1004', client: 'مجموعة الريان', city: 'الدوحة', amount: 51200, status: 'ملغى' },
  { id: 'ق-1005', client: 'شركة الواحة', city: 'عمّان', amount: 99900, status: 'مؤكد' },
];

export default function example(container, { theme }) {
  const grid = createGrid(container, {
    theme,
    enableRtl: true,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: rows,
    defaultColDef: { sortable: true, resizable: true },
    columnDefs: [
      { field: 'id', headerName: 'الرقم', pinned: 'left' },
      { field: 'client', headerName: 'العميل' },
      { field: 'city', headerName: 'المدينة' },
      { field: 'amount', headerName: 'المبلغ', type: 'numericColumn' },
      { field: 'status', headerName: 'الحالة' },
    ],
  });
  return () => grid.destroy();
}
