import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, inferColumnDefs, ROW_NUMBER_COL_ID, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number; price: number; note?: string }
let host: HTMLDivElement;
let grid: Grid<R>;
const data = (): R[] => [
  { id: 'a', name: 'Apple', qty: 1, price: 10 },
  { id: 'b', name: 'Banana', qty: 2, price: 20 },
  { id: 'c', name: 'Cherry', qty: 3, price: 30 },
];
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  vi.restoreAllMocks();
});
const make = (extra: Partial<GridOptions<R>> = {}) => {
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'qty', type: 'numericColumn' }, { field: 'price', type: 'numericColumn' }],
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    ...extra,
  });
  return grid;
};
const rowEl = (id: string) => host.querySelector<HTMLElement>(`.agr-body .agr-row[data-row-id="${id}"]`)!;
const cellText = (id: string, col: string) => rowEl(id).querySelector<HTMLElement>(`[data-col-id="${col}"]`)?.textContent;

describe('row numbers', () => {
  it('adds a pinned-left column numbered from 1 that is not exported or copied', () => {
    make({ rowNumbers: true });
    expect(grid.getAllDisplayedColumns()[0].colId).toBe(ROW_NUMBER_COL_ID);
    expect(cellText('a', ROW_NUMBER_COL_ID)).toBe('1');
    expect(cellText('c', ROW_NUMBER_COL_ID)).toBe('3');
    expect(grid.getDataAsCsv()).not.toContain('#');
    expect(grid.getDataAsCsv().split(/\r?\n/)[0]).toBe('"Name","Qty","Price"');
    // not part of the user's columns or column state
    expect(grid.getColumns().some((c) => c.colId === ROW_NUMBER_COL_ID)).toBe(false);
    expect(grid.getColumnState().some((s) => s.colId === ROW_NUMBER_COL_ID)).toBe(false);
  });
  it('follows the sort and can be turned off', () => {
    make({ rowNumbers: true });
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    expect(cellText('c', ROW_NUMBER_COL_ID)).toBe('1');
    grid.setGridOption('rowNumbers', false);
    expect(grid.getAllDisplayedColumns().some((c) => c.colId === ROW_NUMBER_COL_ID)).toBe(false);
  });
  it('counts across pages', () => {
    make({ rowNumbers: true, pagination: true, paginationPageSize: 2 });
    grid.paginationGoToNextPage();
    expect(cellText('c', ROW_NUMBER_COL_ID)).toBe('3');
  });
  it('sits on the right in RTL', () => {
    make({ rowNumbers: true, enableRtl: true });
    const cols = grid.getAllDisplayedColumns();
    expect(cols[cols.length - 1].colId).toBe(ROW_NUMBER_COL_ID);
  });
  it('row resizer: dragging sets the row height; double-click resets it', () => {
    make({ rowNumbers: { enableRowResizer: true } });
    const grip = rowEl('a').querySelector<HTMLElement>('.agr-row-resizer')!;
    expect(grip).toBeTruthy();
    const base = grid.getRowNode('a')!.rowHeight;
    const events: unknown[] = [];
    grid.addEventListener('rowHeightChanged', (e) => events.push(e.newValue));
    grip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientY: 100 }) as PointerEvent);
    document.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientY: 140 }) as PointerEvent);
    document.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientY: 140 }) as PointerEvent);
    expect(grid.getRowNode('a')!.rowHeight).toBe(base + 40);
    expect(rowEl('b').style.transform).toBe(`translateY(${base + 40}px)`);
    expect(events).toEqual([base + 40]);
    rowEl('a').querySelector<HTMLElement>('.agr-row-resizer')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(grid.getRowNode('a')!.rowHeight).toBe(base);
  });
});

describe('node.setRowHeight / resetRowHeights', () => {
  it('sets one row height, moves the rows below, and resets', () => {
    make();
    const base = grid.getRowNode('a')!.rowHeight;
    grid.getRowNode('a')!.setRowHeight(100);
    grid.onRowHeightChanged();
    expect(grid.getRowNode('a')!.rowHeight).toBe(100);
    expect(grid.getRowNode('b')!.rowTop).toBe(100);
    grid.resetRowHeights();
    expect(grid.getRowNode('a')!.rowHeight).toBe(base);
    expect(grid.getRowNode('b')!.rowTop).toBe(base);
  });
});

describe('wrapText / autoHeight', () => {
  it('measures autoHeight cells and grows the row', () => {
    // jsdom has no layout: report a tall height for wrapped cells
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const tall = this.classList.contains('agr-cell-auto-height') && this.style.height === 'auto' && this.textContent === 'Banana';
      return { height: tall ? 80 : 20, width: 100, top: 0, left: 0, right: 100, bottom: tall ? 80 : 20, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    make({ columnDefs: [{ field: 'name', wrapText: true, autoHeight: true }, { field: 'qty' }] });
    const base = grid.getRowNode('a')!.rowHeight;
    expect(rowEl('b').querySelector('[data-col-id="name"]')!.classList.contains('agr-cell-wrap')).toBe(true);
    expect(grid.getRowNode('b')!.rowHeight).toBe(81);
    expect(grid.getRowNode('a')!.rowHeight).toBe(base); // short content keeps the normal height
    expect(grid.getRowNode('c')!.rowTop).toBe(base + 81);
  });
});

describe('wrapHeaderText / autoHeaderHeight', () => {
  it('wraps the label and grows the header row to fit', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const tall = this.classList.contains('agr-header-auto-height') && this.style.height === 'auto';
      return { height: tall ? 70 : 20, width: 100, top: 0, left: 0, right: 100, bottom: 20, x: 0, y: 0, toJSON() {} } as DOMRect;
    });
    make({ columnDefs: [{ field: 'name', headerName: 'A very long header name that wraps', wrapHeaderText: true, autoHeaderHeight: true }, { field: 'qty' }] });
    const cell = host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="name"]')!;
    expect(cell.classList.contains('agr-header-wrap')).toBe(true);
    expect(cell.style.height).toBe('70px');
    expect(host.querySelector<HTMLElement>('.agr-header')!.style.height).toBe('70px');
  });
});

describe('colSpan', () => {
  it('widens the cell and hides the cells it covers', () => {
    make({ columnDefs: [{ field: 'name', width: 100, colSpan: ({ data }) => (data?.id === 'b' ? 2 : 1) }, { field: 'qty', width: 80 }, { field: 'price', width: 90 }] });
    const nameB = rowEl('b').querySelector<HTMLElement>('[data-col-id="name"]')!;
    expect(nameB.style.width).toBe('180px');
    expect(nameB.getAttribute('aria-colspan')).toBe('2');
    expect(rowEl('b').querySelector('[data-col-id="qty"]')).toBeNull();
    expect(rowEl('a').querySelector('[data-col-id="qty"]')).not.toBeNull();
    expect(rowEl('a').querySelector<HTMLElement>('[data-col-id="name"]')!.style.width).toBe('100px');
  });
  it('never spans past the end or into another pinned section', () => {
    make({ columnDefs: [{ field: 'name', width: 100, pinned: 'left', colSpan: () => 5 }, { field: 'qty', width: 80 }, { field: 'price', width: 90 }] });
    expect(rowEl('a').querySelector<HTMLElement>('[data-col-id="name"]')!.style.width).toBe('100px');
    grid.destroy();
    make({ columnDefs: [{ field: 'name', width: 100 }, { field: 'qty', width: 80, colSpan: () => 99 }, { field: 'price', width: 90 }] });
    expect(rowEl('a').querySelector<HTMLElement>('[data-col-id="qty"]')!.style.width).toBe('170px');
  });
});

describe('full-width rows', () => {
  it('renders matching rows with fullWidthCellRenderer and the rest normally', () => {
    const destroy = vi.fn();
    make({
      isFullWidthRow: ({ rowNode }) => rowNode.data?.id === 'b',
      fullWidthCellRenderer: (p) => {
        const el = document.createElement('div');
        el.className = 'my-full';
        el.textContent = `Section: ${p.data?.name} at ${p.rowIndex} ${p.extra}`;
        return { element: el, destroy };
      },
      fullWidthCellRendererParams: { extra: 'x' },
    });
    expect(rowEl('b').classList.contains('agr-row-full-width')).toBe(true);
    expect(rowEl('b').querySelector('.my-full')!.textContent).toBe('Section: Banana at 1 x');
    expect(rowEl('b').querySelector('[data-col-id="name"]')).toBeNull();
    expect(cellText('a', 'name')).toBe('Apple');
    grid.setGridOption('isFullWidthRow', () => false);
    expect(destroy).toHaveBeenCalled();
    expect(cellText('b', 'name')).toBe('Banana');
  });
});

describe('pinned rows', () => {
  it('shows pinnedTopRowData and pinnedBottomRowData outside the body, unsorted and unfiltered', () => {
    make({ pinnedTopRowData: [{ id: 'target', name: 'Target', qty: 9, price: 99 }], pinnedBottomRowData: [{ id: 'sum', name: 'Sum', qty: 6, price: 60 }] });
    const top = host.querySelector<HTMLElement>('.agr-pinned-top')!;
    const bottom = host.querySelector<HTMLElement>('.agr-pinned-bottom')!;
    expect(top.hidden).toBe(false);
    expect(top.querySelector('[data-col-id="name"]')!.textContent).toBe('Target');
    expect(bottom.querySelector('[data-col-id="name"]')!.textContent).toBe('Sum');
    expect(grid.getPinnedTopRowCount()).toBe(1);
    expect(grid.getPinnedBottomRow(0)!.data!.name).toBe('Sum');
    expect(grid.getPinnedTopRow(0)!.rowPinned).toBe('top');
    grid.setColumnFilterModel('name', { filterType: 'text', type: 'equals', filter: 'Apple' });
    expect(grid.getDisplayedRowCount()).toBe(1);
    expect(top.querySelector('[data-col-id="name"]')!.textContent).toBe('Target');
    // pinned rows are exported (AG Grid) unless skipPinnedTop / skipPinnedBottom
    expect(grid.getDataAsCsv().split('\r\n')[1]).toContain('Target');
    expect(grid.getDataAsCsv({ skipPinnedTop: true })).not.toContain('Target');
    grid.setGridOption('pinnedTopRowData', []);
    expect(top.hidden).toBe(true);
  });
  it('pinned row nodes support setDataValue and fire cellClicked', () => {
    make({ pinnedTopRowData: [{ id: 't', name: 'Target', qty: 9, price: 99 }] });
    const node = grid.getPinnedTopRow(0)!;
    node.setDataValue('qty', 12);
    expect(host.querySelector('.agr-pinned-top [data-col-id="qty"]')!.textContent).toBe('12');
    const clicked = vi.fn();
    grid.addEventListener('cellClicked', clicked);
    host.querySelector<HTMLElement>('.agr-pinned-top [data-col-id="name"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(clicked.mock.calls[0][0].node.rowPinned).toBe('top');
  });
  it('enableRowPinning: users pin and unpin rows from the context menu', () => {
    make({ enableRowPinning: true, isRowPinnable: (n) => n.data?.id !== 'c' });
    const changed = vi.fn();
    grid.addEventListener('pinnedRowDataChanged', changed);
    const items = grid.contextMenuItems(grid.getRowNode('b')!, grid.getColumn('name')!);
    const pinTop = items.find((i) => i.name === 'Pin row to top')!;
    expect(pinTop).toBeTruthy();
    pinTop.action!();
    expect(grid.getPinnedTopRowCount()).toBe(1);
    expect(host.querySelector('.agr-pinned-top [data-col-id="name"]')!.textContent).toBe('Banana');
    expect(rowEl('b').classList.contains('agr-row-pinned-source')).toBe(true);
    expect(grid.isRowPinned(grid.getRowNode('b')!)).toBe('top');
    expect(changed).toHaveBeenCalledTimes(1);
    // editing the body row shows in the pinned copy
    grid.getRowNode('b')!.setDataValue('qty', 7);
    expect(host.querySelector('.agr-pinned-top [data-col-id="qty"]')!.textContent).toBe('7');
    const unpin = grid.contextMenuItems(grid.getRowNode('b')!, null).find((i) => i.name === 'Unpin row')!;
    unpin.action!();
    expect(grid.getPinnedTopRowCount()).toBe(0);
    // isRowPinnable
    expect(grid.contextMenuItems(grid.getRowNode('c')!, null).some((i) => i.name === 'Pin row to top')).toBe(false);
  });
  it("'bottom' only offers pinning to the bottom", () => {
    make({ enableRowPinning: 'bottom' });
    const names = grid.contextMenuItems(grid.getRowNode('a')!, null).map((i) => i.name);
    expect(names).toContain('Pin row to bottom');
    expect(names).not.toContain('Pin row to top');
  });
});

describe('automatic column generation', () => {
  it('infers columns and filters from the data when columnDefs is missing', () => {
    const defs = inferColumnDefs([{ a: 1, b: 'x', c: true, d: '2024-05-01', e: { k: 1 }, f: null }]);
    expect(defs.map((d) => [d.field, d.filter])).toEqual([['a', 'number'], ['b', 'text'], ['c', 'boolean'], ['d', 'date'], ['e', false], ['f', 'text']]);
    expect(defs[0].type).toBe('numericColumn');
  });
  it('builds a working grid from rowData alone', () => {
    grid = createGrid<R>(host, { rowData: data() });
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['id', 'name', 'qty', 'price']);
    expect(grid.getColumnDefs().length).toBe(4);
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    expect(grid.getDisplayedRowAtIndex(0)!.data!.id).toBe('c');
  });
  it('waits for data that arrives later, and can be turned off', () => {
    grid = createGrid<R>(host, {});
    expect(grid.getColumns().length).toBe(0);
    grid.setGridOption('rowData', data());
    expect(grid.getColumns().length).toBe(4);
    grid.destroy();
    grid = createGrid<R>(host, { rowData: data(), autoGenerateColumnDefs: false });
    expect(grid.getColumns().length).toBe(0);
  });
  it('keeps explicit columnDefs untouched', () => {
    make();
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['name', 'qty', 'price']);
  });
});

describe('cellRendererSelector and cellRendererParams', () => {
  it('picks a renderer per row and passes params', () => {
    make({
      columnDefs: [{
        field: 'name',
        cellRendererParams: { prefix: '>' },
        cellRendererSelector: (p) => (p.data?.id === 'a' ? { component: (q) => `${(q as unknown as { prefix: string; star: string }).prefix}${q.value}${(q as unknown as { star: string }).star}`, params: { star: '*' } } : undefined),
      }],
    });
    expect(cellText('a', 'name')).toBe('>Apple*');
    expect(cellText('b', 'name')).toBe('Banana');
  });
});
