import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createGrid, evaluateFormula, columnLetter, parseA1, FORMULA_FUNCTIONS, createTheme, themeLight, themeQuartz, themeBalham, resolveTheme, isGridTheme,
  type Grid, type GridOptions,
} from '../src/index';

interface R { id: string; name: string; price: number | string; qty: number | string; total?: number | string }
let host: HTMLDivElement;
let grid: Grid<R>;
const data = (): R[] => [
  { id: 'a', name: 'Apple', price: 2, qty: 10 },
  { id: 'b', name: 'Banana', price: 3, qty: 5 },
  { id: 'c', name: 'Cherry', price: 10, qty: 1 },
];
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
});
const make = (extra: Partial<GridOptions<R>> = {}) => {
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'price', type: 'numericColumn', editable: true }, { field: 'qty', type: 'numericColumn', editable: true }, { field: 'total', type: 'numericColumn', editable: true }],
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    ...extra,
  });
  return grid;
};
const text = (id: string, col: string) => host.querySelector(`.agr-body .agr-row[data-row-id="${id}"] [data-col-id="${col}"]`)?.textContent;

describe('formula engine', () => {
  it('handles ranges, new functions, text joins and errors', () => {
    const cells: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4 };
    const range = (a: string, b: string) => [a, b].includes('A1') && [a, b].includes('B2') ? [1, 2, 3, 4] : [];
    expect(evaluateFormula('SUM(A1:B2)', (r) => cells[r], range)).toBe(10);
    expect(evaluateFormula('AVERAGE(A1:B2) + COUNT(A1:B2)', (r) => cells[r], range)).toBe(6.5);
    expect(evaluateFormula('MAX(A1:B2, 9)', (r) => cells[r], range)).toBe(9);
    expect(evaluateFormula('"a" & "b" & 1', () => 0)).toBe('ab1');
    expect(evaluateFormula('UPPER(LOWER("MiX")) & LEN("abc")', () => 0)).toBe('MIX3');
    expect(evaluateFormula('AND(1, 0) = 0', () => 0)).toBe(true);
    expect(evaluateFormula('IFERROR(1/0, 7)', () => 0, () => [])).toBe(7);
    expect(evaluateFormula('1/0', () => 0, () => [])).toBe('#DIV/0!');
    expect(evaluateFormula('1/0', () => 0)).toBeNull(); // column formulas keep the old behaviour
    expect(() => evaluateFormula('SUM(A1:B2)', () => 0)).toThrow(/Ranges/);
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(27)).toBe('AB');
    expect(parseA1('AB12')).toEqual({ col: 27, row: 12 });
    expect(parseA1('price')).toBeNull();
    expect(FORMULA_FUNCTIONS.length).toBeGreaterThan(10);
  });
});

describe('cell formulas', () => {
  it('works out "=..." values from the same row and from A1 references', () => {
    const rows = data();
    rows[0].total = '=price*qty';
    rows[1].total = '=SUM(D1, C2)'; // D1 = Apple total (20) + Banana qty (5)
    rows[2].total = '=SUM(B1:B3)';
    make({ rowData: rows, cellFormulas: true });
    expect(grid.getCellValue(grid.getRowNode('a')!, 'total')).toBe(20);
    expect(grid.getCellValue(grid.getRowNode('b')!, 'total')).toBe(25);
    expect(grid.getCellValue(grid.getRowNode('c')!, 'total')).toBe(15);
    expect(text('a', 'total')).toBe('20');
    expect(grid.getCellFormula(grid.getRowNode('a')!, 'total')).toBe('=price*qty');
    expect(grid.getCellAddress(grid.getRowNode('c')!, 'total')).toBe('D3');
  });
  it('updates dependent cells after an edit, sorts by the result, and undo restores the formula', () => {
    const rows = data();
    rows[2].total = '=B1*10';
    make({ rowData: rows, cellFormulas: true, undoRedoCellEditing: true });
    grid.setCellValue(grid.getRowNode('a')!, 'price', 4, 'edit');
    expect(text('c', 'total')).toBe('40');
    grid.setSortModel([{ colId: 'total', sort: 'desc' }]);
    expect(grid.getDisplayedRowAtIndex(0)!.id).toBe('c');
    grid.setCellValue(grid.getRowNode('c')!, 'total', '=1+1', 'edit');
    expect(grid.getCellValue(grid.getRowNode('c')!, 'total')).toBe(2);
    grid.undoCellEditing();
    expect(grid.getRowNode('c')!.data!.total).toBe('=B1*10');
  });
  it('shows spreadsheet errors and rejects formulas that do not parse', () => {
    const rows = data();
    rows[0].total = '=B9';
    rows[1].total = '=D2+1';
    rows[2].total = '=NOPE(1)';
    make({ rowData: rows, cellFormulas: true });
    expect(text('a', 'total')).toBe('#REF!');
    expect(text('b', 'total')).toBe('#CYCLE!');
    expect(text('c', 'total')).toBe('#NAME?');
    const rejected = vi.fn();
    grid.addEventListener('cellEditRejected', rejected);
    expect(grid.setCellValue(grid.getRowNode('a')!, 'total', '=(1+', 'edit')).toBe(false);
    expect(rejected).toHaveBeenCalled();
  });
  it('without cellFormulas, "=" text stays text', () => {
    const rows = data();
    rows[0].name = '=1+1';
    make({ rowData: rows });
    expect(text('a', 'name')).toBe('=1+1');
  });
  it('the editor shows the formula and the formula assistant', async () => {
    const rows = data();
    rows[0].total = '=price*qty';
    make({ rowData: rows, cellFormulas: true });
    grid.startEditingCell({ rowIndex: 0, colKey: 'total' });
    const input = host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    expect(input.value).toBe('=price*qty');
    await new Promise((r) => setTimeout(r, 5));
    const panel = host.querySelector<HTMLElement>('.agr-formula-assist')!;
    expect(panel.hidden).toBe(false);
    expect(panel.querySelector('.agr-formula-address')!.textContent).toBe('D1');
    expect(panel.querySelector('.agr-formula-result')!.textContent).toBe('= 20');
    input.value = '=SU';
    input.setSelectionRange(3, 3);
    input.dispatchEvent(new Event('input'));
    expect([...panel.querySelectorAll('.agr-formula-item code')].map((c) => c.textContent)).toContain('SUM(A1:A10, …)');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(input.value).toBe('=SUM()');
    grid.stopEditing(true);
    expect(host.querySelector('.agr-formula-assist')).toBeNull();
  });
});

describe('calculated columns', () => {
  it('adds, edits and removes a formula column', () => {
    make({ enableCalculatedColumns: true });
    const id = grid.addCalculatedColumn({ headerName: 'Line value', formula: 'price * qty' });
    expect(id).toBe('calc_line_value');
    expect(grid.getCellValue(grid.getRowNode('b')!, id)).toBe(15);
    expect(grid.getColumn(id)!.colDef.calculated).toBe(true);
    grid.updateCalculatedColumn(id, { formula: 'ROUND(price / qty, 2)', headerName: 'Unit' });
    expect(grid.getCellValue(grid.getRowNode('b')!, id)).toBe(0.6);
    expect(grid.getColumn(id)!.headerName).toBe('Unit');
    expect(() => grid.addCalculatedColumn({ headerName: 'Bad', formula: 'price *' })).toThrow();
    expect(grid.removeCalculatedColumn(id)).toBe(true);
    expect(grid.getColumn(id)).toBeUndefined();
    expect(grid.removeCalculatedColumn('name')).toBe(false); // only calculated columns
  });
  it('the dialog checks the formula and previews the first row', () => {
    make({ enableCalculatedColumns: true });
    grid.showCalculatedColumnEditor();
    const [name, formula] = [...document.querySelectorAll<HTMLInputElement>('.agr-calc-editor input')];
    name.value = 'Value';
    formula.value = 'price * qtty';
    formula.dispatchEvent(new Event('input'));
    expect(document.querySelector('.agr-calc-status')!.textContent).toBe('Unknown names: qtty');
    formula.value = 'price * (';
    formula.dispatchEvent(new Event('input'));
    expect(document.querySelector('.agr-calc-status')!.className).toContain('is-error');
    formula.value = 'price * qty';
    formula.dispatchEvent(new Event('input'));
    expect(document.querySelector('.agr-calc-status')!.textContent).toBe('First row: 20');
    [...document.querySelectorAll<HTMLButtonElement>('.agr-calc-editor button')].find((b) => b.textContent === 'Add column')!.click();
    expect(grid.getColumns().some((c) => c.headerName === 'Value')).toBe(true);
  });
});

describe('find', () => {
  it('counts matches, moves between them and highlights the active one', () => {
    make({ findSearchValue: 'an' });
    // AG Grid counts every occurrence: "Banana" holds "an" twice
    expect(grid.findGetTotalMatches()).toBe(2);
    grid.setGridOption('findSearchValue', 'a');
    expect(grid.findGetTotalMatches()).toBe(4); // Apple 1, Banana 3
    const changed = vi.fn();
    grid.addEventListener('findChanged', changed);
    grid.findNext();
    expect(grid.findGetActiveMatch()!.node.id).toBe('a');
    expect(host.querySelector('.agr-cell-find-active')!.textContent).toBe('Apple');
    expect(host.querySelectorAll('.agr-find-match').length).toBeGreaterThan(1);
    grid.findNext();
    expect(grid.findGetActiveMatch()).toMatchObject({ numInMatch: 1, numOverall: 2 });
    expect(grid.findGetActiveMatch()!.node.id).toBe('b');
    expect(host.querySelectorAll('.agr-find-active-match').length).toBe(1);
    grid.findNext();
    grid.findNext();
    expect(grid.findGetActiveMatch()).toMatchObject({ numInMatch: 3, numOverall: 4 });
    grid.findNext();
    expect(grid.findGetActiveMatch()!.numOverall).toBe(1); // wraps around
    grid.findPrevious();
    expect(grid.findGetActiveMatch()!.node.id).toBe('b');
    grid.findGoTo(1);
    expect(grid.findGetActiveMatch()!.node.id).toBe('a');
    const b = grid.getRowNode('b')!;
    expect(grid.findGetNumMatches({ node: b, column: 'name' })).toBe(3);
    expect(grid.findGetParts({ node: b, column: 'name', value: 'Banana' }).map((p) => p.value)).toEqual(['B', 'a', 'n', 'a', 'n', 'a']);
    grid.setGridOption('findOptions', { caseSensitive: true });
    grid.setGridOption('findSearchValue', 'A');
    expect(grid.findGetTotalMatches()).toBe(1);
    grid.setGridOption('findOptions', {});
    grid.setGridOption('findSearchValue', 'a');
    expect(changed).toHaveBeenCalled();
    grid.setGridOption('findSearchValue', '');
    expect(grid.findGetTotalMatches()).toBe(0);
    expect(host.querySelector('.agr-find-match')).toBeNull();
  });
  it('follows filtering and the find bar works with Ctrl+F, Enter and Escape', async () => {
    make({ findBar: true });
    const bar = host.querySelector<HTMLElement>('.agr-find-bar')!;
    expect(bar.hidden).toBe(false);
    grid.setFocusedCell(0, 'name');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    const input = bar.querySelector<HTMLInputElement>('.agr-find-input')!;
    input.value = 'e';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.findGetTotalMatches()).toBe(2); // Apple, Cherry
    expect(bar.querySelector('.agr-find-count')!.textContent).toBe('1 of 2');
    grid.setColumnFilterModel('name', { filterType: 'text', type: 'equals', filter: 'Cherry' });
    expect(grid.findGetTotalMatches()).toBe(1);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(bar.hidden).toBe(true);
    expect(grid.findGetTotalMatches()).toBe(0);
  });
});

describe('quick access toolbar', () => {
  it('shows the default actions and keeps their enabled state current', () => {
    make({ quickAccessToolbar: true, undoRedoCellEditing: true });
    const bar = host.querySelector<HTMLElement>('.agr-qat')!;
    expect(bar.getAttribute('role')).toBe('toolbar');
    const btn = (k: string) => bar.querySelector<HTMLButtonElement>(`[data-key="${k}"]`)!;
    expect(btn('undo').disabled).toBe(true);
    grid.setCellValue(grid.getRowNode('a')!, 'price', 9, 'edit');
    expect(btn('undo').disabled).toBe(false);
    btn('undo').click();
    expect(grid.getRowNode('a')!.data!.price).toBe(2);
    grid.setSortModel([{ colId: 'name', sort: 'desc' }]);
    expect(btn('clearSort').disabled).toBe(false);
    btn('clearSort').click();
    expect(grid.getSortModel()).toEqual([]);
    btn('find').click();
    expect(host.querySelector<HTMLElement>('.agr-find-bar')!.hidden).toBe(false);
  });
  it('takes your own items and can be removed', () => {
    const run = vi.fn();
    make({ quickAccessToolbar: { items: ['copy', { key: 'mine', label: 'Mine', action: run }] } });
    const bar = host.querySelector<HTMLElement>('.agr-qat')!;
    expect([...bar.querySelectorAll('button')].map((b) => b.getAttribute('data-key'))).toEqual(['copy', 'mine']);
    bar.querySelector<HTMLButtonElement>('[data-key="mine"]')!.click();
    expect(run).toHaveBeenCalledWith(grid);
    expect(bar.querySelector('[data-key="mine"]')!.textContent).toBe('Mine');
    grid.setGridOption('quickAccessToolbar', false);
    expect(host.querySelector('.agr-qat')).toBeNull();
  });
});

describe('cell notes', () => {
  it('adds, shows, saves in state and deletes notes', () => {
    make({ cellNotes: { author: 'Ana' } });
    const changed = vi.fn();
    grid.addEventListener('cellNoteChanged', changed);
    grid.setCellNote('b', 'price', 'Check with supplier');
    expect(grid.getCellNote('b', 'price')!.text).toBe('Check with supplier');
    expect(grid.getCellNote('b', 'price')!.author).toBe('Ana');
    expect(host.querySelector('.agr-body .agr-row[data-row-id="b"] [data-col-id="price"]')!.classList.contains('agr-cell-has-note')).toBe(true);
    const state = grid.getState();
    expect(state.cellNotes!.map((n) => n.text)).toEqual(['Check with supplier']);
    grid.setCellNote('b', 'price', null);
    expect(grid.getCellNotes()).toEqual([]);
    grid.setState(state);
    expect(grid.getCellNote('b', 'price')!.text).toBe('Check with supplier');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(grid.getAuditLog().filter((a) => a.action === 'note').length).toBe(2);
  });
  it('the context menu adds and deletes notes through the editor', async () => {
    make({ cellNotes: true });
    const items = grid.contextMenuItems(grid.getRowNode('a')!, grid.getColumn('name')!);
    items.find((i) => i.name === 'Add note…')!.action!();
    await new Promise((r) => setTimeout(r, 5));
    const area = document.querySelector<HTMLTextAreaElement>('.agr-note-text')!;
    area.value = 'Organic';
    [...document.querySelectorAll<HTMLButtonElement>('.agr-note-editor button')].find((b) => b.textContent === 'Save')!.click();
    expect(grid.getCellNote('a', 'name')!.text).toBe('Organic');
    const again = grid.contextMenuItems(grid.getRowNode('a')!, grid.getColumn('name')!);
    expect(again.map((i) => i.name)).toContain('Edit note…');
    again.find((i) => i.name === 'Delete note')!.action!();
    expect(grid.getCellNote('a', 'name')).toBeNull();
  });
  it('readOnly notes have no menu items', () => {
    make({ cellNotes: { readOnly: true } });
    expect(grid.contextMenuItems(grid.getRowNode('a')!, grid.getColumn('name')!).some((i) => /note/i.test(i.name))).toBe(false);
  });
});

describe('theming API', () => {
  it('theme objects with withParams, including AG Grid style parameter names', () => {
    const t = themeLight.withParams({ accentColor: '#e11d48', headerBackgroundColor: '#111827', headerTextColor: '#f9fafb', fontFamily: ['IBM Plex Sans', 'sans-serif'], spacing: 8 }, 'brand');
    expect(isGridTheme(t)).toBe(true);
    expect(t.name).toBe('brand');
    expect(t.tokens.accent).toBe('#e11d48');
    expect(t.tokens.headerBg).toBe('#111827');
    expect(t.tokens.font).toBe('"IBM Plex Sans", sans-serif');
    expect(t.tokens.rowHeight).toBe(34);
    expect(themeLight.tokens.accent).not.toBe('#e11d48'); // the original is untouched
    expect(resolveTheme(t).accent).toBe('#e11d48');
    expect(themeQuartz.tokens.scheme).toBe('light');
    expect(themeBalham.tokens.rowHeight).toBe(28);
    const dark = createTheme('light').withScheme('dark');
    expect(dark.tokens.scheme).toBe('dark');
  });
  it('a grid accepts a theme object as an option and through setTheme', () => {
    make({ theme: themeLight.withParams({ accentColor: '#123456' }) });
    expect(grid.getTheme().accent).toBe('#123456');
    expect(grid.getRootElement().style.getPropertyValue('--agr-accent')).toBe('#123456');
    grid.setTheme(themeLight.withParams({ rowHeight: 50 }));
    expect(grid.getRowNode('a')!.rowHeight).toBe(50);
  });
});
