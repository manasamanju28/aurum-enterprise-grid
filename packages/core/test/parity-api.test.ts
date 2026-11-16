import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type Note } from '../src/index';

interface R { id: string; name: string; qty: number }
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
const rows = (): R[] => [
  { id: 'a', name: 'Apple', qty: 1 },
  { id: 'b', name: 'Banana', qty: 2 },
  { id: 'c', name: 'Cherry', qty: 3 },
];
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'qty' }], rowData: rows(), getRowId: ({ data }) => data.id, ...extra }));

describe('AG Grid API methods', () => {
  it('grid id, element, modules, events (dispatchEvent, global listeners, on<Event>)', () => {
    const onFirstThing = vi.fn();
    make({ gridId: 'g1' });
    expect(grid.getGridId()).toBe('g1');
    expect(grid.getGridElement().dataset.gridId).toBe('g1');
    expect(grid.isModuleRegistered('NoSuchModule')).toBe(false);
    const global = vi.fn();
    grid.addGlobalListener(global);
    grid.addEventListener('columnGroupOpened', onFirstThing);
    grid.dispatchEvent({ type: 'columnGroupOpened', columnGroup: null });
    expect(onFirstThing).toHaveBeenCalled();
    expect(global).toHaveBeenCalledWith('columnGroupOpened', expect.objectContaining({ type: 'columnGroupOpened' }));
    grid.removeGlobalListener(global);
    grid.dispatchEvent({ type: 'columnGroupOpened' });
    expect(global).toHaveBeenCalledTimes(1);
  });

  it('columns: displayed lists, neighbours, pinning, defs and names', () => {
    make({ columnDefs: [{ field: 'name', pinned: 'left' }, { field: 'qty' }, { colId: 'x', valueGetter: '1' }] });
    expect(grid.isPinning()).toBe(true);
    expect(grid.isPinningLeft()).toBe(true);
    expect(grid.isPinningRight()).toBe(false);
    expect(grid.getDisplayedLeftColumns().map((c) => c.colId)).toEqual(['name']);
    expect(grid.getDisplayedCenterColumns().map((c) => c.colId)).toEqual(['qty', 'x']);
    const qty = grid.getColumn('qty')!;
    expect(grid.getDisplayedColBefore(qty)!.colId).toBe('name');
    expect(grid.getDisplayedColAfter(qty)!.colId).toBe('x');
    expect(grid.getColumnDef('qty')!.field).toBe('qty');
    expect(grid.getDisplayNameForColumn(qty, 'header')).toBe('Qty');
    grid.moveColumnByIndex(1, 2);
    expect(grid.getAllGridColumns().map((c) => c.colId)).toEqual(['name', 'x', 'qty']);
  });

  it('filters, quick filter, row data and pagination helpers', () => {
    make({ pagination: true, paginationPageSize: 2 });
    expect(grid.isColumnFilterPresent()).toBe(false);
    expect(grid.isQuickFilterPresent()).toBe(false);
    grid.setGridOption('quickFilterText', 'an');
    expect(grid.isQuickFilterPresent()).toBe(true);
    expect(grid.getQuickFilter()).toBe('an');
    const seen: string[] = [];
    grid.forEachNodeAfterFilter((n) => seen.push(n.id));
    expect(seen).toEqual(['b']);
    expect(grid.paginationIsLastPageFound()).toBe(true);
    expect(grid.isRowDataEmpty()).toBe(false);
    expect(grid.isLastRowIndexKnown()).toBe(true);
  });

  it('batch editing (start / commit / cancel)', () => {
    make({ defaultColDef: { editable: true } });
    grid.startBatchEdit();
    expect(grid.isBatchEditing()).toBe(true);
    grid.setCellValue(grid.getRowNode('a')!, 'qty', 9, 'edit');
    expect(grid.getEditRowValues(grid.getRowNode('a')!)).toEqual({ qty: 9 });
    expect(grid.getRowNode('a')!.data!.qty).toBe(1);
    grid.commitBatchEdit();
    expect(grid.getRowNode('a')!.data!.qty).toBe(9);
    expect(grid.isBatchEditing()).toBe(false);
  });

  it('flashCells, sizes, aria and rendered rows', () => {
    make();
    grid.flashCells({ rowNodes: [grid.getRowNode('a')!], columns: ['qty'] });
    expect(host.querySelectorAll('.agr-flash').length).toBe(1);
    expect(grid.getSizesForCurrentTheme().rowHeight).toBeGreaterThan(0);
    grid.setGridAriaProperty('label', 'Fruit');
    expect(host.querySelector('[aria-label="Fruit"]')).toBeTruthy();
    expect(grid.getRenderedNodes().map((n) => n.id)).toEqual(['a', 'b', 'c']);
    expect(grid.getFirstDisplayedRowIndex()).toBe(0);
  });
});

describe('notes through notesDataSource (AG Grid shape)', () => {
  it('reads and writes notes in your store', () => {
    const store = new Map<string, Note>();
    make({
      notesDataSource: {
        getNote: ({ rowNode, column }) => store.get(`${rowNode.id}/${column.colId}`),
        setNote: ({ rowNode, column, note }) => {
          if (note) store.set(`${rowNode.id}/${column.colId}`, note);
          else store.delete(`${rowNode.id}/${column.colId}`);
        },
      },
    });
    const a = grid.getRowNode('a')!;
    grid.setNote({ rowNode: a, column: 'name', note: { text: 'Check price', author: 'Ann' } });
    expect(store.get('a/name')!.text).toBe('Check price');
    expect(grid.getNote({ rowNode: a, column: 'name' })!.author).toBe('Ann');
    grid.refreshNotes();
    expect(host.querySelector('.agr-cell-has-note')).toBeTruthy();
    grid.setNote({ rowNode: a, column: 'name', note: undefined });
    expect(store.size).toBe(0);
  });
});
