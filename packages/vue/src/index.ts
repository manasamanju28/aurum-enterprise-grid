import { defineComponent, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, render, type Component, type PropType } from 'vue';
import { createGrid, type CellRendererParams, type FrameworkRendererResult, type Grid, type GridOptions } from '@aurum-grid/core';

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
