import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Find (Ctrl+F, F3), a quick access toolbar, cell notes (right-click a cell), header rename
// (double-click a header) and column selection (Ctrl+Space or Alt+click a header).
export default function example(container, { theme, log }) {
  const grid = createGrid(container, {
    theme,
    rowData: makeTrades(400, 9),
    getRowId: ({ data }) => data.tradeId,
    autoSizeStrategy: { type: 'fitGridWidth' },
    undoRedoCellEditing: true,
    findBar: true,
    quickAccessToolbar: { items: ['undo', 'redo', 'find', 'clearFilters', 'clearSort', 'autosize', 'exportCsv', 'density'] },
    cellNotes: { author: 'You' },
    columnSelection: true,
    defaultColDef: { editableHeader: true, filter: true },
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade' },
      { field: 'trader', editable: true },
      { field: 'desk' },
      { field: 'instrument' },
      { field: 'status' },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', editable: true },
    ],
  });
  grid.setCellNote('T-100003', 'pnl', 'Includes a one-off fee of 1,200.');
  grid.setGridOption('findSearchValue', 'Rossi');
  grid.addEventListener('cellNoteChanged', (e) => log(`Note ${e.newValue ? 'saved' : 'deleted'} on ${e.colId}`));
  grid.addEventListener('findChanged', () => log(`Find: ${grid.findGetTotalMatches()} cells match`));
  grid.addEventListener('columnHeaderNameChanged', (e) => log(`Renamed "${e.oldValue}" to "${e.newValue}"`));
  return () => grid.destroy();
}
