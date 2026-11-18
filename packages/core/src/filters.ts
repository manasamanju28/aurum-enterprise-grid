import { hasEnterpriseFeature, ModuleRegistry, ENTERPRISE_FEATURES } from './modules.js';
import type { ColumnFilterModel, FilterKind, FilterParams, NumberFilterType, SimpleFilterModel } from './types.js';
import type { Column } from './column.js';

/**
 * The column's filter kind. With gridOptions.enableAdvancedFilter column filters are off (pass
 * ignoreAdvanced to ask what the column would filter as, e.g. for the advanced filter itself).
 */
const KINDS = new Set(['text', 'number', 'date', 'set', 'boolean', 'multi', 'custom']);

export function filterKindFor(col: Column, ignoreAdvanced = false): FilterKind | null {
  if (col.masked) return null; // filtering a masked column would reveal its values
  const f = col.colDef.filter as unknown;
  if (f === false) return null;
  const defaults = col.owner?.filterDefaults?.();
  if (!ignoreAdvanced && defaults?.advanced) return null;
  if (typeof f === 'function') return 'custom';
  // AG Grid filter handlers: { component, handler, doesFilterPass }
  if (f && typeof f === 'object') return 'custom';
  // enterprise: filter: true is the set filter unless gridOptions.suppressSetFilterByDefault
  if (f === true && defaults?.setByDefault && ModuleRegistry.isRegistered(ENTERPRISE_FEATURES.setFilter.module)) return 'set';
  if (f === 'set') return hasEnterpriseFeature('setFilter') ? 'set' : 'text';
  // a name no filter is registered under falls back to the default filter (as in AG Grid)
  if (typeof f === 'string' && KINDS.has(f)) return f as FilterKind;
  if (col.isNumeric) return 'number';
  if (col.colDef.type === 'dateColumn' || col.colDef.cellEditor === 'date') return 'date';
  if (col.colDef.cellEditor === 'checkbox') return 'boolean';
  // cellDataType: dates use the date filter, booleans the true / false filter
  const dt = col.dataType;
  if (dt && !dt.suppressDefaultProperties) {
    if (dt.base === 'date' || dt.base === 'dateTime' || dt.base === 'dateString' || dt.base === 'dateTimeString') return 'date';
    if (dt.base === 'boolean') return 'boolean';
  }
  return 'text';
}

const isBlank = (v: unknown) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));

function compareNumber(type: NumberFilterType, v: number, a: number | undefined, b: number | undefined): boolean {
  if (type === 'blank') return Number.isNaN(v);
  if (type === 'notBlank') return !Number.isNaN(v);
  if (Number.isNaN(v)) return false;
  if (a == null || Number.isNaN(a)) return true;
  switch (type) {
    case 'equals': return v === a;
    case 'notEqual': return v !== a;
    case 'greaterThan': return v > a;
    case 'greaterThanOrEqual': return v >= a;
    case 'lessThan': return v < a;
    case 'lessThanOrEqual': return v <= a;
    case 'inRange': return b == null ? v >= a : v >= Math.min(a, b) && v <= Math.max(a, b);
  }
  return true;
}

/**
 * The calendar day of a value, in the user's time zone, as a sortable number (NaN when not a date).
 * 'YYYY-MM-DD' strings are taken as written, so a date never shifts by a day east or west of UTC.
 */
export function dayKey(v: unknown): number {
  if (v == null || v === '') return NaN;
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (m) return Number(m[1]) * 512 + Number(m[2]) * 32 + Number(m[3]);
  }
  const d = v instanceof Date ? v : new Date(typeof v === 'number' ? v : Date.parse(String(v)));
  const t = d.getTime();
  if (Number.isNaN(t)) return NaN;
  return d.getFullYear() * 512 + (d.getMonth() + 1) * 32 + d.getDate();
}

/* ---------------- named date ranges ---------------- */

export interface NamedRangeDef { key: string; label: string; range: () => { from: Date; to: Date } }

const day = (d: Date, add = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add);
const startOfWeek = (d: Date) => day(d, -((d.getDay() + 6) % 7)); // weeks start on Monday (ISO 8601)

/** The built-in named date ranges (labels are translated through the grid's locale text). */
export const NAMED_DATE_RANGES: NamedRangeDef[] = [
  { key: 'today', label: 'Today', range: () => ({ from: day(new Date()), to: day(new Date()) }) },
  { key: 'yesterday', label: 'Yesterday', range: () => ({ from: day(new Date(), -1), to: day(new Date(), -1) }) },
  { key: 'tomorrow', label: 'Tomorrow', range: () => ({ from: day(new Date(), 1), to: day(new Date(), 1) }) },
  { key: 'thisWeek', label: 'This week', range: () => { const s = startOfWeek(new Date()); return { from: s, to: day(s, 6) }; } },
  { key: 'lastWeek', label: 'Last week', range: () => { const s = day(startOfWeek(new Date()), -7); return { from: s, to: day(s, 6) }; } },
  { key: 'nextWeek', label: 'Next week', range: () => { const s = day(startOfWeek(new Date()), 7); return { from: s, to: day(s, 6) }; } },
  { key: 'thisMonth', label: 'This month', range: () => { const n = new Date(); return { from: new Date(n.getFullYear(), n.getMonth(), 1), to: new Date(n.getFullYear(), n.getMonth() + 1, 0) }; } },
  { key: 'lastMonth', label: 'Last month', range: () => { const n = new Date(); return { from: new Date(n.getFullYear(), n.getMonth() - 1, 1), to: new Date(n.getFullYear(), n.getMonth(), 0) }; } },
  { key: 'nextMonth', label: 'Next month', range: () => { const n = new Date(); return { from: new Date(n.getFullYear(), n.getMonth() + 1, 1), to: new Date(n.getFullYear(), n.getMonth() + 2, 0) }; } },
  { key: 'thisQuarter', label: 'This quarter', range: () => { const n = new Date(); const q = Math.floor(n.getMonth() / 3) * 3; return { from: new Date(n.getFullYear(), q, 1), to: new Date(n.getFullYear(), q + 3, 0) }; } },
  { key: 'lastQuarter', label: 'Last quarter', range: () => { const n = new Date(); const q = Math.floor(n.getMonth() / 3) * 3 - 3; return { from: new Date(n.getFullYear(), q, 1), to: new Date(n.getFullYear(), q + 3, 0) }; } },
  { key: 'thisYear', label: 'This year', range: () => { const y = new Date().getFullYear(); return { from: new Date(y, 0, 1), to: new Date(y, 11, 31) }; } },
  { key: 'lastYear', label: 'Last year', range: () => { const y = new Date().getFullYear() - 1; return { from: new Date(y, 0, 1), to: new Date(y, 11, 31) }; } },
  { key: 'yearToDate', label: 'Year to date', range: () => { const n = new Date(); return { from: new Date(n.getFullYear(), 0, 1), to: day(n) }; } },
  { key: 'last7Days', label: 'Last 7 days', range: () => ({ from: day(new Date(), -6), to: day(new Date()) }) },
  { key: 'last30Days', label: 'Last 30 days', range: () => ({ from: day(new Date(), -29), to: day(new Date()) }) },
  { key: 'last90Days', label: 'Last 90 days', range: () => ({ from: day(new Date(), -89), to: day(new Date()) }) },
];

/** The ranges a date column offers: filterParams.dateRanges (built-in keys or your own), else all built-in ones. */
export function dateRangesFor(params: FilterParams | undefined): NamedRangeDef[] {
  if (params?.suppressDateRanges) return [];
  const list = params?.dateRanges;
  if (!list) return NAMED_DATE_RANGES;
  return list.map((r) => (typeof r === 'string' ? NAMED_DATE_RANGES.find((d) => d.key === r) : r)).filter((r): r is NamedRangeDef => !!r);
}

/** What the filter evaluation may need from the column (custom named ranges). */
export interface FilterContext { dateRanges?: NamedRangeDef[] }

function resolveNamed(key: string, ctx?: FilterContext): { from: number; to: number } | null {
  const def = ctx?.dateRanges?.find((r) => r.key === key) ?? NAMED_DATE_RANGES.find((r) => r.key === key);
  if (!def) return null;
  try {
    const { from, to } = def.range();
    return { from: dayKey(from), to: dayKey(to) };
  } catch {
    return null;
  }
}

export function evaluateSimpleFilter(model: SimpleFilterModel, value: unknown, display?: string, ctx?: FilterContext): boolean {
  switch (model.filterType) {
    case 'text': {
      if (model.type === 'blank') return isBlank(value);
      if (model.type === 'notBlank') return !isBlank(value);
      const needle = (model.filter ?? '').toLowerCase();
      if (!needle) return true;
      const hay = (display ?? (value == null ? '' : String(value))).toLowerCase();
      switch (model.type) {
        case 'contains': return hay.includes(needle);
        case 'notContains': return !hay.includes(needle);
        case 'equals': return hay === needle;
        case 'notEqual': return hay !== needle;
        case 'startsWith': return hay.startsWith(needle);
        case 'endsWith': return hay.endsWith(needle);
      }
      return true;
    }
    case 'number': {
      const n = isBlank(value) ? NaN : Number(value);
      return compareNumber(model.type, n, model.filter, model.filterTo);
    }
    case 'date': {
      // compare calendar days in the user's time zone
      const t = isBlank(value) ? NaN : dayKey(value);
      if (model.namedRange) {
        const r = resolveNamed(model.namedRange, ctx);
        if (!r) return true;
        return !Number.isNaN(t) && t >= r.from && t <= r.to;
      }
      const a = model.dateFrom ? dayKey(model.dateFrom) : undefined;
      const b = model.dateTo ? dayKey(model.dateTo) : undefined;
      return compareNumber(model.type, t, a, b);
    }
    case 'set': {
      const key = value == null ? '' : String(value);
      return model.values.map((x) => (x == null ? '' : String(x))).includes(key);
    }
    case 'boolean':
      return model.value == null || !!value === model.value;
  }
}

export function evaluateColumnFilter(model: ColumnFilterModel, value: unknown, display?: string, ctx?: FilterContext): boolean {
  if (model.filterType === 'multi') {
    return model.filterModels.every((m) => !m || !isFilterModelActive(m) || evaluateColumnFilter(m, value, display, ctx));
  }
  if (model.filterType === 'combined') {
    const results = model.conditions.map((c) => evaluateSimpleFilter(c, value, display, ctx));
    return model.operator === 'AND' ? results.every(Boolean) : results.some(Boolean);
  }
  return evaluateSimpleFilter(model, value, display, ctx);
}

/** True if the filter compares the formatted text (so the caller passes the display string). */
export function filterUsesText(model: ColumnFilterModel): boolean {
  if (model.filterType === 'text') return true;
  if (model.filterType === 'combined') return model.conditions.some((c) => c.filterType === 'text');
  if (model.filterType === 'multi') return model.filterModels.some((m) => !!m && filterUsesText(m));
  return false;
}

export function isFilterModelActive(model: ColumnFilterModel | undefined | null): boolean {
  if (!model) return false;
  if (model.filterType === 'multi') return model.filterModels.some((m) => isFilterModelActive(m));
  if (model.filterType === 'combined') return model.conditions.some((c) => isFilterModelActive(c));
  switch (model.filterType) {
    case 'text': return model.type === 'blank' || model.type === 'notBlank' || !!model.filter;
    case 'number': return model.type === 'blank' || model.type === 'notBlank' || (model.filter != null && !Number.isNaN(model.filter));
    case 'date': return model.type === 'blank' || model.type === 'notBlank' || !!model.dateFrom || !!model.namedRange;
    case 'set': return true;
    case 'boolean': return model.value != null;
  }
}

/** Human readable filter description, e.g. "Notional > 1,000,000". */
export function describeFilter(name: string, model: ColumnFilterModel): string {
  const ops: Record<string, string> = {
    contains: 'contains', notContains: 'does not contain', equals: '=', notEqual: '≠', startsWith: 'starts with',
    endsWith: 'ends with', greaterThan: '>', greaterThanOrEqual: '≥', lessThan: '<', lessThanOrEqual: '≤',
    inRange: 'between', blank: 'is blank', notBlank: 'is not blank',
  };
  const one = (m: SimpleFilterModel): string => {
    switch (m.filterType) {
      case 'text': return `${name} ${ops[m.type]}${m.filter ? ` "${m.filter}"` : ''}`;
      case 'number': return m.type === 'inRange' ? `${name} between ${m.filter} and ${m.filterTo}` : `${name} ${ops[m.type]}${m.filter != null ? ` ${m.filter}` : ''}`;
      case 'date': if (m.namedRange) return `${name} is ${NAMED_DATE_RANGES.find((r) => r.key === m.namedRange)?.label ?? m.namedRange}`;
        return m.type === 'inRange' ? `${name} between ${m.dateFrom} and ${m.dateTo}` : `${name} ${ops[m.type]}${m.dateFrom ? ` ${m.dateFrom}` : ''}`;
      case 'set': return `${name} in (${m.values.map(String).join(', ')})`;
      case 'boolean': return `${name} is ${m.value ? 'true' : 'false'}`;
    }
  };
  if (model.filterType === 'multi') return model.filterModels.filter((m): m is Exclude<typeof m, null> => isFilterModelActive(m)).map((m) => describeFilter(name, m)).join(' AND ');
  if (model.filterType === 'combined') return model.conditions.map(one).join(` ${model.operator} `);
  return one(model);
}
