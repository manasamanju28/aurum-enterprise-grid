import { describe, it, expect } from 'vitest';
import { createElement, act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AurumGrid, reactCellRenderer, type AurumGridRef } from '../src/index';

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
});
