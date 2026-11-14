import { hasEnterpriseFeature } from './modules.js';
import type { ColumnFilterModel, FilterKind, NumberFilterType, SimpleFilterModel } from './types.js';
import type { Column } from './column.js';

export function filterKindFor(col: Column): FilterKind | null {
  if (col.masked) return null; // filtering a masked column would reveal its values
  const f = col.colDef.filter;
  if (f === false) return null;
  if (f === 'set') return hasEnterpriseFeature('setFilter') ? 'set' : 'text';
  if (typeof f === 'string') return f;
  if (col.isNumeric) return 'number';
  if (col.colDef.type === 'dateColumn' || col.colDef.cellEditor === 'date') return 'date';
  if (col.colDef.cellEditor === 'checkbox') return 'boolean';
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

export function evaluateSimpleFilter(model: SimpleFilterModel, value: unknown, display?: string): boolean {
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

export function evaluateColumnFilter(model: ColumnFilterModel, value: unknown, display?: string): boolean {
  if (model.filterType === 'combined') {
    const results = model.conditions.map((c) => evaluateSimpleFilter(c, value, display));
    return model.operator === 'AND' ? results.every(Boolean) : results.some(Boolean);
  }
  return evaluateSimpleFilter(model, value, display);
}

export function isFilterModelActive(model: ColumnFilterModel | undefined | null): boolean {
  if (!model) return false;
  if (model.filterType === 'combined') return model.conditions.some((c) => isFilterModelActive(c));
  switch (model.filterType) {
    case 'text': return model.type === 'blank' || model.type === 'notBlank' || !!model.filter;
    case 'number': return model.type === 'blank' || model.type === 'notBlank' || (model.filter != null && !Number.isNaN(model.filter));
    case 'date': return model.type === 'blank' || model.type === 'notBlank' || !!model.dateFrom;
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
      case 'date': return m.type === 'inRange' ? `${name} between ${m.dateFrom} and ${m.dateTo}` : `${name} ${ops[m.type]}${m.dateFrom ? ` ${m.dateFrom}` : ''}`;
      case 'set': return `${name} in (${m.values.map(String).join(', ')})`;
      case 'boolean': return `${name} is ${m.value ? 'true' : 'false'}`;
    }
  };
  if (model.filterType === 'combined') return model.conditions.map(one).join(` ${model.operator} `);
  return one(model);
}
