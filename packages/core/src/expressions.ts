/**
 * AG Grid-style expression strings for valueGetter / valueFormatter / valueParser /
 * valueSetter / filterValueGetter / headerValueGetter, e.g. "'£' + x.toFixed(2)".
 * Variables: x (= value), value, oldValue, newValue, data, node, colDef, column, api, ctx, getValue.
 */
const cache = new Map<string, (p: Record<string, unknown>) => unknown>();

const VARS = ['x', 'value', 'oldValue', 'newValue', 'data', 'node', 'colDef', 'column', 'columnGroup', 'api', 'ctx', 'getValue', 'location'];

export function compileExpression(expr: string): (p: Record<string, unknown>) => unknown {
  let fn = cache.get(expr);
  if (fn) return fn;
  const body = /\breturn\b/.test(expr) ? expr : `return (${expr});`;
  // AG Grid expression strings are code by design (as in AG Grid); avoid them under a strict CSP
  // eslint-disable-next-line no-new-func
  const raw = new Function(...VARS, body) as (...args: unknown[]) => unknown;
  fn = (p) => raw(...VARS.map((v) => (v === 'x' ? p.value : v === 'ctx' ? p.context : p[v])));
  cache.set(expr, fn);
  return fn;
}

/** A callback or an expression string as a callback (undefined stays undefined). */
export function callable<P, R>(f: ((params: P) => R) | string | undefined | null): ((params: P) => R) | undefined {
  if (f == null) return undefined;
  if (typeof f === 'function') return f;
  const c = compileExpression(f);
  return (params: P) => c(params as unknown as Record<string, unknown>) as R;
}

/** headerClass / toolPanelClass / cellClass: string, array or function → one string. */
export function classString<P>(v: string | string[] | ((p: P) => string | string[] | undefined) | undefined, params: P): string {
  const r = typeof v === 'function' ? v(params) : v;
  return Array.isArray(r) ? r.join(' ') : r ?? '';
}

/** A tooltip definition (text, true, or a function) → its text. */
export function tooltipText<P>(v: boolean | string | ((p: P) => string | null | undefined) | undefined, params: P, fallback: string): string | undefined {
  if (v == null || v === false) return undefined;
  if (v === true) return fallback;
  if (typeof v === 'function') return v(params) ?? undefined;
  return v;
}

/** True for an AG Grid expression (it uses data, node, ctx, getValue, …) rather than an Aurum field formula. */
export function isAgExpression(expr: string): boolean {
  return /\b(data|node|ctx|getValue|api|colDef|column|return)\b/.test(expr);
}
