import { ApplicationRef, EnvironmentInjector, EventEmitter, NgZone, createComponent, type ComponentRef, type Type } from '@angular/core';
import type { CellRendererParams, FilterComponentParams, FrameworkRendererResult, ICellEditor, ICellEditorParams, IFilter, RowNode } from '@aurum-grid/core';

interface AngularHost {
  appRef: ApplicationRef;
  injector: EnvironmentInjector;
  zone: NgZone;
}

/** Each grid created by <aurum-grid-angular> knows the Angular app it lives in. */
const hosts = new WeakMap<object, AngularHost>();
/** The app of the grid being created right now: createGrid renders its first rows before it returns an API to register. */
let creating: AngularHost | null = null;
export function withAngularHost<R>(host: AngularHost, create: () => R): R {
  const prev = creating;
  creating = host;
  try {
    return create();
  } finally {
    creating = prev;
  }
}
export function registerAngularHost(api: object, host: AngularHost): void {
  hosts.set(api, host);
}
export function unregisterAngularHost(api: object): void {
  hosts.delete(api);
}
function hostFor(api: object, what: string): AngularHost {
  const h = hosts.get(api) ?? creating;
  if (!h) throw new Error(`Aurum Grid: ${what}() needs the grid to be created with <aurum-grid-angular>.`);
  return h;
}

/**
 * Mount an Angular component on `el` inside the grid's Angular app, with dependency injection working as usual.
 * Inputs are set and the view rendered BEFORE it joins the app's change detection: attaching first lets the
 * app refresh it while required inputs (such as `params`) are still undefined.
 */
function mount<C>(host: AngularHost, Comp: Type<C>, el: HTMLElement, setInputs: (ref: ComponentRef<C>) => void): ComponentRef<C> {
  return host.zone.run(() => {
    const ref = createComponent(Comp, { environmentInjector: host.injector, hostElement: el });
    setInputs(ref);
    ref.changeDetectorRef.detectChanges();
    host.appRef.attachView(ref.hostView);
    return ref;
  });
}
function unmount(host: AngularHost, ref: ComponentRef<unknown>): void {
  host.zone.run(() => {
    host.appRef.detachView(ref.hostView);
    ref.destroy();
  });
}

/**
 * Show an Angular component in each cell of a column:
 *
 *   @Component({ standalone: true, template: `<span class="badge">{{ params.value }}</span>` })
 *   class StatusBadge { @Input() params!: CellRendererParams; }
 *
 *   columnDefs = [{ field: 'status', cellRenderer: angularCellRenderer(StatusBadge) }];
 *
 * The component must declare an `params` input. It is updated in place when the cell refreshes.
 */
export function angularCellRenderer<C extends { params?: CellRendererParams }>(Comp: Type<C>) {
  return (params: CellRendererParams): FrameworkRendererResult => {
    const host = hostFor(params.api, 'angularCellRenderer');
    const el = document.createElement('span');
    el.className = 'agr-angular-cell';
    const ref = mount(host, Comp, el, (r) => r.setInput('params', params));
    const set = (p: CellRendererParams) => host.zone.run(() => {
      ref.setInput('params', p);
      ref.changeDetectorRef.detectChanges();
    });
    return { element: el, update: (p) => set(p), destroy: () => unmount(host, ref) };
  };
}

/**
 * Use an Angular component as a cell editor, including whole forms in a popup:
 *
 *   @Component({ standalone: true, imports: [FormsModule], template: `
 *     <input [ngModel]="value" (ngModelChange)="valueChange.emit($event)" autofocus>
 *     <button (click)="params.stopEditing()">Save</button>` })
 *   class NoteEditor {
 *     @Input() params!: ICellEditorParams;
 *     @Input() value: unknown;
 *     @Output() valueChange = new EventEmitter<unknown>();
 *   }
 *
 *   columnDefs = [{ field: 'note', editable: true, cellEditor: angularCellEditor(NoteEditor, { popup: true }) }];
 *
 * Inputs: `params` (with stopEditing(), formatValue(), …) and `value`. Report changes by emitting
 * `valueChange` or calling `params.onValueChange(v)`. Tab, Enter and Escape work as for built-in editors,
 * and the column's validation still runs before the value is saved.
 */
export function angularCellEditor<T = any, C extends { params?: ICellEditorParams<T>; value?: unknown } = any>(Comp: Type<C>, opts: { popup?: boolean; popupPosition?: 'over' | 'under' } = {}) {
  return (params: ICellEditorParams<T>): ICellEditor<T> => {
    const host = hostFor(params.api, 'angularCellEditor');
    const el = document.createElement('div');
    el.className = 'agr-angular-editor';
    let value = params.value;
    const inputs = (r: ComponentRef<C>) => {
      r.setInput('params', { ...params, onValueChange: report });
      r.setInput('value', value);
    };
    const ref = mount(host, Comp, el, inputs);
    const render = () => host.zone.run(() => {
      inputs(ref);
      ref.changeDetectorRef.detectChanges();
    });
    function report(v: unknown) {
      value = v;
      params.onValueChange(v);
      render();
    }
    const out = (ref.instance as { valueChange?: unknown }).valueChange;
    const sub = out instanceof EventEmitter ? out.subscribe((v: unknown) => report(v)) : null;
    return {
      getGui: () => el,
      getValue: () => value,
      isPopup: () => !!opts.popup,
      getPopupPosition: () => opts.popupPosition ?? 'under',
      afterGuiAttached: () => el.querySelector<HTMLElement>('[autofocus], input, select, textarea, button')?.focus(),
      destroy: () => {
        sub?.unsubscribe();
        unmount(host, ref);
      },
    };
  };
}

/**
 * Use an Angular component for any other grid component: headerComponent, floatingFilterComponent,
 * tooltipComponent, loading/noRows overlays, status panels, side-bar tool panels, fullWidthCellRenderer.
 * The component must declare a `params` input.
 */
export function angularComponent<C extends { params?: any }>(Comp: Type<C>) {
  return (params: { api?: unknown }): FrameworkRendererResult => {
    const host = hostFor(params.api as object, 'angularComponent');
    const el = document.createElement('div');
    el.className = 'agr-angular-component';
    const ref = mount(host, Comp, el, (r) => r.setInput('params', params));
    return {
      element: el,
      update: (p) => host.zone.run(() => {
        ref.setInput('params', p);
        ref.changeDetectorRef.detectChanges();
      }),
      destroy: () => unmount(host, ref),
    };
  };
}

/**
 * Use an Angular component as a column filter. Inputs: `params` and `model`; emit `modelChange` (an
 * EventEmitter output) with the new model, or null to turn the filter off. `doesFilterPass` decides
 * which rows stay.
 */
export function angularFilter<T = any, M = any, C extends { params?: FilterComponentParams<T>; model?: M | null; modelChange?: EventEmitter<M | null> } = any>(
  Comp: Type<C>,
  logic: { doesFilterPass: (p: { model: M; node: RowNode<T>; data: T | undefined; value: unknown }) => boolean; isModelActive?: (model: M) => boolean },
): new () => IFilter<T> {
  return class AngularFilter implements IFilter<T> {
    el = document.createElement('div');
    params!: FilterComponentParams<T>;
    model: M | null = null;
    ref: ComponentRef<C> | null = null;
    host: AngularHost | null = null;
    sub: { unsubscribe(): void } | null = null;
    init(params: FilterComponentParams<T>): void {
      this.params = params;
      this.el.className = 'agr-angular-filter';
      const host = hostFor(params.api as object, 'angularFilter');
      this.host = host;
      this.ref = mount(host, Comp, this.el, (r) => {
        r.setInput('params', params);
        r.setInput('model', null);
      });
      const out = this.ref.instance.modelChange;
      if (out) this.sub = out.subscribe((m: M | null) => {
        this.model = m ?? null;
        this.push();
        this.params.filterChangedCallback();
      });
    }
    push(): void {
      const ref = this.ref;
      if (!ref || !this.host) return;
      this.host.zone.run(() => {
        ref.setInput('model', this.model);
        ref.changeDetectorRef.detectChanges();
      });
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
      this.push();
    }
    destroy(): void {
      this.sub?.unsubscribe();
      if (this.ref && this.host) unmount(this.host, this.ref);
    }
  };
}
