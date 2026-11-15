import {
  defineComponent, getCurrentInstance, h, onBeforeUnmount, onMounted, ref, shallowRef, watch, render,
  type AppContext, type Component, type PropType, type VNode,
} from 'vue';
import {
  createGrid, type CellRendererParams, type FilterComponentParams, type FrameworkRendererResult, type Grid, type GridOptions, type ICellEditor,
  type ICellEditorParams, type IFilter, type RowNode,
} from '@aurum-grid/core';

/** The Vue app each grid lives in, so cell components can use provide/inject, plugins (router, i18n, Pinia) and global components. */
const contexts = new WeakMap<object, AppContext>();
/** The app of the grid being created right now: createGrid renders its first rows before it returns. */
let creating: AppContext | null = null;

function mount(vnode: VNode, el: HTMLElement, api: unknown): void {
  const ctx = (api ? contexts.get(api as object) : undefined) ?? creating;
  if (ctx) vnode.appContext = ctx;
  render(vnode, el);
}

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
    const appContext = getCurrentInstance()?.appContext ?? null;
    onMounted(() => {
      creating = appContext;
      try {
        api.value = createGrid(host.value!, { ...props.options });
      } finally {
        creating = null;
      }
      if (appContext) contexts.set(api.value, appContext);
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
    mount(h(comp, { params }), el, params.api);
    return {
      element: el,
      update: (p) => mount(h(comp, { params: p }), el, params.api),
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
    const draw = () => mount(h(comp, {
      params, value,
      'onUpdate:value': (v: unknown) => { value = v; params.onValueChange(v); draw(); },
    }), el, params.api);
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

/**
 * Use a Vue component for any other grid component: headerComponent, floatingFilterComponent,
 * tooltipComponent, loading/noRows overlays, status panels, side-bar tool panels, fullWidthCellRenderer.
 * The component receives `params`.
 */
export function vueComponent(comp: Component) {
  return (params: { api?: unknown }): FrameworkRendererResult => {
    const el = document.createElement('div');
    el.className = 'agr-vue-component';
    mount(h(comp, { params }), el, params.api);
    return {
      element: el,
      update: (p) => mount(h(comp, { params: p }), el, params.api),
      destroy: () => render(null, el),
    };
  };
}

/**
 * Use a Vue component as a column filter. The component receives `params` and `model`, and emits
 * `update:model` (so `v-model:model` works); `doesFilterPass` decides which rows stay.
 */
export function vueFilter<T = any, M = any>(
  comp: Component,
  logic: { doesFilterPass: (p: { model: M; node: RowNode<T>; data: T | undefined; value: unknown }) => boolean; isModelActive?: (model: M) => boolean },
): new () => IFilter<T> {
  return class VueFilter implements IFilter<T> {
    private el = document.createElement('div');
    private params!: FilterComponentParams<T>;
    private model: M | null = null;
    init(params: FilterComponentParams<T>): void {
      this.params = params;
      this.el.className = 'agr-vue-filter';
      this.draw();
    }
    private draw(): void {
      mount(h(comp, {
        params: this.params, model: this.model,
        'onUpdate:model': (m: M | null) => {
          this.model = m ?? null;
          this.draw();
          this.params.filterChangedCallback();
        },
      }), this.el, this.params.api);
    }
    getGui(): HTMLElement {
      return this.el;
    }
    isFilterActive(): boolean {
      return this.model != null && (logic.isModelActive ? logic.isModelActive(this.model) : true);
    }
    doesFilterPass({ node, data }: { node: RowNode<T>; data: T | undefined }): boolean {
      if (this.model == null) return true;
      return logic.doesFilterPass({ model: this.model, node, data, value: this.params.getValue(node) });
    }
    getModel(): unknown {
      return this.isFilterActive() ? this.model : null;
    }
    setModel(model: unknown): void {
      this.model = (model ?? null) as M | null;
      this.draw();
    }
    destroy(): void {
      render(null, this.el);
    }
  };
}
