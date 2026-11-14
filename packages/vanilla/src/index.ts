import { createGrid, type Grid, type GridOptions } from '@aurum-grid/core';

export { createGrid } from '@aurum-grid/core';

/**
 * <aurum-grid> custom element. Works in plain HTML, Angular (CUSTOM_ELEMENTS_SCHEMA),
 * Svelte, Lit, etc.
 *
 *   const el = document.querySelector('aurum-grid');
 *   el.options = { columnDefs, rowData };
 *   el.api.setQuickFilter('emea');
 *
 * Attributes: theme, quick-filter, aria-label.
 * Events: every grid event is re-dispatched as a DOM CustomEvent named `agrid-<type>`.
 */
// Importing on the server (SSR, Node scripts) must not fail: there is no HTMLElement there.
const ElementBase = (typeof HTMLElement !== 'undefined' ? HTMLElement : class {}) as typeof HTMLElement;

export class AurumGridElement<T = any> extends ElementBase {
  static observedAttributes = ['theme', 'quick-filter', 'aria-label'];
  private grid: Grid<T> | null = null;
  private opts: GridOptions<T> = {};
  private offAll: (() => void) | null = null;

  get api(): Grid<T> | null {
    return this.grid;
  }

  get options(): GridOptions<T> {
    return this.opts;
  }

  set options(value: GridOptions<T>) {
    const prev = this.opts as Record<string, unknown>;
    this.opts = { ...value };
    if (this.grid) {
      // only send what changed, so replacing the options object doesn't reset rows or columns needlessly
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(this.opts)) if (prev[k] !== v) patch[k] = v;
      if (Object.keys(patch).length) this.grid.updateGridOptions(patch as Partial<GridOptions<T>>);
    } else if (this.isConnected) this.mount();
  }

  connectedCallback(): void {
    if (!this.style.display) this.style.display = 'block';
    if (!this.grid) this.mount();
  }

  disconnectedCallback(): void {
    // Defer so moving the element in the DOM doesn't destroy the grid.
    queueMicrotask(() => {
      if (!this.isConnected) this.unmount();
    });
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (name === 'theme' && value) {
      if (this.grid) this.grid.setTheme(value);
      else this.opts.theme = value;
    }
    if (name === 'quick-filter') {
      if (this.grid) this.grid.setQuickFilter(value ?? '');
      else this.opts.quickFilterText = value ?? '';
    }
    if (name === 'aria-label') {
      if (this.grid) this.grid.setGridOption('ariaLabel', value ?? undefined);
      else this.opts.ariaLabel = value ?? undefined;
    }
  }

  private mount(): void {
    const theme = this.getAttribute('theme');
    const quick = this.getAttribute('quick-filter');
    const options: GridOptions<T> = { ...this.opts };
    if (theme && !options.theme) options.theme = theme;
    if (quick && !options.quickFilterText) options.quickFilterText = quick;
    this.grid = createGrid<T>(this, options);
    this.offAll = this.grid.addEventListener('*', (e) => {
      const { api: _api, ...detail } = e;
      this.dispatchEvent(new CustomEvent(`agrid-${e.type}`, { detail: { ...detail, api: this.grid }, bubbles: false }));
    });
    this.dispatchEvent(new CustomEvent('agrid-ready', { detail: { api: this.grid } }));
  }

  private unmount(): void {
    this.offAll?.();
    this.offAll = null;
    this.grid?.destroy();
    this.grid = null;
  }
}

export function defineAurumGridElement(tag = 'aurum-grid'): void {
  if (typeof customElements === 'undefined') return;
  if (!customElements.get(tag)) customElements.define(tag, class extends AurumGridElement {});
}
