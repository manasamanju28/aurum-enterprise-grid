import { describe, it, expect } from 'vitest';
import { createApp, h, reactive, nextTick, defineComponent } from 'vue';
import { AurumGrid, vueCellRenderer } from '../src/index';

describe('Vue adapter', () => {
  it('mounts, reacts to option changes, renders Vue cells and destroys on unmount', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const options = reactive<any>({
      columnDefs: [{ field: 'n', cellRenderer: vueCellRenderer(defineComponent({ props: ['params'], setup: (p: any) => () => h('i', { class: 'v' }, String(p.params.value)) })) }],
      rowData: [{ n: 1 }, { n: 2 }],
    });
    let api: any;
    const app = createApp({ render: () => h(AurumGrid, { options, height: 300, onGridReady: (a: any) => (api = a) }) });
    app.mount(host);
    await nextTick();
    expect(api.getDisplayedRowCount()).toBe(2);
    expect([...host.querySelectorAll('i.v')].map((e) => e.textContent)).toEqual(['1', '2']);
    options.rowData = [{ n: 9 }];
    await nextTick();
    await nextTick();
    expect(api.getDisplayedRowCount()).toBe(1);
    app.unmount();
    expect(api.isDestroyed()).toBe(true);
  });
});
