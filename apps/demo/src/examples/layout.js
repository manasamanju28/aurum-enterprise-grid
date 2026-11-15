import { createGrid } from '@aurum-grid/core';
import { makeTrades } from './data.js';

// Row numbers you can resize, wrapped text with rows that grow to fit, a wrapped header,
// cells that span columns, full-width section rows, and rows pinned above and below the body.
export default function example(container, { theme }) {
  const notes = [
    'Client asked to roll the hedge into next quarter; confirm with the desk head before booking.',
    'Short note.',
    'Booked late: the counterparty sent the confirmation after the cut-off, so settlement moves one day.',
  ];
  const trades = makeTrades(60, 11).map((t, i) => ({ ...t, note: notes[i % notes.length] }));
  // every 20th row is a section heading drawn across the whole row
  const rowData = trades.flatMap((t, i) => (i % 20 === 0 ? [{ section: `Book ${i / 20 + 1}`, tradeId: `S-${i}` }, t] : [t]));
  const total = trades.reduce((s, t) => s + t.pnl, 0);
  const grid = createGrid(container, {
    theme,
    rowData,
    getRowId: ({ data }) => data.tradeId,
    rowNumbers: { enableRowResizer: true },
    enableRowPinning: true,
    pinnedTopRowData: [{ tradeId: 'Target', trader: 'Plan for the quarter', pnl: 250000 }],
    pinnedBottomRowData: [{ tradeId: 'Total', trader: `${trades.length} trades`, pnl: total }],
    isFullWidthRow: ({ rowNode }) => !!rowNode.data?.section,
    fullWidthCellRenderer: ({ data }) => {
      const el = document.createElement('strong');
      el.textContent = data.section;
      return el;
    },
    columnDefs: [
      { field: 'tradeId', headerName: 'Trade', width: 110 },
      // a cancelled trade's trader cell spans the desk column too
      { field: 'trader', width: 130, colSpan: ({ data }) => (data?.status === 'Cancelled' ? 2 : 1) },
      { field: 'desk', width: 110 },
      { field: 'note', headerName: 'Notes from the trading desk (wraps)', width: 260, wrapText: true, autoHeight: true, wrapHeaderText: true, autoHeaderHeight: true },
      { field: 'status', width: 110 },
      { field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 120, valueFormatter: (p) => (typeof p.value === 'number' ? Math.round(p.value).toLocaleString() : '') },
    ],
  });
  return () => grid.destroy();
}
