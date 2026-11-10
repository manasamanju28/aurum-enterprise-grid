import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise();

// Master / detail: each order expands into its own grid of line items.
export default function example(container, { theme }) {
  const rowData = Array.from({ length: 20 }, (_, i) => {
    const lines = [1, 2, 3].map((j) => ({ sku: `S-${i}${j}`, item: ['Licence', 'Support', 'Training'][j - 1], qty: j + (i % 4), price: 50 * j }));
    return { id: `ORD-${1000 + i}`, customer: ['Acme Ltd', 'Globex', 'Initech'][i % 3], total: lines.reduce((s, l) => s + l.qty * l.price, 0), lines };
  });
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData,
    masterDetail: true,
    detailRowHeight: 170,
    getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'id', headerName: 'Order' }, { field: 'customer' }, { field: 'total', type: 'numericColumn' }],
    detailCellRenderer: ({ data }) => {
      const el = document.createElement('div');
      el.style.height = '150px';
      const detail = createGrid(el, {
        theme,
        autoSizeStrategy: { type: 'fitGridWidth' },
        rowData: data.lines,
        columnDefs: [{ field: 'sku' }, { field: 'item' }, { field: 'qty', type: 'numericColumn' }, { colId: 'amount', formula: '=qty*price', type: 'numericColumn' }],
      });
      return { element: el, destroy: () => detail.destroy() };
    },
  });
  return () => grid.destroy();
}
