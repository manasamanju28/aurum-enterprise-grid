import { describe, it, expect } from 'vitest';
import * as React from 'react';
import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';

// `act` moved from react-dom/test-utils to react in 18.3; support the whole 18.x range
const act: (fn: () => unknown) => Promise<void> = (React as any).act ?? (await import('react-dom/test-utils' as string)).act;
import { AurumGrid, useAurumGrid, reactCellRenderer, reactCellEditor, reactComponent, reactFilter, type AurumGridRef, type CustomCellEditorProps, type CustomFilterProps } from '../src/index';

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

  it('useAurumGrid applies changed options after mount', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    let api: any = null;
    let setText: (t: string) => void = () => {};
    function App() {
      const [text, set] = useState('');
      setText = set;
      const g = useAurumGrid({ rowData: [{ a: 'apple' }, { a: 'pear' }], columnDefs: [{ field: 'a' }], quickFilterText: text });
      api = g.api;
      return createElement('div', { ref: g.ref, style: { height: 200 } });
    }
    await act(async () => root.render(createElement(App)));
    await act(async () => {});
    expect(api.getDisplayedRowCount()).toBe(2);
    await act(async () => setText('pear'));
    expect(api.getDisplayedRowCount()).toBe(1);
    await act(async () => root.unmount());
  });

  it('viewport row model: React renderers work from the first rows', async () => {
    const { ModuleRegistry } = await import('@aurum-grid/core');
    const { ViewportRowModelModule } = await import('@aurum-grid/enterprise');
    ModuleRegistry.register(ViewportRowModelModule);
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null as AurumGridRef | null };
    const Badge = (p: { value: unknown }) => createElement('i', { className: 'vp-badge' }, String(p.value));
    const datasource = {
      init(p: any) { p.setRowCount(3); },
      setViewportRange(first: number, last: number, ) {
        const rows: Record<number, unknown> = {};
        for (let i = first; i <= Math.min(last, 2); i++) rows[i] = { n: `row ${i}` };
        params?.setRowData(rows);
      },
    };
    let params: any = null;
    const init = datasource.init;
    datasource.init = (p: any) => { params = p; init(p); };
    await act(async () => root.render(createElement(AurumGrid as any, { ref, height: 300, rowModelType: 'viewport', viewportDatasource: datasource, columnDefs: [{ field: 'n', cellRenderer: reactCellRenderer(Badge as any) }] })));
    await act(async () => {});
    await act(async () => {});
    expect([...host.querySelectorAll('.vp-badge')].map((b) => b.textContent)).toEqual(['row 0', 'row 1', 'row 2']);
    await act(async () => root.unmount());
    ModuleRegistry.unregisterAll();
  });

  it('inline columnDefs + state updates on an edit do not close the editor or lose sort', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null as AurumGridRef | null };
    let setMsg: (m: string) => void = () => {};
    function App() {
      const [msg, set] = useState('');
      setMsg = set;
      return createElement('div', null, createElement('p', null, msg), createElement(AurumGrid as any, {
        ref, height: 300, rowData: [{ id: 'a', q: 1 }, { id: 'b', q: 2 }], getRowId: ({ data }: any) => data.id,
        // a new array and new functions on every render, as people often write it
        columnDefs: [{ field: 'id' }, { field: 'q', editable: true, validator: (v: number) => (v > 0 ? null : 'positive') }],
        onCellEditRejected: (e: any) => set(e.message),
      }));
    }
    await act(async () => root.render(createElement(App)));
    await act(async () => {});
    const api = ref.current!.api!;
    api.applyColumnState({ state: [{ colId: 'q', sort: 'desc' }] });
    api.startEditingCell({ rowIndex: 0, colKey: 'q' });
    await act(async () => setMsg('something changed'));
    expect(api.getEditingCells().length).toBe(1);
    expect(api.getColumnState().find((c: any) => c.colId === 'q').sort).toBe('desc');
    api.stopEditing(true);
    await act(async () => root.unmount());
  });

  it('reactComponent works for headers, overlays and status panels; reactFilter filters rows', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const ref = { current: null as AurumGridRef | null };
    const Header = (p: { displayName: string; progressSort: () => void }) => createElement('button', { className: 'rh', onClick: () => p.progressSort() }, `${p.displayName}*`);
    const Panel = (p: { api: any }) => createElement('span', { className: 'rp' }, `rows=${p.api.getDisplayedRowCount()}`);
    function MinFilter(p: CustomFilterProps<any, number>) {
      return createElement('input', { className: 'rf', value: p.model ?? '', onChange: (e: any) => p.onModelChange(e.target.value === '' ? null : Number(e.target.value)) });
    }
    await act(async () => root.render(createElement(AurumGrid as any, {
      ref, height: 300, rowData: [{ n: 1 }, { n: 5 }, { n: 9 }],
      columnDefs: [{ field: 'n', headerComponent: reactComponent(Header as any), filter: reactFilter(MinFilter, { doesFilterPass: ({ model, value }) => Number(value) >= model }) }],
      statusBar: { statusPanels: [{ statusPanel: reactComponent(Panel as any) }] },
    })));
    await act(async () => {});
    const api = ref.current!.api!;
    expect(host.querySelector('.rh')!.textContent).toBe('N*');
    expect(host.querySelector('.rp')!.textContent).toBe('rows=3');
    await act(async () => (host.querySelector('.rh') as HTMLElement).click());
    expect(api.getSortModel()).toEqual([{ colId: 'n', sort: 'asc' }]);
    await act(async () => api.setFilterModel({ n: 5 } as any));
    expect(api.getDisplayedRowCount()).toBe(2);
    expect(api.getFilterModel()).toEqual({ n: 5 });
    await act(async () => api.openFilterPopup('n'));
    await act(async () => {});
    const input = document.querySelector<HTMLInputElement>('.agr-filter-custom input.rf')!;
    expect(input.value).toBe('5');
    await act(async () => root.unmount());
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
});
