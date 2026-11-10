import { createGrid } from '@aurum-grid/core';
import { buildImportedGrid, parseDelimited, createGridSync, createMockCollectionServer } from '@aurum-grid/enterprise';

// Turn CSV text (or an uploaded .csv/.xlsx via inspectFile) into a typed, editable grid,
// then keep it saved to a REST collection: POST once, then debounced PUTs.
export default function example(container, { theme, log }) {
  const csv = 'Trade ID,Desk,Notional,Trade date\nT-1,FX,"1,250,000",2026-03-01\nT-2,Rates,980000,2026-03-02\nT-3,Credit,455000.50,2026-03-04';
  const [header, ...rows] = parseDelimited(csv);
  const imported = buildImportedGrid(header, rows, { fileName: 'trades.csv', fileType: 'csv', gridName: 'Imported trades' });
  log(`Columns: ${imported.payload.columns.map((c) => `${c.field}:${c.type}`).join(', ')}`);

  const server = createMockCollectionServer({ baseUrl: 'https://api.example.com/grids', latencyMs: 150 });
  const sync = createGridSync({ endpoint: server.baseUrl, fetch: server.fetch, debounceMs: 400, onState: (s) => log(`Sync: ${s.message}`) });
  void sync.create(imported.payload);

  const grid = createGrid(container, {
    theme,
    autoSizeStrategy: { type: 'fitGridWidth' },
    rowData: imported.rowData,
    columnDefs: imported.columnDefs.map((c) => ({ ...c, editable: true })),
    defaultColDef: { sortable: true, resizable: true, filter: true },
    onCellValueChanged: (e) => sync.update({ ...imported.payload, rows: e.api.getRowData() }),
  });
  return () => {
    sync.dispose();
    grid.destroy();
  };
}
