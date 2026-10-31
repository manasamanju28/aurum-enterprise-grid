import { h, icon } from './utils.js';
import { filterKindFor } from './filters.js';
import type { Column } from './column.js';
import type { ColumnFilterModel, NumberFilterType, SimpleFilterModel, TextFilterType } from './types.js';

export interface FilterHost {
  getColumnFilterModel(colId: string): ColumnFilterModel | undefined;
  setColumnFilterModel(colId: string, model: ColumnFilterModel | null): void;
  getDistinctValues(col: Column): Array<{ value: unknown; label: string }>;
}

const TEXT_OPS: Array<[TextFilterType, string]> = [
  ['contains', 'Contains'], ['notContains', 'Does not contain'], ['equals', 'Equals'], ['notEqual', 'Does not equal'],
  ['startsWith', 'Starts with'], ['endsWith', 'Ends with'], ['blank', 'Blank'], ['notBlank', 'Not blank'],
];
const NUM_OPS: Array<[NumberFilterType, string]> = [
  ['equals', 'Equals'], ['notEqual', 'Does not equal'], ['greaterThan', 'Greater than'], ['greaterThanOrEqual', 'Greater than or equal'],
  ['lessThan', 'Less than'], ['lessThanOrEqual', 'Less than or equal'], ['inRange', 'Between'], ['blank', 'Blank'], ['notBlank', 'Not blank'],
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
}

/**
 * Excel-style filter for one column: search box, "(Select all)", a checkbox list of the
 * column's values and — for text, number and date columns — optional condition rules.
 * Changes apply live; "Clear" removes the column's filter.
 */
export function buildFilterPanel(host: FilterHost, col: Column, opts: FilterPanelOptions = {}): HTMLElement {
  const kind = filterKindFor(col);
  const wrap = h('div', { class: 'agr-filter-panel', role: 'group', 'aria-label': `Filter ${col.headerName}` });
  if (!kind) {
    wrap.append(h('p', { class: 'agr-muted', text: 'This column is not filterable.' }));
    return wrap;
  }
  const existing = host.getColumnFilterModel(col.colId);
  const values = host.getDistinctValues(col);
  const keyOf = (v: unknown) => String(v ?? '');
  const isSet = existing?.filterType === 'set';
  const selected = new Set<string>(isSet ? existing.values.map(keyOf) : values.map((v) => keyOf(v.value)));

  /* ---- value list ---- */
  const searchWrap = h('div', { class: 'agr-filter-search' }, [icon('search', 14)]);
  const search = h('input', { class: 'agr-input', type: 'search', placeholder: 'Search values', 'aria-label': `Search ${col.headerName} values`, autocomplete: 'off' });
  searchWrap.append(search);
  const all = h('input', { type: 'checkbox', 'aria-label': 'Select all' });
  const allLabel = h('span', { text: '(Select all)' });
  const count = h('span', { class: 'agr-filter-count' });
  const list = h('div', { class: 'agr-set-list', role: 'group', 'aria-label': `${col.headerName} values` });
  const more = h('p', { class: 'agr-muted agr-filter-more-note' });
  const condRows: Array<() => SimpleFilterModel | null> = [];
  let clearConditions = () => {};

  const visible = () => {
    const q = search.value.trim().toLowerCase();
    return q ? values.filter((v) => (v.label || '(Blanks)').toLowerCase().includes(q)) : values;
  };
  const syncAll = () => {
    const vis = visible();
    const on = vis.filter((v) => selected.has(keyOf(v.value))).length;
    all.checked = vis.length > 0 && on === vis.length;
    all.indeterminate = on > 0 && on < vis.length;
    count.textContent = `${selected.size.toLocaleString()} of ${values.length.toLocaleString()}`;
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
      list.append(h('label', { class: 'agr-set-item' }, [cb, h('span', { text: v.label || '(Blanks)' })]));
    }
    if (!vis.length) list.append(h('p', { class: 'agr-muted', text: 'No matching values' }));
    more.textContent = vis.length > MAX_LIST ? `Showing ${MAX_LIST} of ${vis.length.toLocaleString()} values — type to narrow the list.` : '';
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
  wrap.append(searchWrap, h('label', { class: 'agr-set-item agr-set-all' }, [all, allLabel, count]), list, more);

  /* ---- condition rules (text / number / date) ---- */
  if (kind === 'text' || kind === 'number' || kind === 'date') {
    const conds: SimpleFilterModel[] = existing?.filterType === 'combined' ? existing.conditions : existing && !isSet ? [existing as SimpleFilterModel] : [];
    const operator = existing?.filterType === 'combined' ? existing.operator : 'AND';
    const det = h('details', { class: 'agr-filter-rules' }) as HTMLDetailsElement;
    det.open = conds.length > 0;
    det.append(h('summary', { text: kind === 'text' ? 'Text rules' : kind === 'number' ? 'Number rules' : 'Date rules' }));
    const inputs: HTMLInputElement[] = [];
    const condRow = (initial: SimpleFilterModel | undefined, idx: number) => {
      const ops = kind === 'text' ? TEXT_OPS : NUM_OPS;
      const initType = (initial as { type?: string } | undefined)?.type ?? (kind === 'text' ? 'contains' : 'equals');
      const opSel = select(ops as Array<[string, string]>, initType, `Rule ${idx + 1} operator`);
      const inputType = kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text';
      const a = h('input', { class: 'agr-input', type: inputType, 'aria-label': `Rule ${idx + 1} value`, placeholder: 'Value' });
      const b = h('input', { class: 'agr-input', type: inputType, 'aria-label': `Rule ${idx + 1} upper value`, placeholder: 'To' });
      inputs.push(a, b);
      if (initial?.filterType === 'text') a.value = initial.filter ?? '';
      if (initial?.filterType === 'number') {
        a.value = initial.filter != null ? String(initial.filter) : '';
        b.value = initial.filterTo != null ? String(initial.filterTo) : '';
      }
      if (initial?.filterType === 'date') {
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
    const join = select([['AND', 'AND'], ['OR', 'OR']], operator, 'Join rules');
    const applyRules = () => {
      const built = condRows.map((r) => r()).filter((x): x is SimpleFilterModel => !!x);
      // rules replace any value selection
      values.forEach((v) => selected.add(keyOf(v.value)));
      renderList();
      if (!built.length) host.setColumnFilterModel(col.colId, null);
      else if (built.length === 1) host.setColumnFilterModel(col.colId, built[0]);
      else host.setColumnFilterModel(col.colId, { filterType: 'combined', operator: join.value as 'AND' | 'OR', conditions: built });
    };
    const applyRulesDebounced = debounce(applyRules, 180);
    join.addEventListener('change', applyRules);
    clearConditions = () => inputs.forEach((i) => (i.value = ''));
    det.append(condRow(conds[0], 0), h('div', { class: 'agr-filter-join' }, [join]), condRow(conds[1], 1));
    wrap.append(det);
  }

  /* ---- actions ---- */
  const clear = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: 'Clear' });
  clear.addEventListener('click', () => {
    clearConditions();
    search.value = '';
    values.forEach((v) => selected.add(keyOf(v.value)));
    renderList();
    host.setColumnFilterModel(col.colId, null);
  });
  const actions = h('div', { class: 'agr-filter-actions' }, [clear]);
  if (opts.onDone) {
    const done = h('button', { type: 'button', class: 'agr-btn', text: 'Done' });
    done.addEventListener('click', () => opts.onDone?.());
    actions.append(done);
  }
  wrap.append(actions);
  renderList();
  return wrap;
}
