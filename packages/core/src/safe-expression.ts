/**
 * A safe evaluator for expression strings (valueGetter: "data.qty * data.price", valueFormatter:
 * "'£' + x.toFixed(2)" and so on). It never uses eval or new Function, so expressions work under a strict
 * Content-Security-Policy, and an expression can only read the values it is given: it can't reach
 * window, document, the network, prototypes or constructors.
 *
 * Supported: numbers, strings, true / false / null / undefined, object and array literals; the variables
 * the grid passes (x, value, data, node, colDef, …); property access (a.b, a[b], a?.b); calls to the
 * functions passed in (getValue) and to an allow-list of methods (toFixed, toUpperCase, slice,
 * toLocaleString, includes, getFullYear, …) and helpers (Math.*, Number, String, Boolean, parseInt,
 * parseFloat, isNaN, isFinite, new Date(…)); + - * / % **, comparisons, && || ??, ! typeof, ?: and a
 * leading `return … ;`.
 */

type Node =
  | { t: 'lit'; v: unknown }
  | { t: 'id'; name: string }
  | { t: 'mem'; obj: Node; prop: Node; computed: boolean; optional: boolean }
  | { t: 'call'; callee: Node; args: Node[]; optional: boolean }
  | { t: 'new'; callee: string; args: Node[] }
  | { t: 'un'; op: string; arg: Node }
  | { t: 'bin'; op: string; l: Node; r: Node }
  | { t: 'cond'; test: Node; a: Node; b: Node }
  | { t: 'arr'; items: Node[] }
  | { t: 'obj'; props: Array<[string, Node]> };

export class ExpressionError extends Error {}

const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', 'caller', 'callee', 'arguments']);

/** Methods an expression may call on strings, numbers, dates and arrays (read-only ones). */
const METHODS = new Set([
  'toFixed', 'toPrecision', 'toExponential', 'toLocaleString', 'toString', 'valueOf',
  'toUpperCase', 'toLowerCase', 'toLocaleUpperCase', 'toLocaleLowerCase', 'trim', 'trimStart', 'trimEnd',
  'slice', 'substring', 'substr', 'padStart', 'padEnd', 'includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf',
  'charAt', 'charCodeAt', 'at', 'concat', 'split', 'join', 'repeat', 'replace', 'replaceAll', 'localeCompare', 'normalize',
  'getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds', 'getTime',
  'getUTCFullYear', 'getUTCMonth', 'getUTCDate', 'getUTCDay', 'getUTCHours', 'getUTCMinutes', 'getTimezoneOffset',
  'toISOString', 'toDateString', 'toTimeString', 'toLocaleDateString', 'toLocaleTimeString', 'toUTCString', 'toJSON',
]);

const SAFE_MATH: Record<string, unknown> = Object.freeze(Object.fromEntries(
  ['abs', 'ceil', 'floor', 'round', 'trunc', 'sign', 'min', 'max', 'pow', 'sqrt', 'cbrt', 'exp', 'log', 'log10', 'log2', 'sin', 'cos', 'tan', 'atan', 'atan2', 'hypot']
    .map((k) => [k, (Math as unknown as Record<string, unknown>)[k]]).concat([['PI', Math.PI], ['E', Math.E]]),
));
const GLOBALS: Record<string, unknown> = Object.freeze({
  Math: SAFE_MATH,
  Number: (v: unknown) => Number(v),
  String: (v: unknown) => String(v),
  Boolean: (v: unknown) => Boolean(v),
  parseInt: (v: unknown, r?: number) => parseInt(String(v), r),
  parseFloat: (v: unknown) => parseFloat(String(v)),
  isNaN: (v: unknown) => Number.isNaN(Number(v)),
  isFinite: (v: unknown) => Number.isFinite(Number(v)),
  NaN,
  Infinity,
});
const ALLOWED_FUNCS = new Set<unknown>([...Object.values(SAFE_MATH), ...Object.values(GLOBALS)].filter((f) => typeof f === 'function'));

/* ---------------- tokenizer ---------------- */

type Tok = { k: 'num' | 'str' | 'id' | 'op' | 'end'; v: string };
const OPS = ['?.', '??', '===', '!==', '**', '==', '!=', '<=', '>=', '&&', '||', '(', ')', '[', ']', '{', '}', '.', ',', ':', '?', '+', '-', '*', '/', '%', '<', '>', '!', ';'];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(src.slice(i))!;
      out.push({ k: 'num', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') {
          const n = src[j + 1];
          s += n === 'n' ? '\n' : n === 't' ? '\t' : n === 'r' ? '\r' : n ?? '';
          j += 2;
        } else {
          if (c === '`' && src[j] === '$' && src[j + 1] === '{') throw new ExpressionError('Template literals with ${…} are not supported in expression strings; use +');
          s += src[j++];
        }
      }
      if (j >= src.length) throw new ExpressionError('Unterminated string');
      out.push({ k: 'str', v: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))!;
      out.push({ k: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op || (op === '?.' && /[0-9]/.test(src[i + 2] ?? ''))) {
      if (op === '?.') {
        out.push({ k: 'op', v: '?' });
        i++;
        continue;
      }
      throw new ExpressionError(`Unexpected "${c}" in expression`);
    }
    out.push({ k: 'op', v: op });
    i += op.length;
  }
  out.push({ k: 'end', v: '' });
  return out;
}

/* ---------------- parser (precedence climbing) ---------------- */

const BIN: Record<string, number> = { '??': 1, '||': 2, '&&': 3, '==': 7, '!=': 7, '===': 7, '!==': 7, '<': 8, '>': 8, '<=': 8, '>=': 8, '+': 10, '-': 10, '*': 11, '/': 11, '%': 11, '**': 12 };

function parse(src: string): Node {
  let text = src.trim();
  // `return a + b;` (single statement) is accepted
  const ret = /^return\b([\s\S]*?);?\s*$/.exec(text);
  if (ret) text = ret[1];
  const toks = tokenize(text);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const isOp = (v: string) => peek().k === 'op' && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Expected "${v}"`);
    next();
  };

  const primary = (): Node => {
    const t = next();
    if (t.k === 'num') return { t: 'lit', v: Number(t.v) };
    if (t.k === 'str') return { t: 'lit', v: t.v };
    if (t.k === 'id') {
      if (t.v === 'true') return { t: 'lit', v: true };
      if (t.v === 'false') return { t: 'lit', v: false };
      if (t.v === 'null') return { t: 'lit', v: null };
      if (t.v === 'undefined') return { t: 'lit', v: undefined };
      if (t.v === 'new') {
        const c = next();
        if (c.k !== 'id' || c.v !== 'Date') throw new ExpressionError('Only "new Date(…)" is allowed');
        expect('(');
        return { t: 'new', callee: 'Date', args: args() };
      }
      if (['function', 'class', 'this', 'import', 'eval', 'window', 'globalThis', 'self', 'document', 'Function', 'Reflect', 'Proxy', 'Object', 'Symbol'].includes(t.v)) {
        throw new ExpressionError(`"${t.v}" can't be used in an expression string`);
      }
      return { t: 'id', name: t.v };
    }
    if (t.k === 'op' && t.v === '(') {
      const e = expr();
      expect(')');
      return e;
    }
    if (t.k === 'op' && t.v === '[') {
      const items: Node[] = [];
      while (!isOp(']')) {
        items.push(expr());
        if (!isOp(']')) expect(',');
      }
      next();
      return { t: 'arr', items };
    }
    if (t.k === 'op' && t.v === '{') {
      const props: Array<[string, Node]> = [];
      while (!isOp('}')) {
        const k = next();
        if (k.k !== 'id' && k.k !== 'str' && k.k !== 'num') throw new ExpressionError('Bad object key');
        if (FORBIDDEN.has(k.v)) throw new ExpressionError(`"${k.v}" can't be used in an expression string`);
        expect(':');
        props.push([k.v, expr()]);
        if (!isOp('}')) expect(',');
      }
      next();
      return { t: 'obj', props };
    }
    throw new ExpressionError(t.k === 'end' ? 'Unexpected end of expression' : `Unexpected "${t.v}"`);
  };
  const args = (): Node[] => {
    const out: Node[] = [];
    while (!isOp(')')) {
      out.push(expr());
      if (!isOp(')')) expect(',');
    }
    next();
    return out;
  };
  const postfix = (): Node => {
    let n = primary();
    for (;;) {
      if (isOp('.') || isOp('?.')) {
        const optional = next().v === '?.';
        if (optional && isOp('(')) {
          next();
          n = { t: 'call', callee: n, args: args(), optional: true };
          continue;
        }
        if (optional && isOp('[')) {
          next();
          const prop = expr();
          expect(']');
          n = { t: 'mem', obj: n, prop, computed: true, optional: true };
          continue;
        }
        const id = next();
        if (id.k !== 'id') throw new ExpressionError('Expected a property name');
        n = { t: 'mem', obj: n, prop: { t: 'lit', v: id.v }, computed: false, optional };
      } else if (isOp('[')) {
        next();
        const prop = expr();
        expect(']');
        n = { t: 'mem', obj: n, prop, computed: true, optional: false };
      } else if (isOp('(')) {
        next();
        n = { t: 'call', callee: n, args: args(), optional: false };
      } else return n;
    }
  };
  const unary = (): Node => {
    if (isOp('!') || isOp('-') || isOp('+')) {
      const op = next().v;
      return { t: 'un', op, arg: unary() };
    }
    if (peek().k === 'id' && peek().v === 'typeof') {
      next();
      return { t: 'un', op: 'typeof', arg: unary() };
    }
    return postfix();
  };
  const binary = (min: number): Node => {
    let l = unary();
    for (;;) {
      const t = peek();
      const prec = t.k === 'op' ? BIN[t.v] : undefined;
      if (prec === undefined || prec < min) return l;
      next();
      // ** is right-associative
      const r = binary(t.v === '**' ? prec : prec + 1);
      l = { t: 'bin', op: t.v, l, r };
    }
  };
  const expr = (): Node => {
    const test = binary(1);
    if (isOp('?')) {
      next();
      const a = expr();
      expect(':');
      const b = expr();
      return { t: 'cond', test, a, b };
    }
    return test;
  };
  const root = expr();
  if (isOp(';')) next();
  if (peek().k !== 'end') throw new ExpressionError(`Unexpected "${peek().v}": only a single expression is supported (use a function for statements)`);
  return root;
}

/* ---------------- evaluator ---------------- */

function propName(v: unknown): string {
  const k = typeof v === 'symbol' ? '' : String(v);
  if (FORBIDDEN.has(k)) throw new ExpressionError(`"${k}" can't be read in an expression string`);
  return k;
}

const isHostObject = (v: unknown) =>
  (v != null && v === globalThis) || (typeof Node !== 'undefined' && v instanceof Node) || (typeof Window !== 'undefined' && v instanceof Window) || (typeof Location !== 'undefined' && v instanceof Location) || (typeof Storage !== 'undefined' && v instanceof Storage);

function readProp(obj: unknown, key: string): unknown {
  const v = readProp0(obj, key);
  // expressions never walk into the page (elements, document, window)
  return isHostObject(v) ? undefined : v;
}

function readProp0(obj: unknown, key: string): unknown {
  if (obj == null || isHostObject(obj)) return undefined;
  if (typeof obj === 'string' || Array.isArray(obj)) {
    if (key === 'length') return (obj as { length: number }).length;
    if (/^\d+$/.test(key)) return (obj as unknown as Record<string, unknown>)[key];
  }
  if (typeof obj === 'function') return undefined; // no reaching into functions
  if (typeof obj === 'object' || typeof obj === 'string' || typeof obj === 'number') {
    // own data properties, plus allow-listed methods (resolved at call time)
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const d = Object.getOwnPropertyDescriptor(obj, key);
      if (d && 'value' in d) return d.value;
      // getters on plain data (e.g. class instances) are read normally
      return (obj as Record<string, unknown>)[key];
    }
    // non-own: inherited getters of class instances (e.g. RowNode / Column / Date) are allowed if not functions
    const v = (obj as Record<string, unknown>)[key];
    return typeof v === 'function' ? undefined : v;
  }
  return undefined;
}

function evaluate(n: Node, scope: Record<string, unknown>): unknown {
  switch (n.t) {
    case 'lit': return n.v;
    case 'id': {
      if (Object.prototype.hasOwnProperty.call(scope, n.name)) return scope[n.name];
      if (Object.prototype.hasOwnProperty.call(GLOBALS, n.name)) return GLOBALS[n.name];
      throw new ExpressionError(`Unknown name "${n.name}" in expression`);
    }
    case 'mem': {
      const obj = evaluate(n.obj, scope);
      if (obj == null) {
        if (n.optional) return undefined;
        return undefined; // reading through null gives undefined rather than an exception (grid friendly)
      }
      return readProp(obj, propName(n.computed ? evaluate(n.prop, scope) : (n.prop as { v: string }).v));
    }
    case 'call': {
      if (n.callee.t === 'mem') {
        const obj = evaluate(n.callee.obj, scope);
        if (obj == null) return undefined;
        const name = propName(n.callee.computed ? evaluate(n.callee.prop, scope) : (n.callee.prop as { v: string }).v);
        const args = n.args.map((a) => evaluate(a, scope));
        if (obj === SAFE_MATH) {
          const f = SAFE_MATH[name];
          if (typeof f !== 'function') throw new ExpressionError(`Math.${name} is not available`);
          return (f as (...a: unknown[]) => unknown)(...args);
        }
        const ok = (typeof obj === 'string' || typeof obj === 'number' || typeof obj === 'boolean' || obj instanceof Date || Array.isArray(obj)) && METHODS.has(name);
        if (!ok) throw new ExpressionError(`Calling "${name}" is not allowed in an expression string`);
        // replace with a function argument would run code: only string / RegExp-free patterns
        if ((name === 'replace' || name === 'replaceAll') && typeof args[1] === 'function') throw new ExpressionError('replace with a function is not allowed');
        // no huge strings from one expression
        if ((name === 'repeat' && Number(args[0]) > 10_000) || ((name === 'padStart' || name === 'padEnd') && Number(args[0]) > 10_000)) throw new ExpressionError(`${name} is limited to 10,000 characters`);
        const m = (Object(obj) as Record<string, unknown>)[name];
        if (typeof m !== 'function') throw new ExpressionError(`"${name}" is not a method of this value`);
        return (m as (...a: unknown[]) => unknown).apply(obj, args);
      }
      const f = evaluate(n.callee, scope);
      if (f == null && n.optional) return undefined;
      // functions passed in by the grid (getValue) and the safe helpers only
      const passed = Object.values(scope).includes(f);
      if (typeof f !== 'function' || !(passed || ALLOWED_FUNCS.has(f))) throw new ExpressionError('Only allowed functions can be called in an expression string');
      return (f as (...a: unknown[]) => unknown)(...n.args.map((a) => evaluate(a, scope)));
    }
    case 'new': {
      const a = n.args.map((x) => evaluate(x, scope)) as unknown as [number];
      return new Date(...a);
    }
    case 'un': {
      if (n.op === 'typeof') {
        const v = n.arg.t === 'id' && !(n.arg.name in scope) && !(n.arg.name in GLOBALS) ? undefined : evaluate(n.arg, scope);
        return typeof v;
      }
      const v = evaluate(n.arg, scope);
      return n.op === '!' ? !v : n.op === '-' ? -(v as number) : +(v as number);
    }
    case 'bin': {
      if (n.op === '&&') return evaluate(n.l, scope) && evaluate(n.r, scope);
      if (n.op === '||') return evaluate(n.l, scope) || evaluate(n.r, scope);
      if (n.op === '??') return evaluate(n.l, scope) ?? evaluate(n.r, scope);
      const a = evaluate(n.l, scope) as never;
      const b = evaluate(n.r, scope) as never;
      switch (n.op) {
        case '+': return (a as number) + (b as number);
        case '-': return a - b;
        case '*': return a * b;
        case '/': return a / b;
        case '%': return a % b;
        case '**': return (a as number) ** (b as number);
        case '==': return a == b;
        case '!=': return a != b;
        case '===': return a === b;
        case '!==': return a !== b;
        case '<': return a < b;
        case '>': return a > b;
        case '<=': return a <= b;
        case '>=': return a >= b;
      }
      throw new ExpressionError(`Unknown operator ${n.op}`);
    }
    case 'cond': return evaluate(n.test, scope) ? evaluate(n.a, scope) : evaluate(n.b, scope);
    case 'arr': return n.items.map((x) => evaluate(x, scope));
    case 'obj': {
      const o: Record<string, unknown> = Object.create(null);
      for (const [k, v] of n.props) o[k] = evaluate(v, scope);
      return o;
    }
  }
}

/** Compile an expression string to a function of its variables. Throws ExpressionError for unsupported syntax. */
export function compileSafeExpression(expr: string): (scope: Record<string, unknown>) => unknown {
  const ast = parse(expr);
  return (scope) => evaluate(ast, scope);
}
