import { describe, it, expect } from 'vitest';
import { createElement, act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AurumGrid, reactCellRenderer, reactCellEditor, type AurumGridRef, type CustomCellEditorProps } from '../src/index';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('React adapter', () => {
  it('mounts, renders React cell renderers via portals, updates props and destroys on unmount', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null as AurumGridRef | null };
    let destroyedCount = 0;
    const Badge = (p: { value: unknown }) => createElement('b', { className: 'badge' }, String(p.value));
    let setRows: (r: any[]) => void = () => {};
    function App() {
      const [rows, set] = useState([{ id: 'a', status: 'Open' }, { id: 'b', status: 'Closed' }]);
      setRows = set;
      return createElement(AurumGrid as any, {
        ref, height: 300, rowData: rows, getRowId: ({ data }: any) => data.id,
        columnDefs: [{ field: 'id' }, { field: 'status', cellRenderer: reactCellRenderer(Badge as any) }],
        onGridPreDestroyed: () => destroyedCount++,
      });
    }
    await act(async () => root.render(createElement(App)));
    await act(async () => {});
    expect(ref.current!.api!.getDisplayedRowCount()).toBe(2);
    expect([...host.querySelectorAll('.badge')].map((b) => b.textContent)).toEqual(['Open', 'Closed']);
    await act(async () => setRows([{ id: 'c', status: 'Pending' }]));
    await act(async () => {});
    expect(ref.current!.api!.getDisplayedRowCount()).toBe(1);
    expect(host.querySelector('.badge')!.textContent).toBe('Pending');
    const api = ref.current!.api!;
    await act(async () => root.unmount());
    expect(api.isDestroyed()).toBe(true);
    expect(host.querySelector('.agr-root')).toBeNull();
  });

  it('React component as a popup form editor (controlled value + stopEditing)', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null as AurumGridRef | null };
    type Addr = { line1: string; city: string };
    function AddressForm(p: CustomCellEditorProps) {
      const v = p.value as Addr;
      return createElement('div', { className: 'addr-form' },
        createElement('input', { 'aria-label': 'City', value: v.city, onChange: (e: any) => p.onValueChange({ ...v, city: e.target.value }) }),
        createElement('button', { type: 'button', onClick: () => p.stopEditing() }, 'Save'));
    }
    await act(async () => root.render(createElement(AurumGrid as any, {
      ref, height: 300, rowData: [{ id: 'a', address: { line1: '1 Main St', city: 'London' } }], getRowId: ({ data }: any) => data.id,
      columnDefs: [{ field: 'id' }, { field: 'address', editable: true, cellEditor: reactCellEditor(AddressForm, { popup: true }), valueFormatter: (q: any) => q.value.city }],
    })));
    await act(async () => {});
    const api = ref.current!.api!;
    await act(async () => api.startEditingCell({ rowIndex: 0, colKey: 'address' }));
    await act(async () => {});
    const input = document.querySelector<HTMLInputElement>('.agr-editor-popup .addr-form input')!;
    expect(input.value).toBe('London');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => { setter.call(input, 'Paris'); input.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(document.querySelector<HTMLInputElement>('.addr-form input')!.value).toBe('Paris');
    await act(async () => document.querySelector<HTMLButtonElement>('.addr-form button')!.click());
    expect(document.querySelector('.agr-editor-popup')).toBeNull();
    expect(api.getRowNode('a')!.data.address).toEqual({ line1: '1 Main St', city: 'Paris' });
    await act(async () => root.unmount());
  });
});
