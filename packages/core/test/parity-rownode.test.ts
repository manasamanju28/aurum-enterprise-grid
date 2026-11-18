import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, RowNode, type Grid, type GridOptions, type RowNodeEvent } from '../src/index';

interface R { id: string; name: string; qty: number; info?: { code: string } }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const rows = (): R[] => [{ id: 'a', name: 'Apple', qty: 1, info: { code: 'A1' } }, { id: 'b', name: 'Banana', qty: 2 }, { id: 'c', name: 'Cherry', qty: 3 }];
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name', editable: true }, { field: 'qty', editable: true, valueGetter: (p) => (p.data ? p.data.qty * 10 : null) }, { field: 'info.code' }],
    rowData: rows(),
    getRowId: ({ data }) => data.id,
    rowSelection: { mode: 'multiRow' },
    ...extra,
  }));
const node = (id: string) => grid.getRowNode(id)!;

describe('row node members (AG Grid IRowNode)', () => {
  it('state getters', () => {
    make({ pinnedTopRowData: [{ id: 'p', name: 'Pinned', qty: 0 }] });
    const a = node('a');
    expect(a.displayed).toBe(true);
    expect(a.destroyed).toBe(false);
    expect(a.selectable).toBe(true);
    expect(a.isRowPinned()).toBe(false);
    expect(a.primaryRow).toBe(a);
    expect(a.sourceRowIndex).toBe(0);
    expect(a.failedLoad).toBe(false);
    expect(a.childrenAfterSort).toEqual([]);
    expect(a.allChildrenCount).toBeNull();
    expect(a.uiLevel).toBe(0);
    expect(a.isFullWidthCell()).toBe(false);
    const pinned = grid.getPinnedTopRow(0)!;
    expect(pinned.isRowPinned()).toBe(true);
    grid.setGridOption('rowData', rows());
    // getRowId keeps the same nodes; a removed row becomes destroyed
    grid.applyTransaction({ remove: [{ id: 'a' } as R] });
    expect(a.destroyed).toBe(true);
    expect(a.displayed).toBe(false);
  });

  it('selectable follows isRowSelectable', () => {
    make({ rowSelection: { mode: 'multiRow', isRowSelectable: (n) => n.data?.id !== 'b' } });
    expect(node('a').selectable).toBe(true);
    expect(node('b').selectable).toBe(false);
  });

  it('getDataValue: data, value, data-raw, batch', () => {
    make({ batchEditing: true } as Partial<GridOptions<R>>);
    const a = node('a');
    expect(a.getDataValue('qty')).toBe(10);
    expect(a.getDataValue('qty', 'value')).toBe(10);
    expect(a.getDataValue('qty', 'data-raw')).toBe(1);
    expect(a.getDataValue('info.code', 'data-raw')).toBe('A1');
    grid.setCellValue(a, 'name', 'Apricot', 'edit');
    expect(a.getDataValue('name', 'batch')).toBe('Apricot');
    expect(a.getDataValue('name')).toBe('Apple');
  });

  it("getDataValue 'edit' reads the open editor", () => {
    make();
    grid.startEditingCell({ rowIndex: 0, colKey: 'name' });
    host.querySelector<HTMLInputElement>('.agr-cell-editor')!.value = 'Typing';
    expect(node('a').getDataValue('name', 'edit')).toBe('Typing');
    expect(node('a').getDataValue('name')).toBe('Apple');
  });

  it('node events: rowSelected, dataChanged, cellChanged, rowIndexChanged, expandedChanged', () => {
    make();
    const a = node('a');
    const seen: string[] = [];
    const fn = (e: RowNodeEvent<R>) => seen.push(e.type);
    for (const t of ['rowSelected', 'dataChanged', 'cellChanged', 'rowIndexChanged', 'displayedChanged'] as const) a.addEventListener(t, fn);
    a.setSelected(true);
    a.setData({ id: 'a', name: 'Avocado', qty: 1 });
    a.setDataValue('name', 'Apricot');
    grid.applyColumnState({ state: [{ colId: 'name', sort: 'desc' }] });
    expect(seen).toEqual(['rowSelected', 'dataChanged', 'cellChanged', 'rowIndexChanged']);
    a.removeEventListener('rowSelected', fn);
    a.setSelected(false);
    expect(seen.filter((t) => t === 'rowSelected').length).toBe(1);
  });

  it('mouseEnter / mouseLeave and isHovered', () => {
    make();
    const a = node('a');
    const enter = vi.fn();
    const leave = vi.fn();
    a.addEventListener('mouseEnter', enter);
    a.addEventListener('mouseLeave', leave);
    const cell = host.querySelector('.agr-row[data-row-index="0"] .agr-cell')!;
    cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(enter).toHaveBeenCalledTimes(1);
    expect(a.isHovered()).toBe(true);
    cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    expect(leave).toHaveBeenCalledTimes(1);
    expect(a.isHovered()).toBe(false);
  });

  it('quickFilterAggregateText and resetQuickFilterAggregateText', () => {
    make({ quickFilterText: 'apple' });
    const a = node('a');
    expect(a.quickFilterAggregateText).toContain('APPLE');
    a.resetQuickFilterAggregateText();
    expect(a.quickFilterAggregateText).toBeNull();
  });

  it('depthFirstSearch visits children before the row; getRoute; child position', () => {
    const x = new RowNode<R>('x');
    x.group = true;
    x.key = 'x';
    const kids = ['b', 'c'].map((k) => {
      const n = new RowNode<R>(k, { id: k, name: k, qty: 0 });
      n.key = k;
      n.parent = x;
      return n;
    });
    x.childrenAfterGroup = kids;
    x.childrenAfterFilter = kids;
    const order: string[] = [];
    x.depthFirstSearch((n) => order.push(n.id));
    expect(order).toEqual(['b', 'c', 'x']);
    expect(kids[0].getRoute()).toEqual(['x', 'b']);
    expect(new RowNode('plain').getRoute()).toBeUndefined();
    expect(kids[0].firstChild).toBe(true);
    expect(kids[1].lastChild).toBe(true);
    expect(kids[1].childIndex).toBe(1);
  });
});

describe('column events (column.addEventListener)', () => {
  it('fires width, visible, sort, pinned, filter and move events', () => {
    make();
    const col = grid.getColumn('name')!;
    const seen: string[] = [];
    for (const t of ['widthChanged', 'visibleChanged', 'sortChanged', 'pinnedChanged', 'filterChanged', 'filterActiveChanged', 'leftChanged', 'displayedChanged'] as const) col.addEventListener(t, (e) => seen.push(e.type));
    grid.setColumnWidths([{ key: 'name', newWidth: 222 }]);
    grid.applyColumnState({ state: [{ colId: 'name', sort: 'asc' }] });
    grid.setColumnsPinned(['name'], 'right');
    grid.setFilterModel({ name: { filterType: 'text', type: 'contains', filter: 'a' } });
    grid.moveColumns(['qty'], 0);
    grid.setColumnsVisible(['name'], false);
    for (const t of ['widthChanged', 'sortChanged', 'pinnedChanged', 'filterChanged', 'filterActiveChanged', 'visibleChanged', 'displayedChanged']) expect(seen).toContain(t);
  });
  it('deprecated helpers', () => {
    make();
    const col = grid.getColumn('info.code')!;
    expect(col.isFieldContainsDots()).toBe(true);
    expect(col.isSortNone()).toBe(true);
    expect(col.getRight()).toBe(col.getLeft() + col.getActualWidth());
    expect(col.isGreaterThanMax(1e9)).toBe(col.colDef.maxWidth != null);
    expect(typeof col.getInstanceId()).toBe('number');
  });
});
