import { h, icon, localIsoDate } from './utils.js';
import { createComponent } from './components.js';
import { filterKindFor, dateRangesFor } from './filters.js';
import { translate } from './locale.js';
import type { Column } from './column.js';
import type { ColumnFilterModel, CombinedFilterModel, FilterKind, MultiFilterModel, NumberFilterType, SimpleFilterModel, TextFilterType } from './types.js';

export interface FilterHost {
  getColumnFilterModel(colId: string): ColumnFilterModel | undefined;
  setColumnFilterModel(colId: string, model: ColumnFilterModel | null): void;
  getDistinctValues(col: Column): Array<{ value: unknown; label: string }>;
  /** Translate a built-in string (the grid's t()). */
  t?(key: string, defaultValue: string, vars?: Array<string | number>): string;
  /** The element of a custom filter component (colDef.filter is a component). */
  customFilterGui?(col: Column): HTMLElement | null;
}

/** A date entry box: colDef.dateComponent (AG Grid IDate: getDate / setDate, onDateChanged) or a native date input. Reads and writes 'YYYY-MM-DD'. */
export function dateEntry(col: Column, label: string, placeholder: string, location: 'filter' | 'floatingFilter', className = 'agr-input'): HTMLElement & { value: string } {
  const comp = col.colDef.dateComponent;
  if (!comp) return h('input', { class: className, type: 'date', 'aria-label': label, placeholder }) as HTMLInputElement;
  const wrap = h('span', { class: 'agr-date-component', role: 'group', 'aria-label': label }) as HTMLElement & { value: string };
  const handle = createComponent(comp, { ...col.colDef.dateComponentParams, onDateChanged: () => wrap.dispatchEvent(new Event('input', { bubbles: true })), filterParams: col.colDef.filterParams, location }, 'dateComponent');
  const inst = handle.instance as { getDate?(): Date | null; setDate?(d: Date | null): void; setInputPlaceholder?(p: string): void; setInputAriaLabel?(l: string): void } | null;
  inst?.setInputPlaceholder?.(placeholder);
  inst?.setInputAriaLabel?.(label);
  wrap.append(handle.element);
  Object.defineProperty(wrap, 'value', {
    get: () => {
      const d = inst?.getDate?.();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? localIsoDate(d) : '';
    },
    set: (v: string) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
      inst?.setDate?.(m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null);
    },
  });
  // destroyed with its popup / header row
  const obs = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    if (!wrap.isConnected) {
      obs?.disconnect();
      handle.destroy();
    }
  }) : null;
  queueMicrotask(() => wrap.isConnected && obs?.observe(document.body, { childList: true, subtree: true }));
  return wrap;
}

const TEXT_OPS: Array<[TextFilterType, string, string]> = [
  ['contains', 'contains', 'Contains'], ['notContains', 'notContains', 'Does not contain'], ['equals', 'equals', 'Equals'], ['notEqual', 'notEqual', 'Does not equal'],
  ['startsWith', 'startsWith', 'Starts with'], ['endsWith', 'endsWith', 'Ends with'], ['blank', 'blank', 'Blank'], ['notBlank', 'notBlank', 'Not blank'],
];
const NUM_OPS: Array<[NumberFilterType, string, string]> = [
  ['equals', 'equals', 'Equals'], ['notEqual', 'notEqual', 'Does not equal'], ['greaterThan', 'greaterThan', 'Greater than'], ['greaterThanOrEqual', 'greaterThanOrEqual', 'Greater than or equal'],
  ['lessThan', 'lessThan', 'Less than'], ['lessThanOrEqual', 'lessThanOrEqual', 'Less than or equal'], ['inRange', 'inRange', 'Between'], ['blank', 'blank', 'Blank'], ['notBlank', 'notBlank', 'Not blank'],
];

function select(options: Array<[string, string]>, value: string, label: string): HTMLSelectElement {
  const s = h('select', { class: 'agr-input', 'aria-label': label });
  for (const [v, l] of options) s.append(h('option', { value: v, text: l, selected: v === value }));
  return s;
}

function debounce(fn: () => void, ms: number): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  return () => {
    clearTimeout(t);
    t = setTimeout(fn, ms);
  };
}

/** Most values rendered in the checkbox list at once; search narrows the rest. */
const MAX_LIST = 400;

export interface FilterPanelOptions {
  /** Called by the "Done" button (popups close; side bar panels omit it). */
  onDone?: () => void;
  /** Use this filter kind instead of the column's (multi filter parts). */
  kind?: FilterKind;
  /** Show only the value list or only the rules (multi filter parts). */
  only?: 'list' | 'rules';
  /** Leave out the Clear / Done buttons (multi filter parts). */
  noActions?: boolean;
}

/**
 * Excel-style filter for one column: search box, "(Select all)", a checkbox list of the
 * column's values and — for text, number and date columns — optional condition rules.
 * Changes apply live; "Clear" removes the column's filter.
 */
export function buildFilterPanel(host: FilterHost, col: Column, opts: FilterPanelOptions = {}): HTMLElement {
  const t = (key: string, def: string, vars?: Array<string | number>) => (host.t ? host.t(key, def, vars) : translate({}, key, def, vars));
  const kind = opts.kind ?? filterKindFor(col);
  const wrap = h('div', { class: 'agr-filter-panel', role: 'group', 'aria-label': t('filterColumn', 'Filter {0}', [col.headerName]) });
  if (!kind) {
    wrap.append(h('p', { class: 'agr-muted', text: t('notFilterable', 'This column is not filterable.') }));
    return wrap;
  }
  if (kind === 'custom') {
    const gui = host.customFilterGui?.(col);
    if (gui) wrap.append(gui);
    else wrap.append(h('p', { class: 'agr-muted', text: t('notFilterable', 'This column is not filterable.') }));
    wrap.classList.add('agr-filter-custom');
    if (opts.onDone) {
      const done = h('button', { type: 'button', class: 'agr-btn', text: t('done', 'Done') });
      done.addEventListener('click', () => opts.onDone?.());
      wrap.append(h('div', { class: 'agr-filter-actions' }, [done]));
    }
    return wrap;
  }
  if (kind === 'multi') return buildMultiFilterPanel(host, col, opts, wrap, t);
  const existing = host.getColumnFilterModel(col.colId);
  const values = host.getDistinctValues(col);
  const keyOf = (v: unknown) => String(v ?? '');
  const isSet = existing?.filterType === 'set';
  const selected = new Set<string>(isSet ? existing.values.map(keyOf) : values.map((v) => keyOf(v.value)));

  /* ---- value list ---- */
  const searchWrap = h('div', { class: 'agr-filter-search' }, [icon('search', 14)]);
  const search = h('input', { class: 'agr-input', type: 'search', placeholder: t('searchValues', 'Search values'), 'aria-label': t('searchColumnValues', 'Search {0} values', [col.headerName]), autocomplete: 'off' });
  searchWrap.append(search);
  const all = h('input', { type: 'checkbox', 'aria-label': t('selectAll', 'Select all') });
  const allLabel = h('span', { text: t('selectAllParen', '(Select all)') });
  const count = h('span', { class: 'agr-filter-count' });
  const list = h('div', { class: 'agr-set-list', role: 'group', 'aria-label': t('columnValues', '{0} values', [col.headerName]) });
  const more = h('p', { class: 'agr-muted agr-filter-more-note' });
  const condRows: Array<() => SimpleFilterModel | null> = [];
  const blanks = t('blanks', '(Blanks)');
  let clearConditions = () => {};

  const visible = () => {
    const q = search.value.trim().toLowerCase();
    return q ? values.filter((v) => (v.label || blanks).toLowerCase().includes(q)) : values;
  };
  const syncAll = () => {
    const vis = visible();
    const on = vis.filter((v) => selected.has(keyOf(v.value))).length;
    all.checked = vis.length > 0 && on === vis.length;
    all.indeterminate = on > 0 && on < vis.length;
    count.textContent = t('countOf', '{0} of {1}', [selected.size, values.length]);
  };
  const applySet = () => {
    clearConditions();
    if (selected.size === values.length) host.setColumnFilterModel(col.colId, null);
    else host.setColumnFilterModel(col.colId, { filterType: 'set', values: values.filter((v) => selected.has(keyOf(v.value))).map((v) => v.value) });
    syncAll();
  };
  const renderList = () => {
    const vis = visible();
    list.replaceChildren();
    for (const v of vis.slice(0, MAX_LIST)) {
      const key = keyOf(v.value);
      const cb = h('input', { type: 'checkbox', checked: selected.has(key) });
      cb.addEventListener('change', () => {
        if (cb.checked) selected.add(key);
        else selected.delete(key);
        applySet();
      });
      list.append(h('label', { class: 'agr-set-item' }, [cb, h('span', { text: v.label || blanks })]));
    }
    if (!vis.length) list.append(h('p', { class: 'agr-muted', text: t('noMatchingValues', 'No matching values') }));
    more.textContent = vis.length > MAX_LIST ? t('showingSomeValues', 'Showing {0} of {1} values — type to narrow the list.', [MAX_LIST, vis.length]) : '';
    more.hidden = vis.length <= MAX_LIST;
    syncAll();
  };
  all.addEventListener('change', () => {
    // (Select all) acts on the values matching the search, like Excel.
    for (const v of visible()) {
      if (all.checked) selected.add(keyOf(v.value));
      else selected.delete(keyOf(v.value));
    }
    renderList();
    applySet();
  });
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      // Enter keeps only the values matching the search (Excel behaviour).
      e.preventDefault();
      const vis = visible();
      if (!search.value.trim() || !vis.length) return;
      selected.clear();
      vis.forEach((v) => selected.add(keyOf(v.value)));
      renderList();
      applySet();
    }
  });
  if (opts.only !== 'rules') wrap.append(searchWrap, h('label', { class: 'agr-set-item agr-set-all' }, [all, allLabel, count]), list, more);

  /* ---- condition rules (text / number / date) ---- */
  if ((kind === 'text' || kind === 'number' || kind === 'date') && opts.only !== 'list') {
    const conds: SimpleFilterModel[] = existing?.filterType === 'combined' ? existing.conditions : existing && !isSet && existing.filterType !== 'multi' ? [existing as SimpleFilterModel] : [];
    const operator = existing?.filterType === 'combined' ? existing.operator : 'AND';
    const det = h('details', { class: 'agr-filter-rules' }) as HTMLDetailsElement;
    det.open = conds.length > 0 || opts.only === 'rules';
    det.append(h('summary', { text: kind === 'text' ? t('textRules', 'Text rules') : kind === 'number' ? t('numberRules', 'Number rules') : t('dateRules', 'Date rules') }));
    const inputs: Array<{ value: string }> = [];
    // date columns: named ranges ("Last 7 days", "This month"…) worked out from today each time the filter runs
    const ranges = kind === 'date' ? dateRangesFor(col.colDef.filterParams) : [];
    const named = (existing?.filterType === 'date' && existing.namedRange) || '';
    let rangeSel: HTMLSelectElement | null = null;
    if (ranges.length) {
      rangeSel = select([['', t('customRange', 'Custom…')], ...ranges.map((r) => [r.key, t(`range_${r.key}`, r.label)] as [string, string])], named, t('dateRange', 'Date range'));
      rangeSel.classList.add('agr-filter-named-range');
      rangeSel.addEventListener('change', () => {
        const key = rangeSel!.value;
        clearConditions();
        rangeSel!.value = key;
        values.forEach((v) => selected.add(keyOf(v.value)));
        renderList();
        if (key) host.setColumnFilterModel(col.colId, { filterType: 'date', type: 'inRange', namedRange: key });
        else host.setColumnFilterModel(col.colId, null);
        condBox.hidden = !!key;
      });
      det.append(h('label', { class: 'agr-filter-range-row' }, [h('span', { text: t('dateRange', 'Date range') }), rangeSel]));
    }
    const condBox = h('div', { class: 'agr-filter-cond-box' });
    condBox.hidden = !!named;
    const condRow = (initial: SimpleFilterModel | undefined, idx: number) => {
      const ops = kind === 'text' ? TEXT_OPS : NUM_OPS;
      const initType = (initial as { type?: string } | undefined)?.type ?? (kind === 'text' ? 'contains' : 'equals');
      const opSel = select(ops.map(([v, k, d]) => [v, t(`op_${k}`, d)]), initType, t('ruleOperator', 'Rule {0} operator', [idx + 1]));
      const inputType = kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text';
      const a = kind === 'date' ? dateEntry(col, t('ruleValue', 'Rule {0} value', [idx + 1]), t('value', 'Value'), 'filter') : h('input', { class: 'agr-input', type: inputType, 'aria-label': t('ruleValue', 'Rule {0} value', [idx + 1]), placeholder: t('value', 'Value') });
      const b = kind === 'date' ? dateEntry(col, t('ruleUpperValue', 'Rule {0} upper value', [idx + 1]), t('to', 'To'), 'filter') : h('input', { class: 'agr-input', type: inputType, 'aria-label': t('ruleUpperValue', 'Rule {0} upper value', [idx + 1]), placeholder: t('to', 'To') });
      inputs.push(a, b);
      if (initial?.filterType === 'text') a.value = initial.filter ?? '';
      if (initial?.filterType === 'number') {
        a.value = initial.filter != null ? String(initial.filter) : '';
        b.value = initial.filterTo != null ? String(initial.filterTo) : '';
      }
      if (initial?.filterType === 'date' && !initial.namedRange) {
        a.value = initial.dateFrom ?? '';
        b.value = initial.dateTo ?? '';
      }
      const sync = () => {
        const t = opSel.value;
        a.hidden = t === 'blank' || t === 'notBlank';
        b.hidden = t !== 'inRange';
      };
      sync();
      condRows.push(() => {
        const t = opSel.value;
        if (kind === 'text') {
          if (!a.value && t !== 'blank' && t !== 'notBlank') return null;
          return { filterType: 'text', type: t as TextFilterType, filter: a.value };
        }
        if (kind === 'number') {
          if (a.value === '' && t !== 'blank' && t !== 'notBlank') return null;
          return { filterType: 'number', type: t as NumberFilterType, filter: a.value === '' ? undefined : Number(a.value), filterTo: b.value === '' ? undefined : Number(b.value) };
        }
        if (!a.value && t !== 'blank' && t !== 'notBlank') return null;
        return { filterType: 'date', type: t as NumberFilterType, dateFrom: a.value || undefined, dateTo: b.value || undefined };
      });
      const onChange = () => {
        sync();
        applyRulesDebounced();
      };
      opSel.addEventListener('change', onChange);
      a.addEventListener('input', onChange);
      b.addEventListener('input', onChange);
      return h('div', { class: 'agr-filter-cond' }, [opSel, a, b]);
    };
    const join = select([['AND', t('and', 'AND')], ['OR', t('or', 'OR')]], operator, t('joinRules', 'Join rules'));
    const applyRules = () => {
      const built = condRows.map((r) => r()).filter((x): x is SimpleFilterModel => !!x);
      if (rangeSel) rangeSel.value = '';
      // rules replace any value selection
      values.forEach((v) => selected.add(keyOf(v.value)));
      renderList();
      if (!built.length) host.setColumnFilterModel(col.colId, null);
      else if (built.length === 1) host.setColumnFilterModel(col.colId, built[0]);
      else host.setColumnFilterModel(col.colId, { filterType: 'combined', operator: join.value as 'AND' | 'OR', conditions: built });
    };
    const applyRulesDebounced = debounce(applyRules, 180);
    join.addEventListener('change', applyRules);
    clearConditions = () => {
      inputs.forEach((i) => (i.value = ''));
      if (rangeSel) rangeSel.value = '';
      condBox.hidden = false;
    };
    condBox.append(condRow(conds[0], 0), h('div', { class: 'agr-filter-join' }, [join]), condRow(conds[1], 1));
    det.append(condBox);
    wrap.append(det);
  }

  /* ---- actions ---- */
  renderList();
  if (opts.noActions) return wrap;
  const clear = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: t('clear', 'Clear') });
  clear.addEventListener('click', () => {
    clearConditions();
    search.value = '';
    values.forEach((v) => selected.add(keyOf(v.value)));
    renderList();
    host.setColumnFilterModel(col.colId, null);
  });
  const actions = h('div', { class: 'agr-filter-actions' }, [clear]);
  if (opts.onDone) {
    const done = h('button', { type: 'button', class: 'agr-btn', text: t('done', 'Done') });
    done.addEventListener('click', () => opts.onDone?.());
    actions.append(done);
  }
  wrap.append(actions);
  return wrap;
}

/** filter: 'multi': several filters shown together; a row must pass every one that is set (AG Grid's multi filter). */
function buildMultiFilterPanel(
  host: FilterHost, col: Column, opts: FilterPanelOptions, wrap: HTMLElement,
  t: (key: string, def: string, vars?: Array<string | number>) => string,
): HTMLElement {
  wrap.classList.add('agr-multi-filter');
  const baseKind: FilterKind = col.isNumeric ? 'number' : col.colDef.type === 'dateColumn' || col.colDef.cellEditor === 'date' ? 'date' : 'text';
  const parts = (col.colDef.filterParams?.filters ?? [{ filter: baseKind }, { filter: 'set' }])
    .filter((p) => typeof p.filter === 'string' && p.filter !== 'multi' && p.filter !== 'custom') as Array<{ filter: FilterKind }>;
  const current = (): MultiFilterModel => {
    const m = host.getColumnFilterModel(col.colId);
    if (m?.filterType === 'multi') return { filterType: 'multi', filterModels: parts.map((_, i) => m.filterModels[i] ?? null) };
    return { filterType: 'multi', filterModels: parts.map(() => null) };
  };
  parts.forEach((p, i) => {
    const sub: FilterHost = {
      t: host.t?.bind(host),
      getDistinctValues: (c) => host.getDistinctValues(c),
      getColumnFilterModel: () => current().filterModels[i] ?? undefined,
      setColumnFilterModel: (_id, m) => {
        const next = current();
        next.filterModels[i] = (m as SimpleFilterModel | CombinedFilterModel | null) ?? null;
        host.setColumnFilterModel(col.colId, next.filterModels.some(Boolean) ? next : null);
      },
    };
    const isList = p.filter === 'set' || p.filter === 'boolean';
    const panel = buildFilterPanel(sub, col, { kind: isList ? 'set' : p.filter, only: isList ? 'list' : 'rules', noActions: true });
    panel.classList.add('agr-multi-part');
    if (i > 0) wrap.append(h('div', { class: 'agr-multi-sep', role: 'separator', text: t('and', 'AND') }));
    wrap.append(panel);
  });
  const clear = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: t('clear', 'Clear') });
  clear.addEventListener('click', () => {
    host.setColumnFilterModel(col.colId, null);
    const fresh = buildFilterPanel(host, col, opts);
    wrap.replaceWith(fresh);
  });
  const actions = h('div', { class: 'agr-filter-actions' }, [clear]);
  if (opts.onDone) {
    const done = h('button', { type: 'button', class: 'agr-btn', text: t('done', 'Done') });
    done.addEventListener('click', () => opts.onDone?.());
    actions.append(done);
  }
  wrap.append(actions);
  return wrap;
}
