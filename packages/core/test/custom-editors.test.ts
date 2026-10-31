import { describe, it, expect, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type ICellEditor, type ICellEditorParams } from '../src/index';

interface Trade { id: string; desk: string; qty: number; country: string; tags: string[]; address: { line1: string; city: string } }
let grid: Grid<Trade> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { grid?.destroy(); host?.remove(); document.querySelectorAll('.agr-editor-popup').forEach((e) => e.remove()); });

const rows = (): Trade[] => [
  { id: 'T1', desk: 'FX', qty: 10, country: 'GB', tags: ['Hedge'], address: { line1: '1 Main St', city: 'London' } },
  { id: 'T2', desk: 'Rates', qty: 20, country: 'DE', tags: [], address: { line1: '2 High St', city: 'Leeds' } },
];

/** A two-field form editor, written exactly as an AG Grid ICellEditor would be. */
class AddressEditor implements ICellEditor<Trade> {
  gui!: HTMLElement;
  line1!: HTMLInputElement;
  city!: HTMLInputElement;
  destroyed = false;
  static instances: AddressEditor[] = [];
  init(p: ICellEditorParams<Trade>) {
    AddressEditor.instances.push(this);
    const v = p.value as Trade['address'];
    this.gui = document.createElement('form');
    this.line1 = Object.assign(document.createElement('input'), { value: v.line1, name: 'line1' });
    this.city = Object.assign(document.createElement('input'), { value: v.city, name: 'city' });
    this.gui.append(this.line1, this.city);
  }
  getGui() { return this.gui; }
  afterGuiAttached() { this.line1.focus(); }
  getValue() { return { line1: this.line1.value, city: this.city.value }; }
  isPopup() { return true; }
  destroy() { this.destroyed = true; }
}

const make = (extra: Partial<GridOptions<Trade>> = {}, colExtra: Record<string, object> = {}) => {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Trade>(host, {
    rowData: rows(), getRowId: ({ data }) => data.id, undoRedoCellEditing: true,
    columnDefs: [
      { field: 'id' },
      { field: 'desk', editable: true, ...colExtra.desk },
      { field: 'qty', editable: true, type: 'numericColumn', validator: (v) => (typeof v === 'number' && v > 0 ? null : 'Must be positive'), ...colExtra.qty },
      { field: 'country', editable: true, cellEditor: 'richSelect', refData: { GB: 'United Kingdom', DE: 'Germany', FR: 'France' }, ...colExtra.country },
      { field: 'tags', editable: true, cellEditor: 'multiSelect', cellEditorParams: { values: ['Hedge', 'Client', 'Internal'] }, ...colExtra.tags },
      { field: 'address', editable: true, cellEditor: AddressEditor, valueFormatter: (p) => `${(p.value as Trade['address']).line1}, ${(p.value as Trade['address']).city}`, ...colExtra.address },
    ],
    ...extra,
  });
  return grid;
};
const cell = (r: number, c: string) => host!.querySelector<HTMLElement>(`.agr-row[data-row-index="${r}"] .agr-cell[data-col-id="${c}"]`)!;
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
const popup = () => document.querySelector<HTMLElement>('.agr-editor-popup');

describe('custom cell editors (ICellEditor)', () => {
  it('opens a class editor as a popup form, saves the object value on Enter, audits & undoes', () => {
    AddressEditor.instances = [];
    const g = make();
    g.startEditingCell({ rowIndex: 0, colKey: 'address' });
    const p = popup()!;
    expect(p).toBeTruthy();
    expect(p.getAttribute('role')).toBe('dialog');
    expect(p.getAttribute('aria-label')).toBe('Edit Address');
    const ed = AddressEditor.instances[0];
    expect(document.activeElement).toBe(ed.line1);
    ed.city.value = 'Bristol';
    key(ed.city, 'Enter');
    expect(popup()).toBeNull();
    expect(ed.destroyed).toBe(true);
    expect(g.getRowNode('T1')!.data.address).toEqual({ line1: '1 Main St', city: 'Bristol' });
    expect(cell(0, 'address').textContent).toBe('1 Main St, Bristol');
    g.undoCellEditing();
    expect(g.getRowNode('T1')!.data.address.city).toBe('London');
  });

  it('Tab moves between fields inside a popup form; Escape cancels', () => {
    AddressEditor.instances = [];
    const g = make();
    g.startEditingCell({ rowIndex: 0, colKey: 'address' });
    const ed = AddressEditor.instances[0];
    const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    ed.line1.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false); // browser moves focus to the next field
    expect(g.getEditingCells()).toHaveLength(1);
    ed.city.value = 'Paris';
    key(ed.city, 'Escape');
    expect(popup()).toBeNull();
    expect(g.getRowNode('T1')!.data.address.city).toBe('London');
  });

  it('factory editors and onValueChange (framework style) both work', () => {
    const g = make({}, {
      desk: {
        cellEditor: (p: ICellEditorParams<Trade>) => {
          const input = Object.assign(document.createElement('input'), { value: String(p.value) });
          input.addEventListener('input', () => p.onValueChange(input.value.toUpperCase()));
          return { getGui: () => input, getValue: () => undefined };
        },
      },
    });
    g.startEditingCell({ rowIndex: 1, colKey: 'desk' });
    const input = cell(1, 'desk').querySelector('input')!;
    input.value = 'credit';
    input.dispatchEvent(new Event('input'));
    key(input, 'Enter');
    expect(g.getRowNode('T2')!.data.desk).toBe('CREDIT');
  });

  it('validators still apply to custom editors and keep the editor open', () => {
    const g = make({}, {
      qty: { cellEditor: () => { const i = Object.assign(document.createElement('input'), { value: '-5' }); return { getGui: () => i, getValue: () => Number(i.value) }; } },
    });
    g.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    expect(g.stopEditing(false)).toBe(false);
    expect(cell(0, 'qty').textContent).toContain('Must be positive');
    expect(g.getRowNode('T1')!.data.qty).toBe(10);
    g.stopEditing(true);
    expect(g.getEditingCells()).toHaveLength(0);
  });

  it('isCancelBeforeStart refuses to open; isCancelAfterEnd discards', () => {
    const g = make({}, {
      desk: { cellEditor: () => ({ getGui: () => document.createElement('input'), getValue: () => 'X', isCancelBeforeStart: () => true }) },
      qty: { cellEditor: () => ({ getGui: () => document.createElement('input'), getValue: () => 99, isCancelAfterEnd: () => true }) },
    });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    expect(g.getEditingCells()).toHaveLength(0);
    g.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    g.stopEditing(false);
    expect(g.getRowNode('T1')!.data.qty).toBe(10);
  });

  it('cellEditorSelector picks a different editor per row and receives params', () => {
    const seen: unknown[] = [];
    const g = make({}, {
      desk: {
        cellEditorSelector: (p: { data: Trade }) => (p.data.id === 'T2'
          ? { component: (ep: ICellEditorParams<Trade>) => { seen.push(ep.cellEditorParams.mode); const i = document.createElement('input'); return { getGui: () => i, getValue: () => 'Picked' }; }, params: { mode: 'special' } }
          : undefined),
      },
    });
    g.startEditingCell({ rowIndex: 1, colKey: 'desk' });
    g.stopEditing(false);
    expect(seen).toEqual(['special']);
    expect(g.getRowNode('T2')!.data.desk).toBe('Picked');
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    expect(cell(0, 'desk').querySelector('input.agr-cell-editor')).toBeTruthy(); // built-in text editor
    g.stopEditing(true);
  });

  it('cellEditorParams can be a function of the row (per-row choices)', () => {
    const g = make({}, {
      desk: { cellEditor: 'select', cellEditorParams: (p: { data: Trade }) => ({ values: p.data.id === 'T1' ? ['FX', 'Credit'] : ['Rates', 'Equities'] }) },
    });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    const opts = [...cell(0, 'desk').querySelectorAll('option')].map((o) => o.textContent);
    expect(opts).toEqual(['FX', 'Credit']);
    g.stopEditing(true);
  });
});

describe('select editors with labels (AG Grid #1228)', () => {
  it('select shows labels but stores keys; refData drives display', () => {
    const g = make({}, { country: { cellEditor: 'select' } });
    expect(cell(0, 'country').textContent).toBe('United Kingdom');
    g.startEditingCell({ rowIndex: 0, colKey: 'country' });
    const sel = cell(0, 'country').querySelector('select')!;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['United Kingdom', 'Germany', 'France']);
    sel.value = 'FR';
    sel.dispatchEvent(new Event('change'));
    expect(g.getRowNode('T1')!.data.country).toBe('FR');
    expect(cell(0, 'country').textContent).toBe('France');
  });

  it('{ value, label } pairs work without refData', () => {
    const g = make({}, { desk: { cellEditor: 'select', cellEditorParams: { values: [{ value: 'FX', label: 'Foreign exchange' }, { value: 'RT', label: 'Rates' }] } } });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    expect([...cell(0, 'desk').querySelectorAll('option')].map((o) => o.textContent)).toEqual(['Foreign exchange', 'Rates']);
    g.stopEditing(true);
  });
});

describe('richSelect / multiSelect', () => {
  it('richSelect: combobox + listbox, type to filter, arrows + Enter choose', () => {
    const g = make();
    g.startEditingCell({ rowIndex: 0, colKey: 'country', key: 'f' });
    const box = popup()!;
    const search = box.querySelector<HTMLInputElement>('[role="combobox"]')!;
    expect(search.value).toBe('f');
    expect(document.activeElement).toBe(search);
    const options = () => [...box.querySelectorAll('[role="option"]')].map((o) => o.textContent);
    search.dispatchEvent(new Event('input'));
    expect(options()).toEqual(['France']);
    expect(search.getAttribute('aria-activedescendant')).toMatch(/-o0$/);
    key(search, 'Enter');
    expect(popup()).toBeNull();
    expect(g.getRowNode('T1')!.data.country).toBe('FR');
  });

  it('multiSelect: Space toggles, Done saves an array, display joins labels', () => {
    const g = make();
    g.startEditingCell({ rowIndex: 1, colKey: 'tags' });
    const box = popup()!;
    const search = box.querySelector<HTMLInputElement>('[role="combobox"]')!;
    expect(box.querySelector('[role="listbox"]')!.getAttribute('aria-multiselectable')).toBe('true');
    key(search, ' ');
    key(search, 'ArrowDown');
    key(search, 'ArrowDown');
    key(search, ' ');
    expect(box.querySelector('.agr-rs-count')!.textContent).toBe('2 selected');
    box.querySelector<HTMLButtonElement>('.agr-rs-done')!.click();
    expect(g.getRowNode('T2')!.data.tags).toEqual(['Hedge', 'Internal']);
    expect(cell(1, 'tags').textContent).toBe('Hedge, Internal');
  });
});

describe('custom editors in full-row editing', () => {
  it('inline custom editor value is saved with the row; popup editor opens from a button', () => {
    AddressEditor.instances = [];
    const g = make({ editType: 'fullRow' }, {
      desk: { cellEditor: () => { const i = Object.assign(document.createElement('input'), { value: 'FX' }); return { getGui: () => i, getValue: () => i.value }; } },
    });
    g.startEditingRow(0, 'desk');
    const deskInput = cell(0, 'desk').querySelector('input')!;
    deskInput.value = 'Credit';
    const trigger = cell(0, 'address').querySelector<HTMLButtonElement>('.agr-row-popup-trigger')!;
    expect(trigger.getAttribute('aria-label')).toBe('Edit Address: 1 Main St, London');
    trigger.click();
    const ed = AddressEditor.instances.at(-1)!;
    ed.city.value = 'York';
    key(ed.city, 'Enter');
    expect(popup()).toBeNull();
    expect(g.isRowEditing()).toBe(true); // closing the popup does not end the row edit
    expect(cell(0, 'address').querySelector('.agr-row-popup-trigger')!.textContent).toContain('York');
    expect(g.saveRowEdit()).toBe(true);
    const d = g.getRowNode('T1')!.data;
    expect(d.desk).toBe('Credit');
    expect(d.address.city).toBe('York');
  });

  it('destroys custom editors on cancel', () => {
    const destroy = vi.fn();
    const g = make({ editType: 'fullRow' }, { desk: { cellEditor: () => ({ getGui: () => document.createElement('input'), getValue: () => 'Z', destroy }) } });
    g.startEditingRow(0);
    g.cancelRowEdit();
    expect(destroy).toHaveBeenCalled();
    expect(g.getRowNode('T1')!.data.desk).toBe('FX');
  });
});
