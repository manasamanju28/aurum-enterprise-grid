import { defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, render, type Component, type PropType } from 'vue';
import { createGrid, type CellRendererParams, type FrameworkRendererResult, type Grid, type GridOptions, type ICellEditor, type ICellEditorParams } from '@aurum-grid/core';

/**
 * <AurumGrid :options="gridOptions" @grid-ready="onReady" />
 * Options are watched shallowly; replacing `rowData`, `columnDefs`, `theme`, etc. updates the grid.
 */
export const AurumGrid = defineComponent({
  name: 'AurumGrid',
  props: {
    options: { type: Object as PropType<GridOptions<any>>, required: true },
    height: { type: [String, Number], default: '100%' },
  },
  emits: ['grid-ready'],
  setup(props, { emit, expose }) {
    const host = ref<HTMLDivElement | null>(null);
    const api = shallowRef<Grid<any> | null>(null);
    let prev: Record<string, unknown> = {};
    onMounted(() => {
      api.value = createGrid(host.value!, { ...props.options });
      prev = { ...props.options };
      emit('grid-ready', api.value);
    });
    watch(
      () => ({ ...props.options }),
      (next) => {
        if (!api.value) return;
        const patch: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(next)) if (prev[k] !== v) patch[k] = v;
        prev = { ...next };
        if (Object.keys(patch).length) api.value.updateGridOptions(patch as GridOptions<any>);
      },
    );
    onBeforeUnmount(() => {
      api.value?.destroy();
      api.value = null;
    });
    expose({ api });
    return () => h('div', { ref: host, style: { height: typeof props.height === 'number' ? `${props.height}px` : props.height, width: '100%' } });
  },
});

/** Use a Vue component as a cell renderer: `cellRenderer: vueCellRenderer(StatusBadge)`. */
export function vueCellRenderer(comp: Component) {
  return (params: CellRendererParams): FrameworkRendererResult => {
    const el = document.createElement('span');
    render(h(comp, { params }), el);
    return {
      element: el,
      update: (p) => render(h(comp, { params: p }), el),
      destroy: () => render(null, el),
    };
  };
}

/**
 * Use a Vue component as a cell editor: `cellEditor: vueCellEditor(AddressForm, { popup: true })`.
 * The component receives `params` and `value`, and emits `update:value` with the new value
 * (so `v-model:value` works inside your own wrappers) — or calls `params.stopEditing()`.
 */
export function vueCellEditor(comp: Component, opts: { popup?: boolean; popupPosition?: 'over' | 'under' } = {}) {
  return (params: ICellEditorParams): ICellEditor => {
    const el = document.createElement('div');
    el.className = 'agr-vue-editor';
    let value = params.value;
    const draw = () => render(h(comp, {
      params, value,
      'onUpdate:value': (v: unknown) => { value = v; params.onValueChange(v); draw(); },
    }), el);
    draw();
    return {
      getGui: () => el,
      getValue: () => value,
      isPopup: () => !!opts.popup,
      getPopupPosition: () => opts.popupPosition ?? 'under',
      afterGuiAttached: () => el.querySelector<HTMLElement>('[autofocus], input, select, textarea, button')?.focus(),
      destroy: () => render(null, el),
    };
  };
}
