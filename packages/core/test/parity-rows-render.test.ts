import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number; 'a.b'?: string; nest?: { x: number } }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  document.querySelectorAll('link[data-agr-font], style[data-agr-theme-for]').forEach((e) => e.remove());
});
const rows = (): R[] => [{ id: '1', name: 'b', qty: 2 }, { id: '2', name: 'a', qty: 1 }, { id: '3', name: 'c', qty: 3 }];
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'qty' }], rowData: rows(), getRowId: ({ data }) => data.id, ...extra }));
const rowEl = (id: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-id="${id}"]`)!;
const order = () => [...Array(grid.getDisplayedRowCount()).keys()].map((i) => grid.getDisplayedRowAtIndex(i)!.id);
const click = (colId: string, init: MouseEventInit = {}) => host.querySelector(`.agr-header-cell[data-col-id="${colId}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));

describe('row styling', () => {
  it('rowStyle, getRowStyle, rowClass, getBusinessKeyForNode', () => {
    make({ rowStyle: { fontWeight: 'bold' }, getRowStyle: (p) => (p.data?.qty === 3 ? { color: 'red' } : undefined), rowClass: ['r1', 'r2'], getBusinessKeyForNode: (n) => `key-${n.data!.name}` });
    expect(rowEl('1').style.fontWeight).toBe('bold');
    expect(rowEl('3').style.color).toBe('red');
    expect(rowEl('1').style.color).toBe('');
    expect(rowEl('1').classList.contains('r1') && rowEl('1').classList.contains('r2')).toBe(true);
    expect(rowEl('2').getAttribute('row-business-key')).toBe('key-a');
  });
  it('suppressRowTransform positions rows with top', () => {
    make({ suppressRowTransform: true });
    expect(rowEl('2').style.transform).toBe('');
    expect(rowEl('2').style.top).not.toBe('');
  });
  it('row hover class, suppressRowHoverHighlight, columnHoverHighlight', () => {
    make({ columnHoverHighlight: true });
    host.querySelector('.agr-row[data-row-id="1"] [data-col-id="qty"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(rowEl('1').classList.contains('agr-row-hover')).toBe(true);
    expect(host.querySelectorAll('.agr-cell.agr-column-hover[data-col-id="qty"]').length).toBe(3);
    expect(host.querySelector('.agr-header-cell.agr-column-hover[data-col-id="qty"]')).not.toBeNull();
    grid.destroy();
    make({ suppressRowHoverHighlight: true });
    host.querySelector('.agr-row[data-row-id="1"] [data-col-id="qty"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(rowEl('1').classList.contains('agr-row-hover')).toBe(false);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-no-row-hover')).toBe(true);
  });
  it('processRowPostCreate runs once per new row element', () => {
    const fn = vi.fn();
    make({ processRowPostCreate: fn });
    expect(fn).toHaveBeenCalledTimes(3);
    expect(fn.mock.calls[0][0].eRow).toBeInstanceOf(HTMLElement);
  });
});

describe('sorting options', () => {
  it('multiSortKey ctrl, suppressMultiSort, alwaysMultiSort', () => {
    make({ multiSortKey: 'ctrl' });
    click('name');
    click('qty', { shiftKey: true });
    expect(grid.getColumn('name')!.sort).toBeNull(); // shift isn't the multi key
    click('name', { ctrlKey: true });
    expect([grid.getColumn('qty')!.sort, grid.getColumn('name')!.sort]).toEqual(['asc', 'asc']);
    grid.destroy();
    make({ suppressMultiSort: true });
    click('name');
    click('qty', { shiftKey: true });
    expect(grid.getColumn('name')!.sort).toBeNull();
    grid.destroy();
    make({ alwaysMultiSort: true });
    click('name');
    click('qty');
    expect([grid.getColumn('name')!.sort, grid.getColumn('qty')!.sort]).toEqual(['asc', 'asc']);
  });
  it('postSortRows reorders after the sort', () => {
    make({ postSortRows: (p) => { const i = p.nodes.findIndex((n) => n.id === '3'); if (i > 0) p.nodes.unshift(...p.nodes.splice(i, 1)); } });
    grid.applyColumnState({ state: [{ colId: 'name', sort: 'asc' }] });
    expect(order()).toEqual(['3', '2', '1']);
  });
  it('deltaSort gives the same result as a full sort', () => {
    make({ deltaSort: true });
    grid.applyColumnState({ state: [{ colId: 'qty', sort: 'asc' }] });
    grid.applyTransaction({ add: [{ id: '4', name: 'd', qty: 0 }] });
    expect(order()).toEqual(['4', '2', '1', '3']);
  });
});

describe('row data options', () => {
  it('with getRowId, new rowData keeps the row objects and state; resetRowDataOnUpdate starts afresh', () => {
    make({ rowSelection: { mode: 'multiRow' } });
    const n = grid.getRowNode('1')!;
    n.setSelected(true);
    grid.setGridOption('rowData', rows().map((r) => ({ ...r, qty: r.qty * 10 })));
    expect(grid.getRowNode('1')).toBe(n);
    expect(n.data!.qty).toBe(20);
    expect(n.selected).toBe(true);
    grid.destroy();
    make({ resetRowDataOnUpdate: true, rowSelection: { mode: 'multiRow' } });
    const m = grid.getRowNode('1')!;
    m.setSelected(true);
    grid.setGridOption('rowData', rows());
    expect(grid.getRowNode('1')).not.toBe(m);
    expect(grid.getRowNode('1')!.selected).toBe(false);
  });
  it('suppressMaintainUnsortedOrder keeps the current order for rows that stay', () => {
    make({ suppressMaintainUnsortedOrder: true });
    grid.setGridOption('rowData', [{ id: '4', name: 'n', qty: 0 }, ...rows().reverse()]);
    expect(order()).toEqual(['1', '2', '3', '4']);
    grid.destroy();
    make();
    grid.setGridOption('rowData', [{ id: '4', name: 'n', qty: 0 }, ...rows().reverse()]);
    expect(order()).toEqual(['4', '3', '2', '1']);
  });
  it('suppressModelUpdateAfterUpdateTransaction keeps the sort after an update', () => {
    make({ suppressModelUpdateAfterUpdateTransaction: true });
    grid.applyColumnState({ state: [{ colId: 'qty', sort: 'asc' }] });
    grid.applyTransaction({ update: [{ id: '2', name: 'a', qty: 99 }] });
    expect(order()).toEqual(['2', '1', '3']);
    expect(grid.getCellValue({ rowNode: grid.getRowNode('2')!, colKey: 'qty' })).toBe(99);
  });
  it('suppressFieldDotNotation reads and writes literal keys; a literal key wins anyway', () => {
    make({ suppressFieldDotNotation: true, columnDefs: [{ field: 'a.b' as never, editable: true }, { field: 'nest.x' as never }], rowData: [{ id: '1', name: '', qty: 0, 'a.b': 'lit', nest: { x: 5 } }] });
    const n = grid.getRowNode('1')!;
    expect(grid.getCellValue({ rowNode: n, colKey: 'a.b' })).toBe('lit');
    expect(grid.getCellValue({ rowNode: n, colKey: 'nest.x' })).toBeUndefined();
    grid.setCellValue(n, 'a.b', 'new');
    expect(n.data!['a.b']).toBe('new');
  });
});

describe('values', () => {
  it('valueCache runs a valueGetter once until the data changes', () => {
    const getter = vi.fn((p: { data?: R }) => (p.data?.qty ?? 0) * 2);
    make({ valueCache: true, columnDefs: [{ field: 'name', editable: true }, { colId: 'dbl', valueGetter: getter }] });
    const n = grid.getRowNode('1')!;
    const calls = getter.mock.calls.length;
    grid.getCellValue({ rowNode: n, colKey: 'dbl' });
    grid.getCellValue({ rowNode: n, colKey: 'dbl' });
    expect(getter.mock.calls.length).toBe(calls);
    grid.setCellValue(n, 'name', 'z');
    grid.getCellValue({ rowNode: n, colKey: 'dbl' });
    expect(getter.mock.calls.length).toBeGreaterThan(calls);
  });
  it('valueCacheNeverExpires keeps values until expireValueCache', () => {
    let k = 1;
    make({ valueCache: true, valueCacheNeverExpires: true, columnDefs: [{ field: 'name', editable: true }, { colId: 'v', valueGetter: () => k }] });
    const n = grid.getRowNode('1')!;
    expect(grid.getCellValue({ rowNode: n, colKey: 'v' })).toBe(1);
    k = 2;
    grid.setCellValue(n, 'name', 'z');
    expect(grid.getCellValue({ rowNode: n, colKey: 'v' })).toBe(1);
    grid.expireValueCache();
    expect(grid.getCellValue({ rowNode: n, colKey: 'v' })).toBe(2);
  });
  it('enableCellExpressions evaluates "=" values', () => {
    make({ enableCellExpressions: true, rowData: [{ id: '1', name: '=1+2', qty: 0 }] });
    expect(grid.getCellValue({ rowNode: grid.getRowNode('1')!, colKey: 'name' })).toBe(3);
  });
  it('suppressChangeDetection redraws only the edited cell', () => {
    make({ suppressChangeDetection: true, columnDefs: [{ field: 'qty', editable: true }, { colId: 'dbl', valueGetter: (p) => (p.data?.qty ?? 0) * 2 }] });
    const n = grid.getRowNode('1')!;
    grid.setCellValue(n, 'qty', 50);
    expect(host.querySelector('.agr-row[data-row-id="1"] [data-col-id="qty"]')!.textContent).toBe('50');
    expect(host.querySelector('.agr-row[data-row-id="1"] [data-col-id="dbl"]')!.textContent).toBe('4');
  });
  it('getCellRendererInstances', () => {
    class Comp { el = document.createElement('b'); init() { this.el.textContent = 'x'; } getGui() { return this.el; } }
    make({ columnDefs: [{ field: 'name', cellRenderer: Comp }, { field: 'qty' }] });
    expect(grid.getCellRendererInstances().length).toBe(3);
    expect(grid.getCellRendererInstances({ rowNodes: [grid.getRowNode('1')!] })[0]).toBeInstanceOf(Comp);
    expect(grid.getCellRendererInstances({ columns: ['qty'] }).length).toBe(0);
  });
});

describe('rendering & layout', () => {
  it('at most 500 rows are drawn unless suppressMaxRenderedRowRestriction', () => {
    const many = Array.from({ length: 700 }, (_, i) => ({ id: String(i), name: 'n', qty: i }));
    make({ rowData: many, suppressRowVirtualisation: true });
    expect(host.querySelectorAll('.agr-body .agr-row').length).toBe(500);
    grid.destroy();
    make({ rowData: many, suppressRowVirtualisation: true, suppressMaxRenderedRowRestriction: true });
    expect(host.querySelectorAll('.agr-body .agr-row').length).toBe(700);
  });
  it("domLayout 'print' draws every row and column", () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ id: String(i), name: 'n', qty: i }));
    make({ rowData: many, domLayout: 'print' });
    expect(host.querySelectorAll('.agr-body .agr-row').length).toBe(80);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-print-layout')).toBe(true);
  });
  it('ensureDomOrder keeps rows in display order in the DOM', () => {
    make({ ensureDomOrder: true });
    grid.applyColumnState({ state: [{ colId: 'name', sort: 'desc' }] });
    expect([...host.querySelectorAll<HTMLElement>('.agr-body .agr-row')].map((r) => r.dataset.rowId)).toEqual(['3', '1', '2']);
  });
  it('enableContentVisibilityAuto after the delay', async () => {
    make({ enableContentVisibilityAuto: true, contentVisibilityAutoDelay: 5 });
    await new Promise((r) => setTimeout(r, 30));
    expect(host.querySelector<HTMLElement>('.agr-root')!.style.getPropertyValue('content-visibility')).toBe('auto');
  });
  it('themeCssLayer / themeStyleContainer / styleNonce / loadThemeGoogleFonts', () => {
    const container = document.createElement('div');
    document.body.append(container);
    make({ themeCssLayer: 'grid', themeStyleContainer: container, styleNonce: 'abc', loadThemeGoogleFonts: true, theme: { font: 'Inter, sans-serif' } as never });
    const st = container.querySelector<HTMLStyleElement>('style[data-agr-theme-for]')!;
    expect(st.textContent).toMatch(/^@layer grid \{ \.agr-root\[data-grid-id=/);
    expect(st.nonce).toBe('abc');
    expect(host.querySelector<HTMLElement>('.agr-root')!.style.getPropertyValue('--agr-bg')).toBe('');
    const link = document.querySelector<HTMLLinkElement>('link[data-agr-font="Inter"]')!;
    expect(link.href).toContain('fonts.googleapis.com/css2?family=Inter');
    container.remove();
  });
  it('getDocument, suppressTouch, suppressAnimationFrame are accepted and used', () => {
    const getDocument = vi.fn(() => document);
    make({ getDocument, suppressTouch: true, suppressAnimationFrame: true, rowDragManaged: true, columnDefs: [{ field: 'name', rowDrag: true }] });
    expect(grid.getGridDocument()).toBe(document);
    expect(getDocument).toHaveBeenCalled();
    expect(grid.ignoresTouch({ pointerType: 'touch' } as PointerEvent)).toBe(true);
    expect(grid.ignoresTouch({ pointerType: 'mouse' } as PointerEvent)).toBe(false);
  });
});
