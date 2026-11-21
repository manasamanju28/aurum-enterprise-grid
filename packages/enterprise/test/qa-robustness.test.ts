/**
 * QA: the grid keeps working with awkward data. Every operation a user can trigger must succeed (or
 * fail with a clear Error) on empty data, missing values, odd types, duplicates, huge text and cycles.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import { registerEnterprise, blobBytes } from '../src/index';

let host: HTMLDivElement;
let grid: Grid<any> | null = null;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  grid = null;
  host.remove();
});

const cyclic: Record<string, unknown> = { name: 'loop' };
cyclic.self = cyclic;
const DATASETS: Record<string, unknown[] | null | undefined> = {
  empty: [],
  null: null,
  undefined,
  'missing values': [{ id: 'a' }, { id: 'b', desk: null, pnl: undefined }, { id: 'c', desk: '', pnl: NaN }],
  'odd types': [
    { id: '1', desk: 'FX', pnl: Infinity, when: new Date('invalid'), big: 10n, flag: true, obj: { a: 1 }, arr: [1, 2] },
    { id: '2', desk: 42, pnl: -Infinity, when: new Date('2026-01-01'), big: -3n, flag: false, obj: null, arr: [] },
    { id: '3', desk: 'Rates', pnl: '12.5', when: '2026-02-30', big: 0n, flag: 'yes', obj: cyclic, arr: null },
  ],
  duplicates: [{ id: 'x', desk: 'FX', pnl: 1 }, { id: 'x', desk: 'FX', pnl: 2 }, { id: 'x', desk: 'Rates', pnl: 3 }],
  'huge text': [{ id: '1', desk: 'D'.repeat(1_000_000), pnl: 1 }, { id: '2', desk: '😀‮ RTL \u0000 nul \n new line', pnl: 2 }],
  unicode: [{ id: '1', desk: 'नमस्ते', pnl: 1 }, { id: '2', desk: 'مرحبا', pnl: 2 }, { id: '3', desk: 'ಕನ್ನಡ', pnl: 3 }, { id: '4', desk: '漢字', pnl: 4 }],
};

describe('awkward data: every user operation still works', () => {
  for (const [name, rows] of Object.entries(DATASETS)) {
    it(name, async () => {
      grid = createGrid<any>(host, {
        rowData: rows as never,
        columnDefs: [{ field: 'id' }, { field: 'desk', filter: 'set', enableRowGroup: true, enablePivot: true }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum', editable: true }, { field: 'when' }, { field: 'obj' }],
        statusBar: true,
        undoRedoCellEditing: true,
        enableCharts: true,
      });
      const g = grid as any;
      grid.applyColumnState({ state: [{ colId: 'pnl', sort: 'desc' }] });
      grid.setFilterModel({ desk: { filterType: 'set', values: ['FX'] } });
      grid.setFilterModel(null as never);
      grid.setGridOption('quickFilterText', 'fx');
      grid.setGridOption('quickFilterText', '');
      grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: true }] });
      grid.expandAll();
      grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: false }] });
      grid.setGridOption('pivotMode', true);
      grid.applyColumnState({ state: [{ colId: 'desk', pivot: true }] });
      grid.setGridOption('pivotMode', false);
      const state = grid.getState();
      grid.setState(JSON.parse(JSON.stringify(state, (_k, v) => (typeof v === 'bigint' ? String(v) : v))));
      expect(typeof grid.getDataAsCsv()).toBe('string');
      expect(typeof grid.getDataAsJson?.()).toBe('string');
      expect(typeof grid.getDataAsXml?.()).toBe('string');
      expect((await blobBytes(grid.getDataAsExcel() as never)).byteLength).toBeGreaterThan(100);
      expect((await blobBytes(grid.getDataAsPdf() as never)).byteLength).toBeGreaterThan(100);
      const first = grid.getDisplayedRowAtIndex(0);
      if (first) {
        g.explainCell({ rowNode: first, colKey: 'pnl' });
        g.showCellExplanation({ rowNode: first, colKey: 'pnl' });
        first.setDataValue?.('pnl', 5);
        grid.undoCellEditing();
      }
      g.compareWith(Array.isArray(rows) ? rows.slice(1) : []);
      g.getComparisonCsv();
      g.clearComparison();
      for (const c of ['id', 'desk', 'pnl', 'when', 'obj']) g.getColumnProfile(c);
      g.showColumnProfile('desk');
      g.checkDataQuality({ required: ['desk'], unique: ['id'] });
      g.showDataQuality({ required: ['desk'], unique: ['id'] });
      g.setFormatRules([{ colId: 'pnl', type: 'dataBar' }, { colId: 'pnl', type: 'colorScale' }, { colId: 'desk', type: 'duplicate', style: { background: '#ff0' } }]);
      grid.refreshCells({ force: true });
      grid.selectAll();
      grid.deselectAll();
      grid.sizeColumnsToFit();
      grid.autoSizeAllColumns();
    });
  }
});

describe('scale', () => {
  it('100,000 rows: sort, filter, group and totals stay fast enough for a user', () => {
    const rows = Array.from({ length: 100_000 }, (_, i) => ({ id: String(i), desk: ['FX', 'Rates', 'Credit'][i % 3], pnl: (i * 37) % 1000 - 500 }));
    const t0 = performance.now();
    grid = createGrid<any>(host, { rowData: rows, getRowId: ({ data }) => data.id, columnDefs: [{ field: 'id' }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum' }] });
    grid.applyColumnState({ state: [{ colId: 'pnl', sort: 'asc' }] });
    grid.setGridOption('quickFilterText', 'Rates');
    grid.setGridOption('quickFilterText', '');
    grid.applyColumnState({ state: [{ colId: 'desk', rowGroup: true }] });
    const ms = performance.now() - t0;
    expect(grid.getDisplayedRowCount()).toBe(3);
    expect(ms).toBeLessThan(8000); // jsdom on a shared CI box; real browsers are several times faster
    const g = grid as any;
    expect(g.getColumnProfile('pnl').numbers.min).toBe(-500);
  });
});
