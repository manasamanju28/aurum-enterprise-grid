import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';

registerEnterprise();

// Fill handle (Enterprise): select cells, then drag the small square at the
// bottom corner of the selection. 1, 2 continues as 3, 4, 5…; hold Alt to copy instead.
// Keyboard: Ctrl+D fills down and Ctrl+R fills right. One Ctrl+Z undoes the whole fill.
export default function example(container, { theme, log }) {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    id: `P-${100 + i}`,
    week: i < 2 ? i + 1 : null,
    forecast: i < 2 ? 1000 + i * 250 : null,
    owner: i === 0 ? 'Asha' : '',
  }));
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: rows,
    getRowId: ({ data }) => data.id,
    enableFillHandle: true,
    undoRedoCellEditing: true,
    columnDefs: [
      { field: 'id', headerName: 'Plan' },
      { field: 'week', editable: true, type: 'numericColumn' },
      { field: 'forecast', editable: true, type: 'numericColumn', validator: (v) => (v == null || (typeof v === 'number' && v >= 0) ? null : 'Must be 0 or more') },
      { field: 'owner', editable: true },
    ],
  });
  grid.addEventListener('fillEnd', (e) => log?.(`Filled ${e.applied} cells ${e.direction}${e.rejected ? `, ${e.rejected} rejected` : ''}`));
  return () => grid.destroy();
}
