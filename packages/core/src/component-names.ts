import type { ColDef, ColumnFilterModel, FloatingFilterComponentParams } from './types.js';
import { describeFilter } from './filters.js';
import { h } from './utils.js';

/** AG Grid's provided filter names → the built-in filter kinds. */
export const AG_FILTER_NAMES: Record<string, string> = {
  agTextColumnFilter: 'text',
  agNumberColumnFilter: 'number',
  agBigIntColumnFilter: 'number',
  agDateColumnFilter: 'date',
  agSetColumnFilter: 'set',
  agMultiColumnFilter: 'multi',
  agGroupColumnFilter: 'text',
  agSelectableColumnFilter: 'text',
};

/** AG Grid's filter handler names → the built-in filter kinds. */
export const AG_FILTER_HANDLER_NAMES: Record<string, string> = Object.fromEntries(
  Object.entries(AG_FILTER_NAMES).map(([k, v]) => [`${k}Handler`, v]),
);

/** AG Grid's provided editor names → the built-in editor kinds. */
export const AG_EDITOR_NAMES: Record<string, string> = {
  agCellEditor: 'text',
  agTextCellEditor: 'text',
  agNumberCellEditor: 'number',
  agDateCellEditor: 'date',
  agDateStringCellEditor: 'date',
  agCheckboxCellEditor: 'checkbox',
  agSelectCellEditor: 'select',
  agLargeTextCellEditor: 'largeText',
  agRichSelectCellEditor: 'richSelect',
  agFormulaCellEditor: 'text',
};

const BUILT_IN_EDITORS = new Set(['text', 'number', 'date', 'select', 'checkbox', 'largeText', 'richSelect', 'multiSelect']);
const BUILT_IN_FILTERS = new Set(['text', 'number', 'date', 'set', 'boolean', 'multi']);

/** agReadOnlyFloatingFilter: shows the column filter as text, without an input. */
export function readOnlyFloatingFilter(p: FloatingFilterComponentParams): HTMLElement {
  const input = h('input', { class: 'agr-input agr-floating-input agr-floating-readonly', type: 'text', readonly: 'true', tabindex: '-1' }) as HTMLInputElement;
  const show = (m: unknown) => {
    input.value = m ? describeFilter('', m as ColumnFilterModel).trim() : '';
  };
  show(p.currentModel);
  input.setAttribute('aria-label', String(p.column.headerName ?? p.column.colId));
  (input as unknown as { onParentModelChanged: (m: unknown) => void }).onParentModelChanged = show;
  return input;
}

/**
 * Resolve component names in a merged column definition: AG Grid's provided names ('agNumberColumnFilter',
 * 'agSelectCellEditor', 'agTextColumnFloatingFilter'…) and names registered in gridOptions.components.
 * Returns the same object when nothing needed resolving.
 */
export function resolveComponentNames<T>(def: ColDef<T>, components: Record<string, unknown> | undefined): ColDef<T> {
  const reg = components ?? {};
  let out: ColDef<T> | null = null;
  const set = <K extends keyof ColDef<T>>(k: K, v: ColDef<T>[K] | undefined) => {
    out ??= { ...def };
    if (v === undefined) delete out[k];
    else out[k] = v;
  };
  const f = def.filter as unknown;
  if (typeof f === 'string' && !BUILT_IN_FILTERS.has(f)) {
    if (AG_FILTER_NAMES[f]) set('filter', AG_FILTER_NAMES[f] as never);
    else if (reg[f]) set('filter', reg[f] as never);
  } else if (f && typeof f === 'object' && !Array.isArray(f)) {
    // { component, handler, doesFilterPass } (AG Grid filter handlers): a built-in component name with no
    // custom logic is just the built-in filter
    const o = f as { component?: unknown; handler?: unknown; doesFilterPass?: unknown };
    if (typeof o.component === 'string' && !o.doesFilterPass && (o.handler == null || typeof o.handler === 'string' && AG_FILTER_HANDLER_NAMES[o.handler])) {
      const kind = AG_FILTER_NAMES[o.component] ?? (BUILT_IN_FILTERS.has(o.component) ? o.component : undefined);
      if (kind) set('filter', kind as never);
      else if (reg[o.component]) set('filter', { ...o, component: reg[o.component] } as never);
    } else if (typeof o.component === 'string' && reg[o.component]) set('filter', { ...o, component: reg[o.component] } as never);
  }
  const e = def.cellEditor as unknown;
  if (typeof e === 'string' && !BUILT_IN_EDITORS.has(e)) {
    if (AG_EDITOR_NAMES[e]) set('cellEditor', AG_EDITOR_NAMES[e] as never);
    else if (reg[e]) set('cellEditor', reg[e] as never);
  }
  const ff = def.floatingFilterComponent as unknown;
  if (typeof ff === 'string') {
    if (ff === 'agReadOnlyFloatingFilter') set('floatingFilterComponent', readOnlyFloatingFilter as never);
    else if (/^ag[A-Za-z]*ColumnFloatingFilter$/.test(ff)) set('floatingFilterComponent', undefined);
    else if (reg[ff]) set('floatingFilterComponent', reg[ff] as never);
  }
  for (const k of ['headerComponent', 'tooltipComponent', 'loadingCellRenderer', 'dateComponent'] as const) {
    const v = (def as Record<string, unknown>)[k];
    if (typeof v === 'string' && reg[v]) set(k as keyof ColDef<T>, reg[v] as never);
  }
  if ((def.cellRenderer as unknown) === 'agCheckboxCellRenderer' && !reg.agCheckboxCellRenderer) {
    set('cellRenderer', undefined);
    set('cellDataType', 'boolean' as never);
  }
  return out ?? def;
}
