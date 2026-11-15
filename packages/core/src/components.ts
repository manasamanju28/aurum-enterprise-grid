import type { GridComponent, IComponent } from './types.js';

/** A created component: its element, and how to update or remove it. */
export interface ComponentHandle<P = any> {
  element: HTMLElement;
  /** The component instance, when it was a class or returned an object with getGui(). */
  instance: IComponent<P> | null;
  /** Ask the component to update itself; returns false if the caller should recreate it. */
  refresh(params: P): boolean;
  destroy(): void;
}

function isClass<P>(c: GridComponent<P>): c is new () => IComponent<P> {
  return typeof c === 'function' && !!c.prototype && typeof (c.prototype as { getGui?: unknown }).getGui === 'function';
}

/**
 * Create a component the AG Grid way: a class with init/getGui/refresh/destroy, or a function that returns an
 * element, an object with getGui(), or { element, destroy } (what the React and Vue adapters return).
 * Errors are caught so one broken component can't take the grid down.
 */
export function createComponent<P>(comp: GridComponent<P>, params: P, what = 'component'): ComponentHandle<P> {
  try {
    if (isClass(comp)) {
      const inst = new comp();
      inst.init?.(params);
      return wrap(inst.getGui(), inst, inst.destroy ? () => inst.destroy!() : undefined);
    }
    const out = (comp as (p: P) => unknown)(params);
    if (out instanceof HTMLElement) return wrap(out, null);
    if (out && typeof out === 'object') {
      const o = out as Partial<IComponent<P>> & { element?: HTMLElement; destroy?: () => void; update?: (p: P) => void };
      if (typeof o.getGui === 'function') {
        o.init?.(params);
        return wrap(o.getGui(), o as IComponent<P>, o.destroy ? () => o.destroy!() : undefined);
      }
      // framework wrappers (reactComponent, vueComponent, angularComponent) return { element, update, destroy }
      if (o.element instanceof HTMLElement) {
        const update = o.update;
        const inst = update ? ({ getGui: () => o.element!, refresh: (p: P) => { update(p); return true; } } as IComponent<P>) : null;
        return wrap(o.element, inst, o.destroy);
      }
    }
    const span = document.createElement('span');
    if (out != null) span.textContent = String(out);
    return wrap(span, null);
  } catch (err) {
    console.error(`Aurum Grid: ${what} threw`, err);
    const span = document.createElement('span');
    span.className = 'agr-cell-error-text';
    span.textContent = '#ERROR';
    return wrap(span, null);
  }
}

function wrap<P>(element: HTMLElement, instance: IComponent<P> | null, destroy?: () => void): ComponentHandle<P> {
  let done = false;
  return {
    element,
    instance,
    refresh(params: P): boolean {
      if (!instance?.refresh) return false;
      try {
        return instance.refresh(params) === true;
      } catch (err) {
        console.error('Aurum Grid: component refresh threw', err);
        return false;
      }
    },
    destroy(): void {
      if (done) return;
      done = true;
      try {
        destroy?.();
      } catch (err) {
        console.error('Aurum Grid: component destroy threw', err);
      }
    },
  };
}
