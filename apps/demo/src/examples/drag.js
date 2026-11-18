import { createGrid } from '@aurum-grid/core';

// Managed row dragging. Keyboard: Alt+Shift+Up/Down moves the focused row.
export default function example(container, { theme, log }) {
  const rowData = ['Write release notes', 'Fix pivot totals', 'Audit focus styles', 'Bench 1M rows', 'Publish docs']
    .map((task, i) => ({ id: `I${i + 1}`, task, owner: ['Maya', 'Ravi', 'Elif'][i % 3], points: [3, 5, 2, 8, 1][i] }));
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData,
    rowDragManaged: true,
    // show a labelled drop line and move on release (without this, rows move as you drag, as in AG Grid)
    suppressMoveWhenRowDragging: true,
    getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'task', rowDrag: true, width: 260 }, { field: 'owner' }, { field: 'points', type: 'numericColumn' }],
    onRowDragEnd: (e) => log(`Order: ${e.api.getRowData().map((r) => r.id).join(' → ')}`),
  });
  return () => grid.destroy();
}
