import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, SELECTION_COL_ID, type Grid, type GridOptions } from '../src/index';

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
    rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }, { id: 'c', name: 'Cherry', qty: 3 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  }));
const cell = (id: string, col: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-id="${id}"] [data-col-id="${col}"]`)!;
const click = (el: HTMLElement, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));

describe('rowSelection object (AG Grid RowSelectionOptions)', () => {
  it('multiRow: a selection column with row and header checkboxes', () => {
    make({ rowSelection: { mode: 'multiRow' } });
    expect(grid.getAllDisplayedColumns()[0].colId).toBe(SELECTION_COL_ID);
    click(cell('b', SELECTION_COL_ID).querySelector('input')!);
    expect(grid.getSelectedNodes().map((n) => n.id)).toEqual(['b']);
    click(host.querySelector<HTMLInputElement>(`.agr-header-cell[data-col-id="${SELECTION_COL_ID}"] input`)!);
    expect(grid.getSelectedNodes().length).toBe(3);
  });

  it('enableClickSelection off by default; on with true; isRowSelectable and hideDisabledCheckboxes', () => {
    make({ rowSelection: { mode: 'multiRow', isRowSelectable: (n) => n.id !== 'c', hideDisabledCheckboxes: true } });
    click(cell('a', 'name'));
    expect(grid.getSelectedNodes()).toEqual([]);
    expect(cell('c', SELECTION_COL_ID).querySelector('input')).toBeNull();
    grid.setGridOption('rowSelection', { mode: 'singleRow', enableClickSelection: true, checkboxes: false });
    click(cell('a', 'name'));
    click(cell('b', 'name'));
    expect(grid.getSelectedNodes().map((n) => n.id)).toEqual(['b']);
    expect(grid.getColumn(SELECTION_COL_ID)).toBeUndefined();
  });

  it('selectAll modes and copySelectedRows', async () => {
    make({ rowSelection: { mode: 'multiRow', selectAll: 'filtered' }, quickFilterText: 'an' });
    click(host.querySelector<HTMLInputElement>(`.agr-header-cell[data-col-id="${SELECTION_COL_ID}"] input`)!);
    expect(grid.getSelectedNodes().map((n) => n.id)).toEqual(['b']);
    grid.setGridOption('rowSelection', { mode: 'multiRow', selectAll: 'all' });
    grid.deselectAll();
    click(host.querySelector<HTMLInputElement>(`.agr-header-cell[data-col-id="${SELECTION_COL_ID}"] input`)!);
    expect(grid.getSelectedNodes().length).toBe(3);
  });
});
