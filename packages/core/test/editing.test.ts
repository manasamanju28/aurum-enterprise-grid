import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, rowActionsRenderer, type Grid, type GridOptions } from '../src/index';

interface Row { id: string; name: string; qty: number; status: string }
let grid: Grid<Row> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { grid?.destroy(); host?.remove(); });
const make = (extra: Partial<GridOptions<Row>> = {}) => {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: [{ id: 'A', name: 'Alpha', qty: 1, status: 'Open' }, { id: 'B', name: 'Beta', qty: 2, status: 'Open' }],
    getRowId: ({ data }) => data.id, editType: 'fullRow', undoRedoCellEditing: true,
    columnDefs: [
      { field: 'id' },
      { field: 'name', editable: true },
      { field: 'qty', type: 'numericColumn', editable: true, validator: (v) => (typeof v === 'number' && v > 0 ? null : 'Qty must be positive') },
      { field: 'status', editable: true, cellEditor: 'select', cellEditorParams: { values: ['Open', 'Closed'] } },
      { colId: 'actions', cellRenderer: rowActionsRenderer<Row>({ delete: true }) as never, sortable: false, filter: false },
    ],
    ...extra,
  });
  return grid;
};
const editors = () => [...host!.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.agr-row[data-row-index="0"] .agr-cell-editor')];
const type = (el: HTMLInputElement | HTMLSelectElement, v: string) => { el.value = v; el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input')); };

describe('full-row editing', () => {
  it('opens every editable cell, saves all fields as one undo step', () => {
    const g = make();
    const changed: unknown[] = [];
    g.addEventListener('rowValueChanged' as never, (e: unknown) => changed.push(e));
    g.startEditingCell({ rowIndex: 0, colKey: 'name' });
    expect(g.isRowEditing(g.getRowNode('A'))).toBe(true);
    const [name, qty, status] = editors();
    expect(editors()).toHaveLength(3);
    type(name, 'Alpha 2');
    type(qty, '5');
    type(status, 'Closed');
    expect(g.saveRowEdit()).toBe(true);
    expect(g.getRowNode('A')!.data).toMatchObject({ name: 'Alpha 2', qty: 5, status: 'Closed' });
    expect(changed).toHaveLength(1);
    g.undoCellEditing();
    expect(g.getRowNode('A')!.data).toMatchObject({ name: 'Alpha', qty: 1, status: 'Open' });
  });

  it('keeps the row open and shows errors when a value is invalid; nothing is half-saved', () => {
    const g = make();
    g.startEditingRow(0);
    const [name, qty] = editors();
    type(name, 'Changed');
    type(qty, '-3');
    expect(g.saveRowEdit()).toBe(false);
    expect(g.getRowNode('A')!.data.name).toBe('Alpha');
    expect(host!.querySelector('.agr-cell-error')!.textContent).toBe('Qty must be positive');
    type(editors()[1], '4');
    expect(g.saveRowEdit()).toBe(true);
    expect(g.getRowNode('A')!.data).toMatchObject({ name: 'Changed', qty: 4 });
  });

  it('Escape cancels and the actions column switches Edit → Save/Cancel', () => {
    const g = make();
    const actions = () => host!.querySelector('.agr-row[data-row-index="0"] .agr-row-actions')!;
    expect(actions().querySelector('[aria-label="Edit row"]')).toBeTruthy();
    (actions().querySelector('[aria-label="Edit row"]') as HTMLButtonElement).click();
    expect(actions().querySelector('[aria-label="Save row"]')).toBeTruthy();
    const [name] = editors();
    type(name, 'Nope');
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(g.isRowEditing()).toBe(false);
    expect(g.getRowNode('A')!.data.name).toBe('Alpha');
  });

  it('delete action removes the row', async () => {
    const g = make();
    (host!.querySelector('.agr-row[data-row-index="1"] [aria-label="Delete row"]') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(g.getRowNode('B')).toBeUndefined();
  });

  it('with batchEditing the saved row becomes pending until committed', () => {
    const g = make({ batchEditing: true });
    g.startEditingRow(0);
    type(editors()[0], 'Pending name');
    g.saveRowEdit();
    expect(g.getPendingEdits()).toHaveLength(1);
    expect(g.getRowNode('A')!.data.name).toBe('Alpha');
    g.commitPendingEdits();
    expect(g.getRowNode('A')!.data.name).toBe('Pending name');
  });
});
