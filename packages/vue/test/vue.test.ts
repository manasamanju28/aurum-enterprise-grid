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

  it('Vue component as a popup cell editor (update:value + stopEditing)', async () => {
    const { createGrid } = await import('@aurum-grid/core');
    const { vueCellEditor } = await import('../src/index');
    const { defineComponent, h: vh } = await import('vue');
    const CityEditor = defineComponent({
      props: { params: Object, value: Object },
      emits: ['update:value'],
      setup(props, { emit }) {
        return () => vh('div', { class: 'city-form' }, [
          vh('input', { value: (props.value as any).city, onInput: (e: any) => emit('update:value', { ...(props.value as any), city: e.target.value }) }),
          vh('button', { type: 'button', onClick: () => (props.params as any).stopEditing() }, 'Save'),
        ]);
      },
    });
    const host = document.createElement('div');
    document.body.append(host);
    const g = createGrid<any>(host, {
      rowData: [{ id: 'a', address: { city: 'London' } }], getRowId: ({ data }) => data.id,
      columnDefs: [{ field: 'address', editable: true, cellEditor: vueCellEditor(CityEditor, { popup: true }) }],
    });
    g.startEditingCell({ rowIndex: 0, colKey: 'address' });
    const input = document.querySelector<HTMLInputElement>('.agr-editor-popup .city-form input')!;
    expect(input.value).toBe('London');
    input.value = 'Rome';
    input.dispatchEvent(new Event('input'));
    document.querySelector<HTMLButtonElement>('.city-form button')!.click();
    expect(g.getRowNode('a')!.data.address.city).toBe('Rome');
    g.destroy();
    host.remove();
  });

  it('cell components can inject values provided by the app', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const Cell = defineComponent({ props: ['params'], inject: ['currency'], render() { return h('b', { class: 'money' }, `${(this as any).currency}${(this as any).params.value}`); } });
    const app = createApp({ render: () => h(AurumGrid, { options: { rowData: [{ n: 5 }], columnDefs: [{ field: 'n', cellRenderer: vueCellRenderer(Cell) }] }, height: 200 }) });
    app.provide('currency', '£');
    app.mount(host);
    await nextTick();
    expect(host.querySelector('.money')!.textContent).toBe('£5');
    app.unmount();
  });

  it('vueComponent for headers and vueFilter for column filters', async () => {
    const { vueComponent, vueFilter } = await import('../src/index');
    const host = document.createElement('div');
    document.body.append(host);
    const Header = defineComponent({ props: ['params'], setup: (p: any) => () => h('b', { class: 'vh' }, `${p.params.displayName}!`) });
    const MinFilter = defineComponent({ props: ['params', 'model'], emits: ['update:model'], setup: (p: any) => () => h('input', { class: 'vf', value: p.model ?? '' }) });
    let api: any;
    const app = createApp({ render: () => h(AurumGrid, {
      options: { rowData: [{ n: 1 }, { n: 5 }, { n: 9 }], columnDefs: [{ field: 'n', headerComponent: vueComponent(Header), filter: vueFilter(MinFilter, { doesFilterPass: ({ model, value }: any) => Number(value) >= model }) }] },
      height: 300, onGridReady: (a: any) => (api = a),
    }) });
    app.mount(host);
    await nextTick();
    expect(host.querySelector('.vh')!.textContent).toBe('N!');
    api.setFilterModel({ n: 6 });
    expect(api.getDisplayedRowCount()).toBe(1);
    api.openFilterPopup('n');
    await nextTick();
    expect(document.querySelector<HTMLInputElement>('.agr-filter-custom input.vf')!.value).toBe('6');
    app.unmount();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
});
