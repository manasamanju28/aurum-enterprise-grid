import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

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
    columnDefs: [{ field: 'name', editable: true }, { field: 'qty', editable: true, cellEditorParams: { min: 0, max: 100 } }],
    rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }, { id: 'c', name: 'Cherry', qty: 3 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  }));
const editor = () => host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
const key = (el: HTMLElement, k: string, extra: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));

describe('editing (AG Grid parity)', () => {
  it('readOnlyEdit fires cellEditRequest and leaves the data alone', () => {
    const req = vi.fn();
    make({ readOnlyEdit: true, onCellEditRequest: req });
    grid.startEditingCell({ rowIndex: 0, colKey: 'name' });
    editor().value = 'Apricot';
    key(editor(), 'Enter');
    expect(grid.getRowNode('a')!.data!.name).toBe('Apple');
    expect(req).toHaveBeenCalledWith(expect.objectContaining({ newValue: 'Apricot', oldValue: 'Apple' }));
  });

  it('min / max validation: revert by default, block keeps the editor open; validateEdit / getEditValidationErrors', () => {
    make();
    grid.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    editor().value = '500';
    key(editor(), 'Enter');
    expect(grid.getRowNode('a')!.data!.qty).toBe(1);
    expect(grid.getEditingCells()).toEqual([]);
    expect(grid.getEditValidationErrors()![0].messages![0]).toContain('100');
    grid.setGridOption('invalidEditValueMode', 'block');
    grid.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    editor().value = '-1';
    expect(grid.validateEdit()![0].messages![0]).toContain('0');
    key(editor(), 'Enter');
    expect(grid.getEditingCells().length).toBe(1);
  });

  it('Enter navigation options, suppressStartEditOnTab, suppressClickEdit', () => {
    make({ enterNavigatesVertically: true, enterNavigatesVerticallyAfterEdit: true, suppressStartEditOnTab: true, suppressClickEdit: true });
    grid.setFocusedCell(0, 'name');
    key(grid.eViewport, 'Enter');
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 1, colId: 'name' });
    expect(grid.getEditingCells()).toEqual([]);
    grid.startEditingCell({ rowIndex: 1, colKey: 'name' });
    editor().value = 'B2';
    key(editor(), 'Enter');
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 2, colId: 'name' });
    grid.startEditingCell({ rowIndex: 2, colKey: 'name' });
    key(editor(), 'Tab');
    expect(grid.getEditingCells()).toEqual([]);
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 2, colId: 'qty' });
    host.querySelector<HTMLElement>('.agr-row[data-row-index="0"] [data-col-id="name"]')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(grid.getEditingCells()).toEqual([]);
  });

  it('undo / redo events', () => {
    make();
    const ev: string[] = [];
    for (const t of ['undoStarted', 'undoEnded', 'redoStarted', 'redoEnded'] as const) grid.addEventListener(t, () => ev.push(t));
    grid.setCellValue(grid.getRowNode('a')!, 'name', 'X', 'edit');
    grid.undoCellEditing();
    grid.redoCellEditing();
    expect(ev).toEqual(['undoStarted', 'undoEnded', 'redoStarted', 'redoEnded']);
  });

  it('full-row validation blocks saving', () => {
    make({ editType: 'fullRow', getFullRowEditValidationErrors: ({ editorsState }) => (editorsState.some((e) => e.value === 'bad') ? ['Name is bad'] : null) });
    grid.startEditingRow(0, 'name');
    const input = host.querySelector<HTMLInputElement>('.agr-row[data-row-index="0"] .agr-cell-editor')!;
    input.value = 'bad';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(grid.saveRowEdit()).toBe(false);
    expect(grid.getRowNode('a')!.data!.name).toBe('Apple');
  });
});
