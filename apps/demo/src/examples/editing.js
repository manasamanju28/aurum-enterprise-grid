import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Editing with validators, select/date editors and undo/redo (Ctrl+Z / Ctrl+Y).
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: makeTrades(40, 18),
    getRowId: ({ data }) => data.tradeId,
    undoRedoCellEditing: true,
    enableCellChangeFlash: true,
    columnDefs: [
      { field: 'tradeId' },
      { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values: ['Booked', 'Pending', 'Confirmed', 'Settled'] } },
      { field: 'quantity', type: 'numericColumn', editable: true, validator: (v) => (v > 0 ? null : 'Quantity must be positive') },
      { field: 'tradeDate', editable: true, cellEditor: 'date' },
    ],
    onCellValueChanged: (e) => log(`${e.colId}: ${e.oldValue} → ${e.newValue}`),
    onCellEditRejected: (e) => log(`Rejected: ${e.message}`),
  });
  return () => grid.destroy();
}
