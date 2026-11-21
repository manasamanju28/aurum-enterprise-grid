/**
 * AG Grid-style expression strings for valueGetter / valueFormatter / valueParser /
 * valueSetter / filterValueGetter / headerValueGetter, e.g. "'£' + x.toFixed(2)".
 * Variables: x (= value), value, oldValue, newValue, data, node, colDef, column, api, ctx, getValue.
 */
import { compileSafeExpression } from './safe-expression.js';

const cache = new Map<string, (p: Record<string, unknown>) => unknown>();

const VARS = ['x', 'value', 'oldValue', 'newValue', 'data', 'node', 'colDef', 'column', 'columnGroup', 'api', 'ctx', 'getValue', 'location'];

/**
 * Turns an expression string into a function of its variables. The default is the built-in safe
 * evaluator (no eval / new Function; works under a strict CSP; can only read the values it's given).
 * Apps that need full JavaScript in expression strings can install their own compiler, at their own risk.
 */
export type ExpressionCompiler = (expr: string, vars: readonly string[]) => (...args: unknown[]) => unknown;
let custom: ExpressionCompiler | null = null;
export function setExpressionCompiler(compiler: ExpressionCompiler | null): void {
  custom = compiler;
  cache.clear();
}

export function compileExpression(expr: string): (p: Record<string, unknown>) => unknown {
  let fn = cache.get(expr);
  if (fn) return fn;
  if (custom) {
    const raw = custom(expr, VARS);
    fn = (p) => raw(...VARS.map((v) => (v === 'x' ? p.value : v === 'ctx' ? p.context : p[v])));
  } else {
    const safe = compileSafeExpression(expr);
    fn = (p) => {
      const scope: Record<string, unknown> = Object.create(null);
      for (const v of VARS) scope[v] = v === 'x' ? p.value : v === 'ctx' ? p.context : p[v];
      return safe(scope);
    };
  }
  if (cache.size > 2000) cache.clear();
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
