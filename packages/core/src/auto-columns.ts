import type { ColDef } from './types.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Column definitions inferred from the data, used when gridOptions.columnDefs is not given.
 * Looks at up to `sample` rows: numbers get a number filter and right alignment, booleans a boolean
 * filter, Dates and ISO date strings a date filter, everything else a text filter. Keys keep the order
 * they first appear in.
 */
export function inferColumnDefs<T = any>(rows: readonly T[] | null | undefined, sample = 50): ColDef<T>[] {
  if (!rows?.length) return [];
  const kinds = new Map<string, Set<string>>();
  for (const row of rows.slice(0, sample)) {
    if (!row || typeof row !== 'object') continue;
    for (const [key, v] of Object.entries(row as Record<string, unknown>)) {
      let set = kinds.get(key);
      if (!set) kinds.set(key, (set = new Set()));
      if (v == null || v === '') continue;
      if (typeof v === 'number' || typeof v === 'bigint') set.add('number');
      else if (typeof v === 'boolean') set.add('boolean');
      else if (v instanceof Date || (typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v)))) set.add('date');
      else if (typeof v === 'object') set.add('object');
      else set.add('text');
    }
  }
  const defs: ColDef<T>[] = [];
  for (const [field, set] of kinds) {
    const kind = set.size === 1 ? [...set][0] : 'text';
    const def: ColDef<T> = { field };
    if (kind === 'number') {
      def.type = 'numericColumn';
      def.filter = 'number';
    } else if (kind === 'boolean') def.filter = 'boolean';
    else if (kind === 'date') def.filter = 'date';
    else if (kind === 'object') {
      def.filter = false;
      def.valueFormatter = ({ value }) => (value == null ? '' : safeJson(value));
    } else def.filter = 'text';
    defs.push(def);
  }
  return defs;
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
