import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, parseTsv, toTsv, type Grid } from '../src/index';

describe('TSV round trip (Excel / Google Sheets format)', () => {
  it('parses plain rows and ignores one trailing line break', () => {
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseTsv('one')).toEqual([['one']]);
    expect(parseTsv('a\t\tc')).toEqual([['a', '', 'c']]);
  });
  it('parses quoted cells with tabs, line breaks and doubled quotes', () => {
    expect(parseTsv('"line 1\nline 2"\tx\n"say ""hi"""\t"a\tb"')).toEqual([['line 1\nline 2', 'x'], ['say "hi"', 'a\tb']]);
  });
  it('keeps a quote that does not wrap the whole cell', () => {
    expect(parseTsv('5" screen\t"half\tz')).toEqual([['5" screen', '"half', 'z']]);
  });
  it('toTsv output parses back to the same values', () => {
    const rows = [['plain', 'tab\there', 'new\nline', '"quoted"', ''], ['=1+1', 'x', 'y', 'z', '']];
    expect(parseTsv(toTsv(rows))).toEqual(rows);
  });
});

interface R { id: string; name: string; qty: number; price: number }
let host: HTMLDivElement;
let grid: Grid<R>;
const data = (): R[] => [
  { id: 'a', name: 'Apple', qty: 1, price: 10 },
  { id: 'b', name: 'Banana', qty: 2, price: 20 },
  { id: 'c', name: 'Cherry', qty: 3, price: 30 },
];
beforeEach(() => {
  host = document.createElement('div');
  host.style.height = '400px';
  host.style.width = '600px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const make = (extra: object = {}) => {
  grid = createGrid<R>(host, {
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    undoRedoCellEditing: true,
    columnDefs: [
      { field: 'name', editable: true },
      { field: 'qty', editable: true, valueParser: (p) => Number(p.newValue), validator: (v) => (typeof v === 'number' && v >= 0 ? null : 'Must be 0 or more') },
      { field: 'price' },
    ],
    ...extra,
  });
  return grid;
};

describe('paste', () => {
  it('pastes a block from the focused cell as one undo step, skipping read-only and invalid cells', () => {
    make();
    grid.setFocusedCell(0, 'name');
    const n = grid.pasteFromText('Avocado\t5\t99\nBlueberry\t-1\t99\n');
    expect(n).toBe(3); // name×2, qty 5; qty -1 rejected; price not editable
    expect(grid.getRowNode('a')!.data).toMatchObject({ name: 'Avocado', qty: 5, price: 10 });
    expect(grid.getRowNode('b')!.data).toMatchObject({ name: 'Blueberry', qty: 2 });
    grid.undoCellEditing();
    expect(grid.getRowNode('a')!.data).toMatchObject({ name: 'Apple', qty: 1 });
    expect(grid.getRowNode('b')!.data.name).toBe('Banana');
  });
  it('fires one cellValueChanged per written cell with source "paste"', () => {
    make();
    const seen: string[] = [];
    grid.addEventListener('cellValueChanged', (e) => seen.push(`${e.colId}:${e.source}`));
    grid.setFocusedCell(1, 'name');
    grid.pasteFromText('Blackberry');
    expect(seen).toEqual(['name:paste']);
  });
  it('a multi-line quoted cell lands in one cell', () => {
    make();
    grid.setFocusedCell(0, 'name');
    grid.pasteFromText('"Two\nlines"');
    expect(grid.getRowNode('a')!.data.name).toBe('Two\nlines');
    expect(grid.getRowNode('b')!.data.name).toBe('Banana');
  });
  it('processCellFromClipboard can change each value; suppressClipboardPaste turns paste off', () => {
    make({ processCellFromClipboard: (p: { value: unknown }) => String(p.value).toUpperCase() });
    grid.setFocusedCell(0, 'name');
    grid.pasteFromText('kiwi');
    expect(grid.getRowNode('a')!.data.name).toBe('KIWI');
    grid.setGridOption('suppressClipboardPaste', true);
    expect(grid.pasteFromText('lime')).toBe(0);
    expect(grid.getRowNode('a')!.data.name).toBe('KIWI');
  });
  it('does nothing when the focused column is hidden', () => {
    make();
    grid.setFocusedCell(0, 'name');
    grid.setColumnsVisible(['name'], false);
    expect(grid.pasteFromText('x')).toBe(0);
  });
  it('with batchEditing the pasted values wait for approval', () => {
    make({ batchEditing: true });
    grid.setFocusedCell(0, 'name');
    expect(grid.pasteFromText('Pending')).toBe(1);
    expect(grid.getRowNode('a')!.data.name).toBe('Apple');
    expect(grid.getPendingEdits().length).toBe(1);
  });
  it('unchanged values are not counted as rejected', () => {
    make();
    const r = grid.setCellValues([{ node: grid.getRowNode('a')!, colId: 'name', value: 'Apple' }]);
    expect(r).toEqual({ applied: 0, rejected: 0, unchanged: 1 });
  });
});

describe('copy', () => {
  it('copyFocusedCellToClipboard copies the focused cell even when rows are selected', async () => {
    make({ rowSelection: 'multiple' });
    const write = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: write }, configurable: true });
    grid.getRowNode('a')!.setSelected(true);
    grid.setFocusedCell(2, 'name');
    expect(await grid.copyFocusedCellToClipboard()).toBe('Cherry');
    expect(write).toHaveBeenCalledWith('Cherry');
  });
  it('selected rows are copied as quoted TSV and through processCellForClipboard', async () => {
    make({ rowSelection: 'multiple', processCellForClipboard: (p: { value: unknown; column: { colId: string } }) => (p.column.colId === 'price' ? `£${p.value}` : p.value) });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockResolvedValue(undefined) }, configurable: true });
    grid.getRowNode('a')!.setData({ id: 'a', name: 'Multi\nline', qty: 1, price: 10 });
    grid.getRowNode('a')!.setSelected(true);
    const text = await grid.copySelectedRowsToClipboard();
    expect(parseTsv(text)).toEqual([['Multi\nline', '1', '£10']]);
  });
});

describe('API edge cases', () => {
  it('autoSizeColumns ignores unknown column ids instead of throwing', () => {
    make();
    expect(() => grid.autoSizeColumns(['name', 'nope'])).not.toThrow();
  });
  it('sizeColumnsToFit keeps suppressSizeToFit columns and respects maxWidth', () => {
    grid = createGrid<R>(host, {
      rowData: data(),
      columnDefs: [{ field: 'name', width: 100, suppressSizeToFit: true }, { field: 'qty', width: 100, maxWidth: 150 }, { field: 'price', width: 100 }],
    });
    vi.spyOn(grid as any, 'viewportWidth').mockReturnValue(602);
    grid.sizeColumnsToFit();
    const w = Object.fromEntries(grid.getColumnState().map((c) => [c.colId, c.width]));
    expect(w.name).toBe(100);
    expect(w.qty).toBe(150);
    expect(w.price).toBe(350);
  });
  it('an invalid paginationPageSize falls back to 100 rows', () => {
    make({ pagination: true, paginationPageSize: Number.NaN });
    expect(grid.paginationGetPageSize()).toBe(100);
    expect(grid.getDisplayedRowCount()).toBe(3);
  });
  it('single selection fires rowSelected for the row that is deselected', () => {
    make({ rowSelection: 'single' });
    const events: string[] = [];
    grid.addEventListener('rowSelected', (e) => events.push(`${e.node!.id}:${e.node!.selected}`));
    grid.getRowNode('a')!.setSelected(true);
    grid.getRowNode('b')!.setSelected(true);
    expect(events).toEqual(['a:true', 'a:false', 'b:true']);
  });
  it('changing defaultColDef applies to existing columns', () => {
    make();
    expect(grid.getColumn('price')!.colDef.editable).toBeFalsy();
    grid.setGridOption('defaultColDef', { editable: true });
    expect(grid.isCellEditable(grid.getColumn('price')!, grid.getRowNode('a')!)).toBe(true);
  });
});

describe('AG Grid style row node methods', () => {
  it('setSelected, isSelected, setDataValue, setData and updateData work on a node', () => {
    make({ rowSelection: 'multiple' });
    const a = grid.getRowNode('a')!;
    a.setSelected(true);
    expect(a.isSelected()).toBe(true);
    grid.getRowNode('b')!.setSelected(true, true);
    expect(a.isSelected()).toBe(false);
    expect(a.setDataValue('qty', '7')).toBe(true);
    expect(a.data!.qty).toBe(7);
    a.setData({ id: 'a', name: 'Apricot', qty: 1, price: 1 });
    expect(host.querySelector('.agr-row[row-id="a"], .agr-row[data-row-index="0"]')!.textContent).toContain('Apricot');
    a.updateData({ id: 'a', name: 'Avocado', qty: 1, price: 1 });
    expect(grid.getRowNode('a')!.data!.name).toBe('Avocado');
  });
  it('throws a clear error after the grid is destroyed', () => {
    make();
    const a = grid.getRowNode('a')!;
    grid.destroy();
    expect(() => a.setSelected(true)).toThrow(/not in a live grid/);
  });
  it('finds the right grid when there are two', () => {
    make({ rowSelection: 'multiple' });
    const host2 = document.createElement('div');
    document.body.append(host2);
    const other = createGrid<R>(host2, { rowData: data(), getRowId: ({ data: d }) => d.id, rowSelection: 'multiple', columnDefs: [{ field: 'name' }] });
    other.getRowNode('a')!.setSelected(true);
    expect(other.getSelectedNodes().length).toBe(1);
    expect(grid.getSelectedNodes().length).toBe(0);
    other.destroy();
    host2.remove();
  });
});

describe('changing the row model through setGridOption', () => {
  it("setGridOption('datasource') loads and renders rows", async () => {
    grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }] });
    grid.updateGridOptions({ rowModelType: 'infinite', datasource: { getRows: (p) => p.successCallback(data(), 3) } });
    await new Promise((r) => setTimeout(r, 0));
    expect(grid.getDisplayedRowCount()).toBe(3);
    expect(host.querySelectorAll('.agr-row[data-row-index]').length).toBeGreaterThan(0);
  });
});

describe('defaultColDef updates from frameworks', () => {
  it('an identical new object (inline in React) does not rebuild the columns', () => {
    make();
    grid.setGridOption('defaultColDef', { sortable: true, valueFormatter: (p: { value: unknown }) => String(p.value) });
    const header = host.querySelector('.agr-header-cell');
    const events: string[] = [];
    grid.addEventListener('displayedColumnsChanged', () => events.push('rebuilt'));
    grid.setGridOption('defaultColDef', { sortable: true, valueFormatter: (p: { value: unknown }) => String(p.value) });
    expect(events).toEqual([]);
    expect(host.querySelector('.agr-header-cell')).toBe(header);
    grid.setGridOption('defaultColDef', { sortable: false });
    expect(events).toEqual(['rebuilt']);
  });
});

describe('new columnDefs from a framework re-render', () => {
  it('an identical new array keeps an open editor and uses the new functions', () => {
    make();
    let label = 'A';
    const defs = () => [{ field: 'name', editable: true, valueFormatter: (p: { value: unknown }) => `${label}:${p.value}` }, { field: 'qty' }, { field: 'price' }];
    grid.setGridOption('columnDefs', defs());
    grid.startEditingCell({ rowIndex: 0, colKey: 'name' });
    expect(grid.getEditingCells().length).toBe(1);
    label = 'B';
    grid.setGridOption('columnDefs', defs());
    expect(grid.getEditingCells().length).toBe(1);
    grid.stopEditing(true);
    grid.refreshCells({ force: true });
    expect(host.querySelector('.agr-row[data-row-index="0"] .agr-cell[data-col-id="name"]')!.textContent).toContain('B:');
  });
  it("a changed array keeps the user's sort and width unless the new definition sets them", () => {
    make();
    grid.applyColumnState({ state: [{ colId: 'qty', sort: 'desc', width: 222 }] });
    grid.setGridOption('columnDefs', [{ field: 'name' }, { field: 'qty', headerName: 'Quantity' }, { field: 'price' }]);
    const qty = grid.getColumnState().find((c) => c.colId === 'qty')!;
    expect(qty.sort).toBe('desc');
    expect(qty.width).toBe(222);
    grid.setGridOption('columnDefs', [{ field: 'name' }, { field: 'qty', sort: 'asc' }, { field: 'price' }]);
    expect(grid.getColumnState().find((c) => c.colId === 'qty')!.sort).toBe('asc');
  });
});
