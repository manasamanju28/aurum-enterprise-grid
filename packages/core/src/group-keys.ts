import { localIsoDate } from './utils.js';
import type { Column } from './column.js';
import type { GroupInterval } from './types.js';

/** The label of the "(Blanks)" group. */
export const BLANK_GROUP_KEY = '(Blanks)';

function toDate(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t);
  }
  if (typeof v === 'number') return new Date(v);
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO 8601 week ("2024-W09"): weeks start on Monday; week 1 holds the year's first Thursday. */
function isoWeek(d: Date): string {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (t.getDay() + 6) % 7;
  t.setDate(t.getDate() - day + 3);
  const firstThursday = new Date(t.getFullYear(), 0, 4);
  const week = 1 + Math.round(((t.getTime() - firstThursday.getTime()) / 864e5 - 3 + ((firstThursday.getDay() + 6) % 7)) / 7);
  return `${t.getFullYear()}-W${pad(week)}`;
}

/** The bucket a date falls into. Keys sort in time order as plain strings. */
export function dateIntervalKey(v: unknown, interval: GroupInterval): string | null {
  const d = toDate(v);
  if (!d) return null;
  switch (interval) {
    case 'year': return String(d.getFullYear());
    case 'quarter': return `${d.getFullYear()} Q${Math.floor(d.getMonth() / 3) + 1}`;
    case 'month': return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    case 'week': return isoWeek(d);
    case 'day': return localIsoDate(d);
    case 'hour': return `${localIsoDate(d)} ${pad(d.getHours())}:00`;
  }
}

/** The group (or pivot) key of a value in a column: colDef.groupInterval first, then the plain value. */
export function groupKeyOf(col: Column, v: unknown): string {
  const iv = col.colDef.groupInterval;
  if (iv) {
    let k: string | null = null;
    try {
      k = typeof iv === 'function' ? iv(v) : dateIntervalKey(v, iv);
    } catch (err) {
      console.error('Aurum Grid: groupInterval threw', err);
    }
    return k == null || k === '' ? BLANK_GROUP_KEY : String(k);
  }
  if (v == null || v === '') return BLANK_GROUP_KEY;
  // colDef.keyCreator: the key of complex values (objects) for grouping, pivoting and the set filter
  if (col.colDef.keyCreator) {
    try {
      const k = col.colDef.keyCreator({ value: v, data: undefined, node: null, colDef: col.colDef, column: col, api: undefined as never });
      return k == null || k === '' ? BLANK_GROUP_KEY : String(k);
    } catch (err) {
      console.error('Aurum Grid: keyCreator threw', err);
    }
  }
  return String(v instanceof Date ? localIsoDate(v) : v);
}

/** AG Grid groupHierarchy built-in parts. */
export const HIERARCHY_PARTS = ['year', 'quarter', 'month', 'formattedMonth', 'week', 'day', 'hour', 'minute', 'second'] as const;
export type HierarchyPart = (typeof HIERARCHY_PARTS)[number];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** One part of a date (groupHierarchy): keys sort in time order as plain strings within their parent. */
export function hierarchyPartKey(v: unknown, part: HierarchyPart): string | null {
  const d = toDate(v);
  if (!d) return null;
  switch (part) {
    case 'year': return String(d.getFullYear());
    case 'quarter': return `Q${Math.floor(d.getMonth() / 3) + 1}`;
    case 'month': return pad(d.getMonth() + 1);
    case 'formattedMonth': return `${pad(d.getMonth() + 1)} ${MONTHS[d.getMonth()]}`;
    case 'week': return isoWeek(d).slice(5);
    case 'day': return pad(d.getDate());
    case 'hour': return pad(d.getHours());
    case 'minute': return pad(d.getMinutes());
    case 'second': return pad(d.getSeconds());
  }
}

/** What a hierarchy key shows: formattedMonth drops its sort prefix ("03 March" → "March"). */
export function hierarchyPartLabel(key: string, part: string): string {
  return part === 'formattedMonth' ? key.replace(/^\d{2} /, '') : key;
}

