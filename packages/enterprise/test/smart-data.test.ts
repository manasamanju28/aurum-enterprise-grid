import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; desk: string; trader: string; pnl: number | string; qty: number }
const rows = (): R[] => [
  { id: '1', desk: 'Rates', trader: 'Ada', pnl: 100, qty: 10 },
  { id: '2', desk: 'FX', trader: 'Ben ', pnl: 250, qty: 12 },
  { id: '3', desk: 'Rates', trader: 'Cy', pnl: -40, qty: 11 },
  { id: '4', desk: 'Credit', trader: '', pnl: 900, qty: 9 },
  { id: '5', desk: 'FX', trader: 'Dee', pnl: 60, qty: 10 },
  { id: '6', desk: 'Rates', trader: 'Eve', pnl: 75, qty: 13 },
  { id: '7', desk: 'FX', trader: 'Fay', pnl: 'n/a', qty: 12 },
  { id: '8', desk: 'Credit', trader: 'Gus', pnl: 80, qty: 11 },
  { id: '1', desk: 'Rates', trader: 'Hal', pnl: 90, qty: 10 },
];

let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  host.style.height = '500px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'id' }, { field: 'desk', filter: 'set' }, { field: 'trader' }, { field: 'pnl', type: 'numericColumn' }, { field: 'qty' }], rowData: rows(), getRowId: ({ data }) => `${data.id}-${data.trader}`, ...o }));
const cell = (rowId: string, col: string) => {
  const n = grid.getRowNode(rowId)!;
  return host.querySelector<HTMLElement>(`.agr-row[data-row-index="${n.rowIndex}"] .agr-cell[data-col-id="${col}"]`)!;
};

describe('colour rules', () => {
  it('styles matching cells, whole rows, and data bars / colour scales / icons', () => {
    make({ formatRules: [{ colId: 'pnl', type: 'greaterThan', value: 200, style: { background: '#ffd966' } }, { colId: 'pnl', type: 'lessThan', value: 0, style: { color: '#cc0000', bold: true }, applyToRow: true }] });
    expect(cell('2-Ben ', 'pnl').style.backgroundColor).toBe('rgb(255, 217, 102)');
    expect(cell('1-Ada', 'pnl').style.backgroundColor).toBe('');
    // the whole row of the negative P&L
    expect(cell('3-Cy', 'trader').style.color).toBe('rgb(204, 0, 0)');
    expect(cell('3-Cy', 'trader').style.fontWeight).toBe('700');

    grid.setFormatRules([{ colId: 'qty', type: 'dataBar' }, { colId: 'pnl', type: 'colorScale' }, { colId: 'qty', type: 'iconSet', icons: 'traffic' }]);
    const q = cell('6-Eve', 'qty');
    expect(q.classList.contains('agr-cf-bar')).toBe(true);
    expect(q.style.getPropertyValue('--agr-cf-bar')).toBe('100.0%');
    expect(q.classList.contains('agr-cf-high')).toBe(true);
    expect(cell('4-', 'qty').classList.contains('agr-cf-low')).toBe(true);
    expect(cell('4-', 'pnl').style.backgroundColor).toBe('rgb(99, 190, 123)'); // highest → green end of the scale
  });

  it('top N, duplicates and text rules; rules are saved in the grid state', () => {
    make();
    grid.addFormatRule({ colId: 'pnl', type: 'top', count: 2, style: { background: '#00ff00' } });
    const dupId = grid.addFormatRule({ colId: 'id', type: 'duplicate', style: { background: '#ff0000' } });
    grid.addFormatRule({ colId: 'desk', type: 'contains', value: 'red', style: { italic: true } });
    expect(cell('4-', 'pnl').style.backgroundColor).toBe('rgb(0, 255, 0)');
    expect(cell('2-Ben ', 'pnl').style.backgroundColor).toBe('rgb(0, 255, 0)');
    expect(cell('1-Ada', 'pnl').style.backgroundColor).toBe('');
    expect(cell('1-Hal', 'id').style.backgroundColor).toBe('rgb(255, 0, 0)');
    expect(cell('2-Ben ', 'id').style.backgroundColor).toBe('');
    expect(cell('8-Gus', 'desk').style.fontStyle).toBe('italic');
    const state = grid.getState();
    expect((state.extra?.formatRules as unknown[]).length).toBe(3);
    grid.removeFormatRule(dupId);
    expect(grid.getFormatRules()).toHaveLength(2);
    grid.destroy();
    make({ initialState: state });
    expect(grid.getFormatRules()).toHaveLength(3);
    expect(cell('1-Hal', 'id').style.backgroundColor).toBe('rgb(255, 0, 0)');
  });

  it('the column menu offers Colour rules; the panel adds a rule', () => {
    make();
    const items = (grid as unknown as { columnMenuList(c: unknown): Array<{ name: string; action?: () => void }> }).columnMenuList?.(grid.getColumn('pnl'));
    if (items) expect(items.map((i) => i.name)).toContain('Colour rules…');
    grid.showFormatRules('pnl');
    const panel = host.querySelector<HTMLElement>('.agr-cf-panel')!;
    expect(panel).toBeTruthy();
    const sel = panel.querySelector<HTMLSelectElement>('select')!;
    sel.value = 'greaterThan';
    sel.dispatchEvent(new Event('change'));
    panel.querySelector<HTMLInputElement>('input[type="text"]')!.value = '500';
    panel.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(grid.getFormatRules()).toEqual([expect.objectContaining({ colId: 'pnl', type: 'greaterThan', value: 500 })]);
    expect(panel.querySelectorAll('.agr-cf-list li')).toHaveLength(1);
  });
});

describe('column insights', () => {
  it('profiles numbers and text, and filters on a click', () => {
    make();
    const p = grid.getColumnProfile('qty')!;
    expect(p.rows).toBe(9);
    expect(p.numbers).toMatchObject({ min: 9, max: 13, median: 11 });
    expect(p.histogram!.reduce((a, b) => a + b.count, 0)).toBe(9);
    const d = grid.getColumnProfile('desk')!;
    expect(d.type).toBe('text');
    expect(d.top[0]).toMatchObject({ value: 'Rates', count: 4 });
    expect(d.distinct).toBe(3);
    const t = grid.getColumnProfile('trader')!;
    expect(t.blanks).toBe(1);
    expect(grid.getColumnProfile('pnl')!.type).toBe('mixed');

    grid.showColumnProfile('desk');
    const panel = host.querySelector<HTMLElement>('.agr-ci-panel')!;
    expect(panel.textContent).toContain('Rates');
    panel.querySelector<HTMLButtonElement>('.agr-ci-top button')!.click();
    expect(grid.getDisplayedRowCount()).toBe(4);
    expect(grid.getFilterModel().desk).toMatchObject({ filterType: 'set', values: ['Rates'] });
  });
});

describe('data check', () => {
  it('finds blanks, duplicate keys, wrong types and stray spaces, and marks the cells', () => {
    make();
    const issues = grid.checkDataQuality({ required: ['trader'], unique: ['id'] });
    const kinds = issues.map((i) => `${i.kind}:${i.colId}`);
    expect(kinds).toEqual(expect.arrayContaining(['blank:trader', 'duplicate:id', 'type:pnl', 'whitespace:trader']));
    expect(issues.find((i) => i.kind === 'type')!.rowIds).toEqual(['7-Fay']);
    grid.showDataQuality({ required: ['trader'], unique: ['id'] });
    expect(cell('7-Fay', 'pnl').classList.contains('agr-dq-flag')).toBe(true);
    expect(cell('7-Fay', 'pnl').title).toContain('not numbers');
    expect(host.querySelector('.agr-dq-panel')!.textContent).toContain('problems found');
    grid.clearDataQuality();
    expect(cell('7-Fay', 'pnl').classList.contains('agr-dq-flag')).toBe(false);
  });
});
