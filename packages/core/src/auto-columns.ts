import type { ColDef, ColGroupDef } from './types.js';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/**
 * Column definitions inferred from the data, used when gridOptions.columnDefs is not given.
 * Looks at up to `sample` rows: numbers get a number filter and right alignment, booleans a boolean
 * filter, Dates and ISO date strings a date filter, everything else a text filter. Keys keep the order
 * they first appear in.
 */
export function inferColumnDefs<T = any>(
  rows: readonly T[] | null | undefined, sample = 50,
  /** AG Grid AutoGenerateColumnDefsOptions: objectValues 'group' | 'flatten' | 'skip'; arrayValues 'primitives' | 'include' | 'skip'. */
  opts: { objectValues?: 'group' | 'flatten' | 'skip'; arrayValues?: 'primitives' | 'include' | 'skip' } = {},
): Array<ColDef<T> | ColGroupDef<T>> {
  if (!rows?.length) return [];
  if (opts.objectValues === 'group' || opts.objectValues === 'flatten' || opts.objectValues === 'skip' || opts.arrayValues) return inferNested(rows.slice(0, sample) as unknown[], '', opts);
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

/** Column definitions with nested objects grouped, flattened or skipped, and arrays by arrayValues. */
function inferNested<T>(rows: unknown[], prefix: string, opts: { objectValues?: 'group' | 'flatten' | 'skip'; arrayValues?: 'primitives' | 'include' | 'skip' }): Array<ColDef<T> | ColGroupDef<T>> {
  const keys = new Map<string, unknown[]>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
      let list = keys.get(k);
      if (!list) keys.set(k, (list = []));
      if (v != null && v !== '') list.push(v);
    }
  }
  const out: Array<ColDef<T> | ColGroupDef<T>> = [];
  for (const [k, vals] of keys) {
    const field = prefix ? `${prefix}.${k}` : k;
    const arr = vals.some((v) => Array.isArray(v));
    const obj = !arr && vals.some((v) => v && typeof v === 'object' && !(v instanceof Date));
    if (arr) {
      const mode = opts.arrayValues ?? 'primitives';
      if (mode === 'skip') continue;
      const prim = vals.every((v) => Array.isArray(v) && v.every((x) => x == null || typeof x !== 'object'));
      if (mode === 'primitives' && !prim) continue;
      out.push({ field, filter: 'text', valueFormatter: ({ value }) => (Array.isArray(value) ? (prim ? value.join(', ') : safeJson(value)) : '') } as ColDef<T>);
    } else if (obj) {
      const mode = opts.objectValues ?? 'flatten';
      if (mode === 'skip') continue;
      const kids = inferNested<T>(vals, field, opts);
      if (mode === 'group') out.push({ headerName: humanizeKey(k), groupId: field, children: kids } as ColGroupDef<T>);
      else out.push(...kids);
    } else {
      out.push(...(inferColumnDefs<T>(vals.map((v) => ({ [k]: v })) as T[]) as ColDef<T>[]).map((d) => ({ ...d, field })));
    }
  }
  return out;
}

function humanizeKey(k: string): string {
  return k.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
