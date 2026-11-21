/**
 * Data-cleaning agent: proposes fixes, never applies them on its own.
 * The UI shows the plan, the user approves (all or by rule), and the result
 * carries what's needed to undo.
 */
import { isBlank } from './util.js';
import type { Row } from './index.js';

/** JSON signature that never throws on cycles or BigInt. */
function sigOf(v: unknown): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x && typeof x === 'object' ? (seen.has(x) ? '[Circular]' : (seen.add(x), x)) : x)) ?? '';
  } catch {
    return String(v);
  }
}

export type CleaningRule = 'trim' | 'numeric' | 'spelling' | 'fill' | 'duplicates';

export const RULE_LABELS: Record<CleaningRule, string> = {
  trim: 'Trim stray spaces',
  numeric: 'Convert numbers stored as text',
  spelling: 'Unify inconsistent spellings',
  fill: 'Fill gaps from related rows',
  duplicates: 'Remove duplicate rows',
};

export interface CellFix {
  row: number;
  field: string;
  from: unknown;
  to: unknown;
  rule: CleaningRule;
  reason: string;
}

export interface RowRemoval {
  row: number;
  duplicateOf: number;
  reason: string;
}

export interface UnfixableIssue {
  field?: string;
  rows: number[];
  message: string;
}

export interface CleaningPlan {
  fixes: CellFix[];
  removals: RowRemoval[];
  unfixable: UnfixableIssue[];
  summary: Array<{ rule: CleaningRule; label: string; count: number; examples: string[] }>;
  rowCount: number;
}

export interface CleaningOptions {
  /** Field that should be unique (e.g. an order id). Detected if omitted. */
  idField?: string;
  rules?: CleaningRule[];
}

const SUFFIX: Record<string, string> = { corporation: 'corp', incorporated: 'inc', limited: 'ltd', company: 'co' };
const keyOf = (s: string) => s.toLowerCase().replace(/\b(corporation|incorporated|limited|company)\b/g, (m) => SUFFIX[m]).replace(/[^a-z0-9]+/g, '');
const NUM_RE = /^\s*[-+]?\s*[$£€¥]?\s*[-+]?\d[\d,\s]*(\.\d+)?\s*%?\s*$/;

function toNumber(s: string): number | null {
  if (!NUM_RE.test(s)) return null;
  const neg = /^[-]|^[$£€¥]\s*-/.test(s.trim());
  const n = Number(s.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n)) return null;
  return (neg ? -n : n) * (s.includes('%') ? 0.01 : 1);
}

function levenshtein(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
    cur = [];
  }
  return prev[b.length];
}

/** "Title Case" and "UPPER" count as more canonical than "lower" or "mIxEd". */
function formScore(s: string): number {
  if (s === s.toUpperCase() && /[A-Z]/.test(s)) return 2;
  if (s.split(/\s+/).every((w) => /^[A-Z0-9]/.test(w))) return 3;
  return s === s.toLowerCase() ? 0 : 1;
}

function fieldsOf(rows: Row[]): string[] {
  const keys = new Set<string>();
  for (const r of rows.slice(0, 200)) Object.keys(r).forEach((k) => keys.add(k));
  return [...keys];
}

export function planCleaning(rows: Row[], opts: CleaningOptions = {}): CleaningPlan {
  const rules = new Set<CleaningRule>(opts.rules ?? ['trim', 'numeric', 'spelling', 'fill', 'duplicates']);
  const fields = fieldsOf(rows);
  const fixes: CellFix[] = [];
  const working = rows.map((r) => ({ ...r }));
  const addFix = (row: number, field: string, to: unknown, rule: CleaningRule, reason: string) => {
    const from = rows[row][field];
    const existing = fixes.find((f) => f.row === row && f.field === field);
    if (existing) {
      existing.to = to;
      existing.reason = `${existing.reason}; ${reason}`;
    } else fixes.push({ row, field, from, to, rule, reason });
    working[row][field] = to;
  };

  // 1. stray whitespace
  if (rules.has('trim')) {
    working.forEach((r, i) => {
      for (const f of fields) {
        const v = r[f];
        if (typeof v === 'string') {
          const t = v.replace(/\s+/g, ' ').trim();
          if (t !== v) addFix(i, f, t, 'trim', 'removed extra spaces');
        }
      }
    });
  }

  // classify columns on the trimmed working copy
  const numericCols = new Set<string>();
  const textCols: string[] = [];
  for (const f of fields) {
    const vals = working.map((r) => r[f]).filter((v) => !isBlank(v));
    if (!vals.length) continue;
    const numLike = vals.filter((v) => typeof v === 'number' || (typeof v === 'string' && toNumber(v) != null));
    if (numLike.length / vals.length >= 0.8 && !/(^id$|_id$|Id$|code|phone|zip)/i.test(f)) numericCols.add(f);
    else if (vals.every((v) => typeof v === 'string')) textCols.push(f);
  }

  // 2. numbers stored as text
  if (rules.has('numeric')) {
    for (const f of numericCols) {
      working.forEach((r, i) => {
        const v = r[f];
        if (typeof v === 'string' && v.trim() !== '') {
          const n = toNumber(v);
          if (n != null) addFix(i, f, n, 'numeric', `"${v}" stored as text`);
        }
      });
    }
  }

  const idField = opts.idField ?? fields.find((f) => /^(id|.*id|order|orderid|order_id|.*_id)$/i.test(f) && new Set(rows.map((r) => r[f])).size > rows.length * 0.9);
  const categorical = textCols.filter((f) => {
    if (f === idField) return false;
    const distinct = new Set(working.map((r) => r[f]).filter((v) => !isBlank(v)).map(String)).size;
    return distinct > 1 && distinct <= Math.max(30, working.length * 0.5);
  });

  // 3. inconsistent spellings in categorical text columns
  if (rules.has('spelling')) {
    for (const f of categorical) {
      const counts = new Map<string, number>();
      for (const r of working) if (!isBlank(r[f])) counts.set(String(r[f]), (counts.get(String(r[f])) ?? 0) + 1);
      // group by normalised key
      const groups = new Map<string, string[]>();
      for (const v of counts.keys()) {
        const k = keyOf(v);
        const arr = groups.get(k) ?? [];
        arr.push(v);
        groups.set(k, arr);
      }
      // merge near-identical keys (one typo) into the larger group
      const keys = [...groups.keys()].sort((a, b) => sum(groups.get(b)!, counts) - sum(groups.get(a)!, counts));
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const a = keys[i];
          const b = keys[j];
          if (!groups.has(a) || !groups.has(b) || Math.min(a.length, b.length) < 5) continue;
          if (levenshtein(a, b, 1) <= 1) {
            for (const x of groups.get(b)!) groups.get(a)!.push(x);
            groups.delete(b);
          }
        }
      }
      for (const variants of groups.values()) {
        if (variants.length < 2) continue;
        const canonical = [...variants].sort((x, y) => (counts.get(y)! - counts.get(x)!) || formScore(y) - formScore(x))[0];
        working.forEach((r, i) => {
          const v = r[f];
          if (typeof v === 'string' && v !== canonical && variants.includes(v)) addFix(i, f, canonical, 'spelling', `"${v}" → "${canonical}"`);
        });
      }
    }
  }

  // 4. fill blanks when another column determines the value (e.g. customer → region)
  if (rules.has('fill')) {
    for (const target of categorical) {
      const blanks = working.map((r, i) => (isBlank(r[target]) ? i : -1)).filter((i) => i >= 0);
      if (!blanks.length) continue;
      for (const det of categorical) {
        if (det === target) continue;
        const map = new Map<string, Set<string>>();
        for (const r of working) {
          if (isBlank(r[det]) || isBlank(r[target])) continue;
          const s = map.get(String(r[det])) ?? new Set<string>();
          s.add(String(r[target]));
          map.set(String(r[det]), s);
        }
        const groups = [...map.values()];
        if (groups.length < 3 || groups.filter((s) => s.size === 1).length / groups.length < 0.95) continue;
        for (const i of blanks) {
          if (!isBlank(working[i][target])) continue;
          const s = map.get(String(working[i][det]));
          if (s && s.size === 1) {
            const v = [...s][0];
            addFix(i, target, v, 'fill', `${det} "${working[i][det]}" is always ${target} "${v}"`);
          }
        }
      }
    }
  }

  // 5. duplicate rows (after normalisation)
  const removals: RowRemoval[] = [];
  const unfixable: UnfixableIssue[] = [];
  if (rules.has('duplicates')) {
    const seen = new Map<string, number>();
    working.forEach((r, i) => {
      const sig = sigOf(fields.map((f) => (isBlank(r[f]) ? null : r[f])));
      const first = seen.get(sig);
      if (first != null) removals.push({ row: i, duplicateOf: first, reason: `identical to row ${first + 1}` });
      else seen.set(sig, i);
    });
  }
  const removed = new Set(removals.map((r) => r.row));
  if (idField) {
    const byId = new Map<string, number[]>();
    working.forEach((r, i) => {
      if (removed.has(i) || isBlank(r[idField])) return;
      const k = String(r[idField]);
      byId.set(k, [...(byId.get(k) ?? []), i]);
    });
    for (const [k, idx] of byId) if (idx.length > 1) unfixable.push({ field: idField, rows: idx, message: `${idField} ${k} appears ${idx.length} times with different values — review manually.` });
  }
  for (const f of fields) {
    const idx = working.map((r, i) => (!removed.has(i) && isBlank(r[f]) ? i : -1)).filter((i) => i >= 0);
    if (idx.length) unfixable.push({ field: f, rows: idx, message: `${idx.length} blank ${f} value${idx.length === 1 ? '' : 's'} can't be filled automatically.` });
  }

  const summary = (['trim', 'numeric', 'spelling', 'fill', 'duplicates'] as CleaningRule[])
    .filter((r) => rules.has(r))
    .map((rule) => {
      const items = rule === 'duplicates' ? removals.map((r) => `row ${r.row + 1} ${r.reason}`) : fixes.filter((f) => f.rule === rule).map((f) => `${f.field}: ${f.reason}`);
      return { rule, label: RULE_LABELS[rule], count: items.length, examples: [...new Set(items)].slice(0, 3) };
    })
    .filter((s) => s.count > 0);
  return { fixes, removals, unfixable, summary, rowCount: rows.length };
}

function sum(vals: string[], counts: Map<string, number>): number {
  return vals.reduce((s, v) => s + (counts.get(v) ?? 0), 0);
}

export interface CleaningResult<T extends Row = Row> {
  rows: T[];
  appliedFixes: number;
  removedRows: number;
  /** The original rows, for undo. */
  previous: T[];
}

/** Apply an approved plan (optionally only some rules). Returns new row objects; inputs are not mutated. */
export function applyCleaning<T extends Row>(rows: T[], plan: CleaningPlan, rules?: CleaningRule[]): CleaningResult<T> {
  const allow = rules ? new Set(rules) : null;
  const next = rows.map((r) => ({ ...r }));
  let applied = 0;
  for (const f of plan.fixes) {
    if (allow && !allow.has(f.rule)) continue;
    if (!next[f.row]) continue;
    (next[f.row] as Row)[f.field] = f.to;
    applied++;
  }
  const drop = new Set(!allow || allow.has('duplicates') ? plan.removals.map((r) => r.row) : []);
  return { rows: next.filter((_, i) => !drop.has(i)), appliedFixes: applied, removedRows: drop.size, previous: rows };
}
