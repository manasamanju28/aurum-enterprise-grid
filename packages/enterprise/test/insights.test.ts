/** Aurum Grid extras: Explain this number, and Compare with a snapshot. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; region: string; desk: string; pnl: number; qty: number; price: number; note?: string }
const data: R[] = [
  { id: '1', region: 'EMEA', desk: 'FX', pnl: 100, qty: 2, price: 5 },
  { id: '2', region: 'EMEA', desk: 'Rates', pnl: -40, qty: 3, price: 4 },
  { id: '3', region: 'APAC', desk: 'FX', pnl: 70, qty: 1, price: 9 },
];
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'region' }, { field: 'desk' }, { field: 'pnl' }, { field: 'qty' }, { field: 'price' }],
    rowData: data.map((r) => ({ ...r })),
    getRowId: ({ data: d }) => d.id,
    ...o,
  }));

describe('Explain this number', () => {
  it('a group total: the aggregation, the rows that went in (largest first) and a check', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: -1 });
    const emea = grid.getRowNode('row-group-region-EMEA') ?? grid.getDisplayedRowAtIndex(0)!;
    const ex = grid.explainCell({ rowNode: emea, colKey: 'pnl' })!;
    expect(ex.kind).toBe('aggregate');
    expect(ex.value).toBe(60);
    expect(ex.summary).toBe('Sum of Pnl over 2 rows in EMEA');
    expect(ex.parts.map((p) => [p.label, p.value, p.rowId])).toEqual([['FX', 100, '1'], ['Rates', -40, '2']]);
    expect(ex.checks).toBe('2 values add up to 60');
  });
  it('averages show the division; a filter changes what goes in', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk', filter: true }, { field: 'pnl', aggFunc: 'avg' }], groupDefaultExpanded: -1 });
    const emea = grid.getDisplayedRowAtIndex(0)!;
    expect(grid.explainCell({ rowNode: emea, colKey: 'pnl' })!.checks).toBe('60 ÷ 2 = 30');
    grid.setFilterModel({ desk: { filterType: 'text', type: 'equals', filter: 'FX' } });
    expect(grid.explainCell({ rowNode: grid.getDisplayedRowAtIndex(0)!, colKey: 'pnl' })!.count).toBe(1);
  });
  it('the grand total row explains over every row', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }], grandTotalRow: 'bottom' });
    const total = grid.getDisplayedRowAtIndex(grid.getDisplayedRowCount() - 1)!;
    const ex = grid.explainCell({ rowNode: total, colKey: 'pnl' })!;
    expect(ex.summary).toBe('Sum of Pnl over 3 rows');
    expect(ex.value).toBe(130);
  });
  it('a pivot cell explains only the rows with its pivot keys', async () => {
    make({ pivotMode: true, columnDefs: [{ field: 'region', rowGroup: true }, { field: 'desk', pivot: true }, { field: 'pnl', aggFunc: 'sum' }] });
    await Promise.resolve();
    const col = (grid as unknown as { getPivotResultColumn(k: string[], v: string): never }).getPivotResultColumn(['FX'], 'pnl');
    const emea = grid.getDisplayedRowAtIndex(0)!.key === 'EMEA' ? grid.getDisplayedRowAtIndex(0)! : grid.getDisplayedRowAtIndex(1)!;
    const ex = grid.explainCell({ rowNode: emea, colKey: col })!;
    expect(ex.kind).toBe('pivot');
    expect(ex.parts.map((p) => p.rowId)).toEqual(['1']);
    expect(ex.summary).toContain('where FX');
  });
  it('a cell formula lists the cells it reads; a column formula the fields', () => {
    make({ cellFormulas: true, columnDefs: [{ field: 'region' }, { field: 'desk' }, { field: 'pnl' }, { field: 'note' }, { colId: 'total', formula: '=qty*price' } as never, { field: 'qty' }, { field: 'price' }] });
    grid.getRowNode('1')!.setDataValue('note', '=SUM(C1:C3)');
    const ex = grid.explainCell({ rowNode: grid.getRowNode('1')!, colKey: 'note' })!;
    expect(ex.kind).toBe('formula');
    expect(ex.value).toBe(130);
    expect(ex.parts.map((p) => [p.label, p.value])).toEqual([['C1 · Pnl · EMEA', 100], ['C2 · Pnl · EMEA', -40], ['C3 · Pnl · APAC', 70]]);
    const col = grid.explainCell({ rowNode: grid.getRowNode('3')!, colKey: 'total' })!;
    expect(col.kind).toBe('expression');
    expect(col.summary).toBe('Column formula =qty*price = 9');
    expect(col.parts.map((p) => [p.label, p.value])).toEqual([['Qty', 1], ['Price', 9]]);
  });
  it('a plain value says so; the context menu offers the explanation only where there is one', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: -1 });
    expect(grid.explainCell({ rowNode: grid.getRowNode('1')!, colKey: 'pnl' })!.kind).toBe('entered');
    const names = (node: unknown) => [...grid.hooks.contextMenuItems].flatMap((f) => (f as (p: unknown) => Array<{ name: string }>)({ node, column: grid.getColumn('pnl') })).map((i) => i.name);
    expect(names(grid.getDisplayedRowAtIndex(0))).toContain('Explain this number');
    expect(names(grid.getRowNode('1'))).not.toContain('Explain this number');
  });
  it('the panel lists the rows; clicking one goes to it; Escape closes', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: -1 });
    grid.showCellExplanation({ rowNode: grid.getDisplayedRowAtIndex(0)!, colKey: 'pnl' });
    const panel = host.querySelector<HTMLElement>('.agr-explain')!;
    expect(panel.getAttribute('role')).toBe('dialog');
    expect(panel.querySelectorAll('tr').length).toBe(2);
    panel.querySelectorAll<HTMLElement>('tr')[1].click();
    expect(grid.getFocusedCell()!.rowIndex).toBe(grid.getRowNode('2')!.rowIndex);
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.agr-explain')).toBeNull();
  });
});

describe('Compare with a snapshot', () => {
  const yesterday: R[] = [
    { id: '1', region: 'EMEA', desk: 'FX', pnl: 90, qty: 2, price: 5 },
    { id: '2', region: 'EMEA', desk: 'Rates', pnl: -40, qty: 3, price: 4.0001 },
    { id: '9', region: 'US', desk: 'Credit', pnl: 5, qty: 1, price: 1 },
  ];
  it('finds added, removed and changed cells; tolerance ignores tiny differences', () => {
    make();
    const r = grid.compareWith(yesterday, { tolerance: 0.001 });
    expect(r.added).toEqual(['3']);
    expect(r.removed.map((d) => d.id)).toEqual(['9']);
    expect(r.changed).toEqual([{ rowId: '1', colId: 'pnl', before: 90, after: 100 }]);
    expect(r.changedRows).toBe(1);
    expect(r.unchanged).toBe(1);
  });
  it('marks the cells, shows the old value, removed rows at the bottom, and a status bar summary', () => {
    make({ statusBar: { statusPanels: [{ statusPanel: 'agAggregationComponent' }] } });
    grid.compareWith(yesterday);
    const cell = host.querySelector<HTMLElement>('.agr-row[data-row-id="1"] [data-col-id="pnl"]')!;
    expect(cell.className).toContain('agr-diff-changed');
    expect(cell.title).toBe('Was 90');
    expect(host.querySelector('.agr-row[data-row-id="3"] [data-col-id="desk"]')!.className).toContain('agr-diff-added');
    expect(grid.getPinnedBottomRowCount()).toBe(1);
    expect(host.querySelector('.agr-floating-bottom [data-col-id="desk"]')?.className ?? host.querySelector('[class*="pinned-bottom"] [data-col-id="desk"]')?.className).toContain('agr-diff-removed');
    expect(host.textContent).toContain('Changes: 2 cells · +1 / −1 rows'); // pnl, and price 4.0001 → 4 (no tolerance)
  });
  it('stays live as data changes; CSV of the differences; clearComparison removes everything', () => {
    make();
    const seen: unknown[] = [];
    grid.addEventListener('comparisonChanged' as never, ((e: { comparison: unknown }) => seen.push(e.comparison)) as never);
    grid.compareWith(yesterday);
    grid.getRowNode('1')!.setDataValue('pnl', 90);
    expect(grid.getComparison()!.changed.map((c) => c.colId)).toEqual(['price']);
    grid.getRowNode('2')!.setDataValue('desk', 'Credit');
    expect(grid.getComparisonCsv().split('\r\n')).toEqual([
      '"Change","Row","Column","Before","After"', '"changed","2","Desk","Rates","Credit"', '"changed","2","Price","4.0001","4"', '"added","3","","",""', '"removed","9","","",""',
    ]);
    grid.clearComparison();
    expect(grid.getComparison()).toBeNull();
    expect(grid.getPinnedBottomRowCount()).toBe(0);
    expect(host.querySelector('.agr-diff-changed')).toBeNull();
    expect(seen.length).toBeGreaterThanOrEqual(3);
    expect(seen[seen.length - 1]).toBeNull();
  });
  it('keeps your own pinned bottom rows', () => {
    make({ pinnedBottomRowData: [{ id: 't', region: 'Total', desk: '', pnl: 0, qty: 0, price: 0 }] });
    grid.compareWith(yesterday);
    expect(grid.getPinnedBottomRowCount()).toBe(2);
    grid.clearComparison();
    expect(grid.getPinnedBottomRowCount()).toBe(1);
  });
});
