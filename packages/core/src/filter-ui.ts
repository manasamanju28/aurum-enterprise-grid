import { h } from './utils.js';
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

/** Builds the filter panel for one column. Applies changes live (debounced). */
export function buildFilterPanel(host: FilterHost, col: Column): HTMLElement {
  const kind = filterKindFor(col);
  const wrap = h('div', { class: 'agr-filter-panel', role: 'group', 'aria-label': `Filter ${col.headerName}` });
  if (!kind) {
    wrap.append(h('p', { class: 'agr-muted', text: 'This column is not filterable.' }));
    return wrap;
  }
  const existing = host.getColumnFilterModel(col.colId);

  if (kind === 'set') {
    const values = host.getDistinctValues(col);
    const selected = new Set<string>(
      existing && existing.filterType === 'set' ? existing.values.map((v) => String(v ?? '')) : values.map((v) => String(v.value ?? '')),
    );
    const search = h('input', { class: 'agr-input', type: 'search', placeholder: 'Search values…', 'aria-label': 'Search values' });
    const list = h('div', { class: 'agr-set-list', role: 'listbox', 'aria-multiselectable': 'true' });
    const all = h('input', { type: 'checkbox', 'aria-label': 'Select all' });
    const apply = () => {
      if (selected.size === values.length) host.setColumnFilterModel(col.colId, null);
      else {
        const vals = values.filter((v) => selected.has(String(v.value ?? ''))).map((v) => v.value);
        host.setColumnFilterModel(col.colId, { filterType: 'set', values: vals });
      }
      all.checked = selected.size === values.length;
      all.indeterminate = selected.size > 0 && selected.size < values.length;
    };
    const renderList = () => {
      const q = search.value.trim().toLowerCase();
      list.replaceChildren();
      for (const v of values) {
        if (q && !v.label.toLowerCase().includes(q)) continue;
        const key = String(v.value ?? '');
        const cb = h('input', { type: 'checkbox', checked: selected.has(key) });
        cb.addEventListener('change', () => {
          if (cb.checked) selected.add(key);
          else selected.delete(key);
          apply();
        });
        list.append(h('label', { class: 'agr-set-item', role: 'option', 'aria-selected': String(selected.has(key)) }, [cb, h('span', { text: v.label || '(Blanks)' })]));
      }
      if (!list.childElementCount) list.append(h('p', { class: 'agr-muted', text: 'No matching values' }));
    };
    all.checked = selected.size === values.length;
    all.indeterminate = selected.size > 0 && selected.size < values.length;
    all.addEventListener('change', () => {
      selected.clear();
      if (all.checked) values.forEach((v) => selected.add(String(v.value ?? '')));
      renderList();
      apply();
    });
    search.addEventListener('input', renderList);
    renderList();
    wrap.append(search, h('label', { class: 'agr-set-item agr-set-all' }, [all, h('span', { text: '(Select all)' })]), list);
    return wrap;
  }

  if (kind === 'boolean') {
    const cur = existing && existing.filterType === 'boolean' ? existing.value : null;
    const s = select([['', 'Any'], ['true', 'Yes'], ['false', 'No']], cur == null ? '' : String(cur), `${col.headerName} filter`);
    s.addEventListener('change', () => {
      host.setColumnFilterModel(col.colId, s.value === '' ? null : { filterType: 'boolean', value: s.value === 'true' });
    });
    wrap.append(s);
    return wrap;
  }

  // text / number / date: up to two conditions joined with AND / OR
  const conds: SimpleFilterModel[] =
    existing?.filterType === 'combined' ? existing.conditions : existing ? [existing as SimpleFilterModel] : [];
  const operator = existing?.filterType === 'combined' ? existing.operator : 'AND';
  const rows: Array<() => SimpleFilterModel | null> = [];

  const condRow = (initial: SimpleFilterModel | undefined, idx: number) => {
    const ops = kind === 'text' ? TEXT_OPS : NUM_OPS;
    const initType = (initial as { type?: string } | undefined)?.type ?? (kind === 'text' ? 'contains' : 'equals');
    const opSel = select(ops as Array<[string, string]>, initType, `Condition ${idx + 1} operator`);
    const inputType = kind === 'number' ? 'number' : kind === 'date' ? 'date' : 'text';
    const a = h('input', { class: 'agr-input', type: inputType, 'aria-label': `Condition ${idx + 1} value`, placeholder: 'Filter…' });
    const b = h('input', { class: 'agr-input', type: inputType, 'aria-label': `Condition ${idx + 1} upper value`, placeholder: 'To…' });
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
    rows.push(() => {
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
      applyDebounced();
    };
    opSel.addEventListener('change', onChange);
    a.addEventListener('input', onChange);
    b.addEventListener('input', onChange);
    return h('div', { class: 'agr-filter-cond' }, [opSel, a, b]);
  };

  const join = select([['AND', 'AND'], ['OR', 'OR']], operator, 'Join conditions');
  const apply = () => {
    const built = rows.map((r) => r()).filter((x): x is SimpleFilterModel => !!x);
    if (!built.length) host.setColumnFilterModel(col.colId, null);
    else if (built.length === 1) host.setColumnFilterModel(col.colId, built[0]);
    else host.setColumnFilterModel(col.colId, { filterType: 'combined', operator: join.value as 'AND' | 'OR', conditions: built });
  };
  const applyDebounced = debounce(apply, 180);
  join.addEventListener('change', apply);

  wrap.append(condRow(conds[0], 0), h('div', { class: 'agr-filter-join' }, [join]), condRow(conds[1], 1));
  const reset = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: 'Reset' });
  reset.addEventListener('click', () => {
    wrap.querySelectorAll('input').forEach((i) => ((i as HTMLInputElement).value = ''));
    host.setColumnFilterModel(col.colId, null);
  });
  wrap.append(h('div', { class: 'agr-filter-actions' }, [reset]));
  return wrap;
}
