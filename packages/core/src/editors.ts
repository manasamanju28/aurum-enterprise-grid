/**
 * Custom cell editors — the AG Grid `ICellEditor` contract, so forms, pickers and
 * framework components can be used to edit a cell.
 *
 *   colDef.cellEditor = MyEditor            // class with getGui()/getValue()
 *   colDef.cellEditor = (params) => ({ ... }) // or a factory returning the same shape
 *   colDef.cellEditorPopup = true            // show it in a popup over the cell (forms)
 *   colDef.cellEditorSelector = (p) => ...   // choose an editor per row
 *
 * Built in: 'richSelect' (searchable list, keyboard + screen-reader friendly) and
 * 'multiSelect' (checkbox list, returns an array).
 */
import { h, formatDefault } from './utils.js';
import type { ICellEditor, ICellEditorParams, CellEditor, EditorOption } from './types.js';

/** Normalises `values` into { value, label } pairs (plain values, {value,label} objects or refData). */
export function editorOptions(params: { values?: unknown[]; formatValue?: (v: unknown) => string }, refData?: Record<string, string>): EditorOption[] {
  const list = params.values ?? (refData ? Object.keys(refData) : []);
  return list.map((v) => {
    if (v && typeof v === 'object' && 'value' in (v as object)) {
      const o = v as { value: unknown; label?: string };
      return { value: o.value, label: o.label ?? formatDefault(o.value) };
    }
    const label = params.formatValue ? params.formatValue(v) : refData && String(v) in refData ? refData[String(v)] : formatDefault(v);
    return { value: v, label };
  });
}

/** True when `c` is a class (has getGui on its prototype) rather than a factory function. */
function isEditorClass<T>(c: unknown): c is new () => ICellEditor<T> {
  return typeof c === 'function' && !!(c as { prototype?: { getGui?: unknown } }).prototype?.getGui;
}

/** Instantiates a custom editor (class or factory) and calls init(). Returns null for the built-in string kinds. */
export function instantiateEditor<T>(editor: CellEditor<T> | undefined, params: ICellEditorParams<T>): ICellEditor<T> | null {
  if (editor === 'richSelect') {
    const e = new RichSelectEditor<T>();
    e.init(params);
    return e;
  }
  if (editor === 'multiSelect') {
    const e = new RichSelectEditor<T>(true);
    e.init(params);
    return e;
  }
  if (editor == null || typeof editor === 'string') return null;
  let comp: ICellEditor<T>;
  if (isEditorClass<T>(editor)) {
    comp = new editor();
    comp.init?.(params);
  } else {
    comp = (editor as (p: ICellEditorParams<T>) => ICellEditor<T>)(params);
  }
  if (!comp || typeof comp.getGui !== 'function' || typeof comp.getValue !== 'function') {
    throw new Error('Aurum Grid: a custom cellEditor must provide getGui() and getValue().');
  }
  return comp;
}

let seq = 0;

/**
 * Searchable list editor (ARIA combobox + listbox). Single select returns the value;
 * multi select returns an array. Type to search, arrows to move, Enter/Space to choose.
 */
export class RichSelectEditor<T = any> implements ICellEditor<T> {
  private gui!: HTMLElement;
  private search!: HTMLInputElement;
  private list!: HTMLElement;
  private options: EditorOption[] = [];
  private shown: EditorOption[] = [];
  private active = 0;
  private selected = new Set<unknown>();
  private value: unknown;
  private params!: ICellEditorParams<T>;
  private tr: (k: string, d: string, v?: Array<string | number>) => string = (_k, d) => d;
  private readonly id = `agr-rs-${++seq}`;

  constructor(private readonly multi = false) {}

  init(params: ICellEditorParams<T>): void {
    this.params = params;
    const p = (params.cellEditorParams ?? {}) as { values?: unknown[]; formatValue?: (v: unknown) => string };
    const refData = (params.colDef as { refData?: Record<string, string> }).refData;
    const fallback = p.values ?? (refData ? undefined : (params.api as unknown as { getDistinctValues(c: unknown): Array<{ value: unknown }> }).getDistinctValues(params.column).map((v) => v.value));
    this.options = editorOptions({ ...p, values: fallback ?? p.values }, refData);
    this.value = params.value;
    if (this.multi) for (const v of Array.isArray(params.value) ? params.value : params.value == null || params.value === '' ? [] : [params.value]) this.selected.add(v);
    const tr = (k: string, d: string, v?: Array<string | number>) => (params.api as unknown as { t?: (k: string, d: string, v?: Array<string | number>) => string }).t?.(k, d, v) ?? d.replace(/\{(\d+)\}/g, (m, i) => String(v?.[Number(i)] ?? m));
    this.tr = tr;
    const label = tr('editColumn', 'Edit {0}', [params.column.headerName]);
    this.search = h('input', {
      class: 'agr-input agr-rs-search', type: 'text', role: 'combobox', autocomplete: 'off',
      'aria-label': tr('typeToSearch', '{0} — type to search', [label]), 'aria-expanded': 'true', 'aria-controls': `${this.id}-list`, 'aria-autocomplete': 'list',
    });
    if (params.eventKey && params.eventKey.length === 1) this.search.value = params.eventKey;
    this.list = h('div', { class: 'agr-rs-list', id: `${this.id}-list`, role: 'listbox', 'aria-label': label, 'aria-multiselectable': this.multi ? 'true' : undefined });
    const kids: Node[] = [this.search, this.list];
    if (this.multi) {
      const done = h('button', { type: 'button', class: 'agr-btn agr-btn-primary agr-rs-done', text: this.tr('done', 'Done') });
      done.addEventListener('click', () => params.stopEditing(false));
      kids.push(h('div', { class: 'agr-rs-foot' }, [h('span', { class: 'agr-muted agr-rs-count', 'aria-live': 'polite' }), done]));
    }
    this.gui = h('div', { class: `agr-rs ${this.multi ? 'agr-rs-multi' : ''}` }, kids);
    this.search.addEventListener('input', () => this.filter());
    this.search.addEventListener('keydown', (e) => this.onKey(e));
    this.list.addEventListener('mousedown', (e) => e.preventDefault());
    this.list.addEventListener('click', (e) => {
      const opt = (e.target as HTMLElement).closest<HTMLElement>('[role="option"]');
      if (!opt) return;
      this.active = Number(opt.dataset.i);
      this.choose();
    });
    this.filter();
    const start = this.shown.findIndex((o) => Object.is(o.value, this.value) || String(o.value) === String(this.value));
    if (start >= 0 && !this.multi) this.move(start);
  }

  getGui(): HTMLElement {
    return this.gui;
  }

  afterGuiAttached(): void {
    this.search.focus();
    const v = this.search.value;
    this.search.setSelectionRange(v.length, v.length);
  }

  isPopup(): boolean {
    return true;
  }

  getPopupPosition(): 'over' | 'under' {
    return 'under';
  }

  getValue(): unknown {
    if (this.multi) return this.options.filter((o) => this.selected.has(o.value)).map((o) => o.value);
    return this.value;
  }

  private filter(): void {
    const q = this.search.value.trim().toLowerCase();
    this.shown = q ? this.options.filter((o) => o.label.toLowerCase().includes(q)) : this.options.slice();
    this.active = Math.min(this.active, Math.max(0, this.shown.length - 1));
    this.render();
  }

  private render(): void {
    if (!this.shown.length) {
      this.list.replaceChildren(h('div', { class: 'agr-muted agr-rs-empty', role: 'presentation', text: this.tr('noMatches', 'No matches') }));
      this.search.removeAttribute('aria-activedescendant');
      return;
    }
    this.list.replaceChildren(...this.shown.map((o, i) => {
      const on = this.multi ? this.selected.has(o.value) : Object.is(o.value, this.value) || String(o.value) === String(this.value);
      const el = h('div', {
        class: `agr-rs-option ${i === this.active ? 'is-active' : ''} ${on ? 'is-selected' : ''}`,
        role: 'option', id: `${this.id}-o${i}`, 'data-i': String(i), 'aria-selected': on ? 'true' : 'false',
      }, [
        this.multi ? h('span', { class: `agr-rs-check ${on ? 'is-on' : ''}`, 'aria-hidden': 'true' }) : null,
        h('span', { text: o.label }),
      ].filter(Boolean) as Node[]);
      return el;
    }));
    this.search.setAttribute('aria-activedescendant', `${this.id}-o${this.active}`);
    if (this.multi) {
      const c = this.gui?.querySelector('.agr-rs-count');
      if (c) c.textContent = `${this.selected.size} selected`;
    }
    this.list.querySelector('.is-active')?.scrollIntoView?.({ block: 'nearest' });
  }

  private move(i: number): void {
    if (!this.shown.length) return;
    this.active = (i + this.shown.length) % this.shown.length;
    this.render();
  }

  private choose(): void {
    const o = this.shown[this.active];
    if (!o) return;
    if (this.multi) {
      if (this.selected.has(o.value)) this.selected.delete(o.value);
      else this.selected.add(o.value);
      this.render();
    } else {
      this.value = o.value;
      this.params.stopEditing(false);
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown') { e.preventDefault(); this.move(this.active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.move(this.active - 1); }
    else if (e.key === 'Home') { e.preventDefault(); this.move(0); }
    else if (e.key === 'End') { e.preventDefault(); this.move(this.shown.length - 1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.multi && !e.ctrlKey && !e.metaKey) this.choose();
      else if (this.multi) this.params.stopEditing(false);
      else this.choose();
    } else if (e.key === ' ' && this.multi) { e.preventDefault(); this.choose(); }
  }
}
