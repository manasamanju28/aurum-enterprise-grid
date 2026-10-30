/**
 * Safe spreadsheet-style formula evaluation for calculated columns.
 * Supports numbers, field references (incl. dotted paths), + - * / % ^,
 * parentheses, comparisons (> < >= <= = <>), and the functions
 * ROUND, ABS, MIN, MAX, SQRT, IF. No `eval`, no property access beyond data fields.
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
    if ('+-*/%^()<>=,'.includes(c)) {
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
  | { k: 'call'; fn: string; args: Node[] };

const FUNCS = new Set(['ROUND', 'ABS', 'MIN', 'MAX', 'SQRT', 'IF']);
/** Limits that keep a hostile formula from exhausting the call stack or memory. */
export const FORMULA_LIMITS = { maxLength: 4000, maxDepth: 64, cacheSize: 500 };

function parse(tokens: Tok[]): Node {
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
    while (isOp('+') || isOp('-')) {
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
        if (!FUNCS.has(fn)) throw new FormulaError(`Unknown function ${t.v}`);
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
      return { k: 'ref', v: t.v };
    }
    throw new FormulaError(`Unexpected token`);
  };
  const root = cmp();
  if (p < tokens.length) throw new FormulaError('Unexpected trailing input');
  return root;
}

export type FormulaFn = (resolve: (ref: string) => unknown) => unknown;

const cache = new Map<string, FormulaFn>();

export function compileFormula(formula: string): FormulaFn {
  const src = formula.trim().replace(/^=/, '');
  const hit = cache.get(src);
  if (hit) return hit;
  if (src.length > FORMULA_LIMITS.maxLength) throw new FormulaError(`Formula is too long (limit ${FORMULA_LIMITS.maxLength} characters)`);
  const ast = parse(tokenize(src));
  const num = (v: unknown) => (typeof v === 'number' ? v : Number(v));
  const ev = (n: Node, r: (ref: string) => unknown): unknown => {
    switch (n.k) {
      case 'num':
      case 'str':
        return n.v;
      case 'ref':
        return r(n.v);
      case 'un':
        return -num(ev(n.a, r));
      case 'bin': {
        const a = ev(n.a, r);
        const b = ev(n.b, r);
        switch (n.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': return num(b) === 0 ? null : num(a) / num(b);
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
        const args = n.args.map((x) => ev(x, r));
        switch (n.fn) {
          case 'ROUND': {
            const d = args[1] == null ? 0 : num(args[1]);
            const f = 10 ** d;
            return Math.round(num(args[0]) * f) / f;
          }
          case 'ABS': return Math.abs(num(args[0]));
          case 'MIN': return Math.min(...args.map(num));
          case 'MAX': return Math.max(...args.map(num));
          case 'SQRT': return Math.sqrt(num(args[0]));
          case 'IF': return args[0] ? args[1] : args[2];
        }
        return null;
      }
    }
  };
  const fn: FormulaFn = (resolve) => ev(ast, resolve);
  if (cache.size >= FORMULA_LIMITS.cacheSize) cache.clear();
  cache.set(src, fn);
  return fn;
}

export function evaluateFormula(formula: string, resolve: (ref: string) => unknown): unknown {
  return compileFormula(formula)(resolve);
}
