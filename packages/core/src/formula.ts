

/** Math.min / Math.max over a list of any length (spreading a long list overflows the call stack). */
function minOf(xs: Iterable<number>): number {
  let m = Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x < m) m = x;
  }
  return m;
}
function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x > m) m = x;
  }
  return m;
}
/**
 * Safe spreadsheet-style formula evaluation for calculated columns and cell formulas.
 * Supports numbers, strings, field references (incl. dotted paths), A1 cell references and ranges
 * (A1:B10, resolved by the grid), + - * / % ^ &, parentheses, comparisons (> < >= <= = <>), and the
 * functions listed in FORMULA_FUNCTIONS. No `eval`, no property access beyond data fields.
 */

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string } | { t: 'str'; v: string };

export class FormulaError extends Error {}

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.eE]/.test(src[j])) j++;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) throw new FormulaError(`Bad number at ${i}`);
      out.push({ t: 'num', v });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '[') {
      // AG Grid calculated-column reference: [colId]
      const j = src.indexOf(']', i + 1);
      if (j < 0) throw new FormulaError('Unterminated [reference]');
      out.push({ t: 'id', v: src.slice(i + 1, j).trim() });
      i = j + 1;
      continue;
    }
    if (c === '"') {
      const j = src.indexOf('"', i + 1);
      if (j < 0) throw new FormulaError('Unterminated string');
      out.push({ t: 'str', v: src.slice(i + 1, j) });
      i = j + 1;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '>=' || two === '<=' || two === '<>') {
      out.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/%^()<>=,:&'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new FormulaError(`Unexpected "${c}"`);
  }
  return out;
}

type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'ref'; v: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: string; args: Node[] }
  | { k: 'range'; a: string; b: string };

/** Every function a formula can call (the formula editor lists these). */
export const FORMULA_FUNCTIONS: Array<{ name: string; syntax: string; description: string }> = [
  { name: 'SUM', syntax: 'SUM(A1:A10, …)', description: 'Adds numbers' },
  { name: 'AVERAGE', syntax: 'AVERAGE(A1:A10, …)', description: 'Average of numbers' },
  { name: 'AVG', syntax: 'AVG(A1:A10, …)', description: 'Same as AVERAGE' },
  { name: 'COUNT', syntax: 'COUNT(A1:A10, …)', description: 'How many numbers' },
  { name: 'MIN', syntax: 'MIN(a, b, …)', description: 'Smallest number' },
  { name: 'MAX', syntax: 'MAX(a, b, …)', description: 'Largest number' },
  { name: 'ROUND', syntax: 'ROUND(x, digits)', description: 'Round to a number of decimals' },
  { name: 'ABS', syntax: 'ABS(x)', description: 'Absolute value' },
  { name: 'SQRT', syntax: 'SQRT(x)', description: 'Square root' },
  { name: 'IF', syntax: 'IF(test, then, else)', description: 'Choose a value' },
  { name: 'AND', syntax: 'AND(a, b, …)', description: 'True if all are true' },
  { name: 'OR', syntax: 'OR(a, b, …)', description: 'True if any is true' },
  { name: 'NOT', syntax: 'NOT(x)', description: 'Opposite of x' },
  { name: 'CONCAT', syntax: 'CONCAT(a, b, …)', description: 'Join text' },
  { name: 'LEN', syntax: 'LEN(text)', description: 'Length of text' },
  { name: 'UPPER', syntax: 'UPPER(text)', description: 'Text in capitals' },
  { name: 'LOWER', syntax: 'LOWER(text)', description: 'Text in lower case' },
  { name: 'IFERROR', syntax: 'IFERROR(x, fallback)', description: 'fallback when x is an error' },
];
const FUNCS = new Set(FORMULA_FUNCTIONS.map((f) => f.name));
/** Limits that keep a hostile formula from exhausting the call stack or memory. */
export const FORMULA_LIMITS = { maxLength: 4000, maxDepth: 64, cacheSize: 500 };

function parse(tokens: Tok[], custom?: Set<string>): Node {
  let p = 0;
  let depth = 0;
  const enter = () => {
    if (++depth > FORMULA_LIMITS.maxDepth) throw new FormulaError(`Formula is nested too deeply (limit ${FORMULA_LIMITS.maxDepth})`);
  };
  const peek = () => tokens[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new FormulaError(`Expected "${v}"`);
    p++;
  };
  const cmp = (): Node => {
    enter();
    let a = add();
    while (peek()?.t === 'op' && ['>', '<', '>=', '<=', '=', '<>'].includes(String(peek()!.v))) {
      const op = (tokens[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: add() };
    }
    depth--;
    return a;
  };
  const add = (): Node => {
    let a = mul();
    while (isOp('+') || isOp('-') || isOp('&')) {
      const op = (tokens[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: mul() };
    }
    return a;
  };
  const mul = (): Node => {
    let a = pow();
    while (isOp('*') || isOp('/') || isOp('%')) {
      const op = (tokens[p++] as { v: string }).v;
      a = { k: 'bin', op, a, b: pow() };
    }
    return a;
  };
  const pow = (): Node => {
    const a = unary();
    if (isOp('^')) {
      p++;
      enter();
      const b = pow();
      depth--;
      return { k: 'bin', op: '^', a, b };
    }
    return a;
  };
  const unary = (): Node => {
    if (isOp('-') || isOp('+')) {
      const neg = tokens[p++].v === '-';
      enter();
      const a = unary();
      depth--;
      return neg ? { k: 'un', op: '-', a } : a;
    }
    return atom();
  };
  const atom = (): Node => {
    const t = tokens[p++];
    if (!t) throw new FormulaError('Unexpected end of formula');
    if (t.t === 'num') return { k: 'num', v: t.v };
    if (t.t === 'str') return { k: 'str', v: t.v };
    if (t.t === 'op' && t.v === '(') {
      const e = cmp();
      expect(')');
      return e;
    }
    if (t.t === 'id') {
      if (isOp('(')) {
        const fn = t.v.toUpperCase();
        if (!FUNCS.has(fn) && !custom?.has(fn)) throw new FormulaError(`Unknown function ${t.v}`);
        p++;
        const args: Node[] = [];
        if (!isOp(')')) {
          args.push(cmp());
          while (isOp(',')) {
            p++;
            args.push(cmp());
          }
        }
        expect(')');
        return { k: 'call', fn, args };
      }
      if (t.v === '__proto__' || t.v.includes('__proto__') || t.v.includes('constructor') || t.v.includes('prototype')) {
        throw new FormulaError('Forbidden identifier');
      }
      if (isOp(':')) {
        // a range such as A1:B10
        p++;
        const end = tokens[p++];
        if (!end || end.t !== 'id') throw new FormulaError('Expected a cell after ":"');
        return { k: 'range', a: t.v, b: end.v };
      }
      return { k: 'ref', v: t.v };
    }
    throw new FormulaError(`Unexpected token`);
  };
  const root = cmp();
  if (p < tokens.length) throw new FormulaError('Unexpected trailing input');
  return root;
}

export type FormulaFn = (resolve: (ref: string) => unknown, resolveRange?: (from: string, to: string) => unknown[], meta?: { row?: unknown; column?: unknown }) => unknown;

/** A formula argument given to a custom function (AG Grid FormulaParam). */
export type FormulaParam =
  | { kind: 'value'; value: unknown }
  | ({ kind: 'range'; from: string; to: string } & Iterable<unknown>);

/** gridOptions.formulaFuncs: your formula functions by name (AG Grid FormulaFuncs). */
export type FormulaFuncs = Record<string, { func: (params: { row: unknown; column: unknown; args: Iterable<FormulaParam>; values: Iterable<unknown> }) => unknown }>;

/** A formula result that is an error, e.g. "#REF!" or "#DIV/0!" (shown as is in the cell). */
export function isFormulaError(v: unknown): v is string {
  return typeof v === 'string' && /^#[A-Z/0-9]+[!?]?$/.test(v);
}

const cache = new Map<string, FormulaFn>();
const customCaches = new WeakMap<object, Map<string, FormulaFn>>();

export function compileFormula(formula: string, funcs?: FormulaFuncs): FormulaFn {
  const src = formula.trim().replace(/^=/, '');
  const store = funcs ? customCaches.get(funcs) ?? (customCaches.set(funcs, new Map()), customCaches.get(funcs)!) : cache;
  const hit = store.get(src);
  if (hit) return hit;
  if (src.length > FORMULA_LIMITS.maxLength) throw new FormulaError(`Formula is too long (limit ${FORMULA_LIMITS.maxLength} characters)`);
  // custom function names are matched case-insensitively, like the built-in ones
  const custom = funcs ? new Map(Object.entries(funcs).map(([k, v]) => [k.toUpperCase(), v])) : null;
  const ast = parse(tokenize(src), custom ? new Set(custom.keys()) : undefined);
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : v == null || v === '' ? 0 : Number(v));
  const flat = (vals: unknown[]): unknown[] => vals.flatMap((v) => (Array.isArray(v) ? flat(v) : [v]));
  const nums = (vals: unknown[]): number[] => flat(vals).filter((v) => v != null && v !== '' && typeof v !== 'boolean' && !Number.isNaN(Number(v))).map(num);
  type R = { r: (ref: string) => unknown; rr?: (a: string, b: string) => unknown[]; meta?: { row?: unknown; column?: unknown } };
  const ev = (n: Node, ctx: R): unknown => {
    switch (n.k) {
      case 'num':
      case 'str':
        return n.v;
      case 'ref':
        return ctx.r(n.v);
      case 'range':
        if (!ctx.rr) throw new FormulaError('Ranges are only allowed in cell formulas');
        return ctx.rr(n.a, n.b);
      case 'un': {
        const a = ev(n.a, ctx);
        return isFormulaError(a) ? a : -num(a);
      }
      case 'bin': {
        const a = ev(n.a, ctx);
        const b = ev(n.b, ctx);
        if (n.op === '&') return `${a ?? ''}${b ?? ''}`;
        if (isFormulaError(a)) return a;
        if (isFormulaError(b)) return b;
        switch (n.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': return num(b) === 0 ? (ctx.rr ? '#DIV/0!' : null) : num(a) / num(b);
          case '%': return num(a) % num(b);
          case '^': return num(a) ** num(b);
          case '>': return num(a) > num(b);
          case '<': return num(a) < num(b);
          case '>=': return num(a) >= num(b);
          case '<=': return num(a) <= num(b);
          case '=': return a === b || num(a) === num(b);
          case '<>': return !(a === b || num(a) === num(b));
        }
        return null;
      }
      case 'call': {
        if (n.fn === 'IFERROR') {
          let v: unknown;
          try {
            v = ev(n.args[0], ctx);
          } catch {
            v = '#ERROR!';
          }
          return isFormulaError(v) || (typeof v === 'number' && !Number.isFinite(v)) ? ev(n.args[1], ctx) : v;
        }
        const own = custom?.get(n.fn);
        if (own && !FUNCS.has(n.fn)) {
          const params: FormulaParam[] = n.args.map((x) => {
            if (x.k === 'range') {
              const vals = ev(x, ctx) as unknown[];
              return { kind: 'range', from: x.a, to: x.b, [Symbol.iterator]: () => vals[Symbol.iterator]() } as FormulaParam;
            }
            return { kind: 'value', value: ev(x, ctx) };
          });
          const values = params.flatMap((pp) => (pp.kind === 'range' ? [...pp] : [pp.value]));
          return own.func({ row: ctx.meta?.row, column: ctx.meta?.column, args: params, values });
        }
        const args = n.args.map((x) => ev(x, ctx));
        switch (n.fn) {
          case 'SUM': return nums(args).reduce((x, y) => x + y, 0);
          case 'AVERAGE':
          case 'AVG': {
            const list = nums(args);
            return list.length ? list.reduce((x, y) => x + y, 0) / list.length : (ctx.rr ? '#DIV/0!' : null);
          }
          case 'COUNT': return nums(args).length;
          case 'AND': return flat(args).every(Boolean);
          case 'OR': return flat(args).some(Boolean);
          case 'NOT': return !args[0];
          case 'CONCAT': return flat(args).map((v) => (v == null ? '' : String(v))).join('');
          case 'LEN': return String(args[0] ?? '').length;
          case 'UPPER': return String(args[0] ?? '').toUpperCase();
          case 'LOWER': return String(args[0] ?? '').toLowerCase();
          case 'ROUND': {
            const d = args[1] == null ? 0 : num(args[1]);
            const f = 10 ** d;
            return Math.round(num(args[0]) * f) / f;
          }
          case 'ABS': return Math.abs(num(args[0]));
          case 'MIN': {
            const list = nums(args);
            return list.length ? minOf(list) : 0;
          }
          case 'MAX': {
            const list = nums(args);
            return list.length ? maxOf(list) : 0;
          }
          case 'SQRT': return Math.sqrt(num(args[0]));
          case 'IF': return args[0] ? args[1] : args[2];
        }
        return null;
      }
    }
  };
  const fn: FormulaFn = (resolve, resolveRange, meta) => ev(ast, { r: resolve, rr: resolveRange, meta });
  if (store.size >= FORMULA_LIMITS.cacheSize) store.clear();
  store.set(src, fn);
  return fn;
}

export function evaluateFormula(formula: string, resolve: (ref: string) => unknown, resolveRange?: (from: string, to: string) => unknown[]): unknown {
  return compileFormula(formula)(resolve, resolveRange);
}

/** Column letters as in a spreadsheet: 0 → A, 25 → Z, 26 → AA. */
export function columnLetter(index: number): string {
  let s = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** "B12" → { col: 1, row: 12 }, or null when it isn't an A1 reference. */
export function parseA1(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col: col - 1, row: Number(m[2]) };
}
