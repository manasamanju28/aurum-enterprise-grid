import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentType, type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import {
  createGrid, type CellRendererParams, type FilterComponentParams, type FrameworkRendererResult, type Grid, type GridOptions, type ICellEditor,
  type ICellEditorParams, type IFilter, type RowNode,
} from '@aurum-grid/core';

/* ------------------------------------------------------------------ *
 * React cell renderers rendered through portals (keeps React context).
 * ------------------------------------------------------------------ */

interface PortalEntry {
  id: number;
  el: HTMLElement;
  Comp: ComponentType<any>;
  props: Record<string, unknown>;
}

class PortalRegistry {
  entries = new Map<number, PortalEntry>();
  private seq = 0;
  private scheduled = false;
  constructor(private notify: () => void) {}
  add(el: HTMLElement, Comp: ComponentType<any>, props: Record<string, unknown>): number {
    const id = ++this.seq;
    this.entries.set(id, { id, el, Comp, props });
    this.schedule();
    return id;
  }
  update(id: number, props: Record<string, unknown>): void {
    const e = this.entries.get(id);
    if (e) {
      e.props = props;
      this.schedule();
    }
  }
  remove(id: number): void {
    if (this.entries.delete(id)) this.schedule();
  }
  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.notify();
    });
  }
}

const registries = new WeakMap<object, PortalRegistry>();
/** The registry of the <AurumGrid> being created right now (its header renders before createGrid returns). */
let creatingRegistry: PortalRegistry | null = null;
const registryFor = (api: unknown): PortalRegistry | null => (api ? registries.get(api as object) : undefined) ?? creatingRegistry;

/**
 * Wrap a React component for any other grid component: headerComponent, floatingFilterComponent,
 * tooltipComponent, loading/noRows overlays, status panels, side-bar tool panels, fullWidthCellRenderer.
 * The component receives the grid's params as props (including `api`).
 *   headerComponent: reactComponent(MyHeader)
 */
export function reactComponent<P extends { api?: unknown } = any>(Comp: ComponentType<P>) {
  return (params: P): FrameworkRendererResult | HTMLElement => {
    const reg = registryFor(params.api);
    const el = document.createElement('div');
    el.className = 'agr-react-component';
    if (!reg) return el; // not inside <AurumGrid>: nothing to render into
    const id = reg.add(el, Comp as ComponentType<any>, params as unknown as Record<string, unknown>);
    return { element: el, destroy: () => reg.remove(id), update: (p) => reg.update(id, p as unknown as Record<string, unknown>) };
  };
}

/** Props a React filter receives (the same model as AG Grid's React filters with hooks). */
export interface CustomFilterProps<T = any, M = any> extends FilterComponentParams<T> {
  /** The current filter model, or null when the filter is off. */
  model: M | null;
  /** Set a new model (null turns the filter off); the grid filters again. */
  onModelChange: (model: M | null) => void;
}

/**
 * Wrap a React component as a column filter. You describe the filter with `doesFilterPass`; the component
 * only edits the model:
 *   filter: reactFilter(YearFilter, { doesFilterPass: ({ model, value }) => value >= model.from })
 */
export function reactFilter<T = any, M = any>(
  Comp: ComponentType<CustomFilterProps<T, M>>,
  logic: { doesFilterPass: (p: { model: M; node: RowNode<T>; data: T | undefined; value: unknown }) => boolean; isModelActive?: (model: M) => boolean },
): new () => IFilter<T> {
  return class ReactFilter implements IFilter<T> {
    private el = document.createElement('div');
    private params!: FilterComponentParams<T>;
    private model: M | null = null;
    private id = 0;
    private reg: PortalRegistry | null = null;
    init(params: FilterComponentParams<T>): void {
      this.params = params;
      this.el.className = 'agr-react-filter';
      this.reg = registryFor(params.api);
      if (this.reg) this.id = this.reg.add(this.el, Comp as ComponentType<any>, this.props());
    }
    private props(): Record<string, unknown> {
      return { ...this.params, model: this.model, onModelChange: (m: M | null) => this.change(m) };
    }
    private change(m: M | null): void {
      this.model = m;
      if (this.reg) this.reg.update(this.id, this.props());
      this.params.filterChangedCallback();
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
      if (this.reg) this.reg.update(this.id, this.props());
    }
    destroy(): void {
      if (this.reg) this.reg.remove(this.id);
    }
  };
}

/**
 * Wrap a React component for use as `colDef.cellRenderer`:
 *   cellRenderer: reactCellRenderer(StatusBadge)
 */
export function reactCellRenderer<P extends CellRendererParams = CellRendererParams>(Comp: ComponentType<P>) {
  return (params: CellRendererParams): FrameworkRendererResult | string => {
    const reg = registryFor(params.api);
    if (!reg) return params.valueFormatted;
    const el = document.createElement('span');
    el.className = 'agr-react-cell';
    const id = reg.add(el, Comp as ComponentType<any>, params as unknown as Record<string, unknown>);
    return { element: el, destroy: () => reg.remove(id), update: (p) => reg.update(id, p as unknown as Record<string, unknown>) };
  };
}

/** Props a React cell editor receives. */
export interface CustomCellEditorProps<T = any> extends ICellEditorParams<T> {
  /** The current (possibly edited) value — render your controls from this. */
  value: unknown;
  /** Report a new value; the grid saves it when editing stops. */
  onValueChange: (value: unknown) => void;
}

/**
 * Wrap a React component for use as `colDef.cellEditor` (same model as AG Grid's React editors):
 *   cellEditor: reactCellEditor(AddressForm, { popup: true })
 * The component is controlled: read `props.value`, call `props.onValueChange(next)`,
 * and `props.stopEditing()` / `props.stopEditing(true)` to save or cancel.
 */
export function reactCellEditor<T = any>(Comp: ComponentType<CustomCellEditorProps<T>>, opts: { popup?: boolean; popupPosition?: 'over' | 'under' } = {}) {
  return (params: ICellEditorParams<T>): ICellEditor<T> => {
    const reg = registries.get(params.api);
    if (!reg) throw new Error('Aurum Grid: reactCellEditor() needs the grid to be rendered with <AurumGrid>.');
    const el = document.createElement('div');
    el.className = 'agr-react-editor';
    let value = params.value;
    let id = 0;
    const props = (): Record<string, unknown> => ({ ...params, value, onValueChange });
    const onValueChange = (v: unknown) => {
      value = v;
      params.onValueChange(v);
      reg.update(id, props());
    };
    id = reg.add(el, Comp as ComponentType<any>, props());
    return {
      getGui: () => el,
      getValue: () => value,
      isPopup: () => !!opts.popup,
      getPopupPosition: () => opts.popupPosition ?? 'under',
      // React renders on the next microtask; focus once the component is in the DOM.
      afterGuiAttached: () => {
        const focus = (n = 0) => {
          const f = el.querySelector<HTMLElement>('[autofocus], input, select, textarea, button');
          if (f) f.focus();
          else if (n < 5) requestAnimationFrame(() => focus(n + 1));
        };
        queueMicrotask(() => focus());
      },
      destroy: () => reg.remove(id),
    };
  };
}

/* ------------------------------------------------------------------ *
 * <AurumGrid />
 * ------------------------------------------------------------------ */

export interface AurumGridProps<T> extends GridOptions<T> {
  className?: string;
  style?: CSSProperties;
  /** Height when not provided by style/className. */
  height?: number | string;
  /** Options that should NOT trigger updates when their identity changes. */
  'data-testid'?: string;
}

export type AurumGridRef<T = any> = { api: Grid<T> | null };

const NON_OPTION_PROPS = new Set(['className', 'style', 'height', 'data-testid']);

function AurumGridInner<T>(props: AurumGridProps<T>, ref: React.ForwardedRef<AurumGridRef<T>>) {
  const host = useRef<HTMLDivElement>(null);
  const gridRef = useRef<Grid<T> | null>(null);
  const prev = useRef<Partial<GridOptions<T>>>({});
  const [, force] = useState(0);
  const registry = useRef<PortalRegistry | null>(null);
  if (!registry.current) registry.current = new PortalRegistry(() => force((n) => n + 1));

  useImperativeHandle(ref, () => ({
    get api() {
      return gridRef.current;
    },
  }), []);

  useLayoutEffect(() => {
    if (!host.current) return;
    const options: GridOptions<T> = {};
    for (const [k, v] of Object.entries(props)) if (!NON_OPTION_PROPS.has(k)) (options as Record<string, unknown>)[k] = v;
    // Register before cells render so React renderers can find their portal registry.
    // Fire onGridReady only once the initial rows are loaded (AG Grid semantics).
    const userReady = options.onGridReady;
    options.onGridReady = undefined;
    creatingRegistry = registry.current;
    let g: Grid<T>;
    try {
      g = createGridDeferred(host.current, options, (api) => {
        registries.set(api, registry.current!);
      });
    } finally {
      creatingRegistry = null;
    }
    g.options.onGridReady = userReady;
    userReady?.({ type: 'gridReady', api: g });
    gridRef.current = g;
    prev.current = options;
    return () => {
      g.destroy();
      registries.delete(g);
      gridRef.current = null;
      registry.current!.entries.clear();
    };
    // mount once; updates handled below
  }, []);

  useEffect(() => {
    const g = gridRef.current;
    if (!g) return;
    const patch: Partial<GridOptions<T>> = {};
    let changed = false;
    for (const [k, v] of Object.entries(props)) {
      if (NON_OPTION_PROPS.has(k)) continue;
      if ((prev.current as Record<string, unknown>)[k] !== v) {
        (patch as Record<string, unknown>)[k] = v;
        changed = true;
      }
    }
    if (changed) {
      prev.current = { ...prev.current, ...patch };
      g.updateGridOptions(patch);
    }
  });

  const style: CSSProperties = { height: props.height ?? '100%', width: '100%', ...props.style };
  return (
    <div ref={host} className={props.className} style={style} data-testid={props['data-testid']}>
      {[...registry.current.entries.values()].map((e) => createPortal(<e.Comp {...e.props} />, e.el, String(e.id)))}
    </div>
  );
}

/** createGrid, but lets us register the API before the first cell render. */
function createGridDeferred<T>(el: HTMLElement, options: GridOptions<T>, beforeRender: (api: Grid<T>) => void): Grid<T> {
  const rowData = options.rowData;
  const datasource = options.datasource;
  const lazy = options.rowModelType === 'infinite' || options.rowModelType === 'serverSide' || options.rowModelType === 'viewport';
  const g = createGrid<T>(el, {
    ...options, rowData: [], datasource: undefined, serverSideDatasource: undefined, viewportDatasource: undefined,
    rowModelType: lazy ? undefined : options.rowModelType,
  });
  beforeRender(g);
  if (options.rowModelType === 'infinite') g.setDatasource(datasource);
  else if (options.rowModelType === 'serverSide') g.setServerSideDatasource(options.serverSideDatasource);
  else if (options.rowModelType === 'viewport') g.updateGridOptions({ rowModelType: 'viewport', viewportDatasource: options.viewportDatasource });
  else g.setRowData(rowData ?? []);
  return g;
}

export const AurumGrid = forwardRef(AurumGridInner) as <T>(
  props: AurumGridProps<T> & { ref?: React.Ref<AurumGridRef<T>> },
) => ReturnType<typeof AurumGridInner>;

/** Hook form: returns a ref callback and the grid API once mounted. Changed options are applied on each render, as with <AurumGrid>. */
export function useAurumGrid<T>(options: GridOptions<T>): { ref: (el: HTMLDivElement | null) => void; api: Grid<T> | null } {
  const [api, setApi] = useState<Grid<T> | null>(null);
  const optsRef = useRef(options);
  optsRef.current = options;
  const gridRef = useRef<Grid<T> | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (el && !gridRef.current) {
      gridRef.current = createGrid<T>(el, optsRef.current);
      setApi(gridRef.current);
    } else if (!el && gridRef.current) {
      gridRef.current.destroy();
      gridRef.current = null;
      setApi(null);
    }
  }, []);
  // apply changed options after mount, like <AurumGrid> does
  const applied = useRef<GridOptions<T>>(options);
  useEffect(() => {
    const g = gridRef.current;
    if (!g) {
      applied.current = options;
      return;
    }
    const patch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(options)) if ((applied.current as Record<string, unknown>)[k] !== v) patch[k] = v;
    applied.current = options;
    if (Object.keys(patch).length) g.updateGridOptions(patch as Partial<GridOptions<T>>);
  });
  return { ref, api };
}

export type { Grid, GridOptions } from '@aurum-grid/core';
