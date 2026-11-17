import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, inferColumnDefs, type Grid, type GridOptions } from '../src/index';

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
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'qty' }],
    rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  }));

describe('AG Grid option shapes', () => {
  it('autoSizeStrategy fitProvidedWidth and fitCellContents; sizeColumnsToFit({ width })', () => {
    make({ autoSizeStrategy: { type: 'fitProvidedWidth', width: 400 } });
    const total = () => grid.getAllDisplayedColumns().reduce((s, c) => s + c.getActualWidth(), 0);
    expect(Math.abs(total() - 400)).toBeLessThanOrEqual(2);
    grid.sizeColumnsToFit({ width: 600, columnLimits: [{ key: 'qty', maxWidth: 100 }] });
    expect(grid.getColumn('qty')!.getActualWidth()).toBe(100);
    grid.destroy();
    make({ autoSizeStrategy: { type: 'fitCellContents', defaultMaxWidth: 90 }, columnDefs: [{ field: 'name' }, { field: 'qty', suppressAutoSize: true, width: 333 }] });
    expect(grid.getColumn('name')!.getActualWidth()).toBeLessThanOrEqual(90);
    expect(grid.getColumn('qty')!.getActualWidth()).toBe(333);
  });

  it('paginationPageSizeSelector false hides the selector; editType singleCell edits one cell', () => {
    make({ pagination: true, paginationPageSizeSelector: false, editType: 'singleCell', defaultColDef: { editable: true } });
    expect(host.querySelector<HTMLSelectElement>('.agr-page-size')!.hidden).toBe(true);
    grid.startEditingCell({ rowIndex: 0, colKey: 'name' });
    expect(grid.getEditingCells().length).toBe(1);
  });

  it('autoGenerateColumnDefs object: nested objects grouped / flattened / skipped, arrays', () => {
    const rows = [{ id: 1, address: { city: 'Leeds', zip: 'LS1' }, tags: ['a', 'b'] }];
    const grouped = inferColumnDefs(rows, 50, { objectValues: 'group' }) as Array<{ field?: string; children?: Array<{ field: string }> }>;
    expect(grouped.find((d) => d.children)!.children!.map((c) => c.field)).toEqual(['address.city', 'address.zip']);
    const flat = inferColumnDefs(rows, 50, { objectValues: 'flatten', arrayValues: 'skip' }) as Array<{ field: string }>;
    expect(flat.map((d) => d.field)).toEqual(['id', 'address.city', 'address.zip']);
    const skip = inferColumnDefs(rows, 50, { objectValues: 'skip' }) as Array<{ field: string }>;
    expect(skip.map((d) => d.field)).toEqual(['id', 'tags']);
  });
});
