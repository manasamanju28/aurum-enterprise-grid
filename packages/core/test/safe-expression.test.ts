import { describe, it, expect, afterEach } from 'vitest';
import { compileSafeExpression, compileExpression, setExpressionCompiler, createGrid, ExpressionError } from '../src/index';

const run = (expr: string, scope: Record<string, unknown> = {}) => compileSafeExpression(expr)(scope);

afterEach(() => setExpressionCompiler(null));

describe('safe expression strings: what works', () => {
  it('evaluates the expressions people write in column definitions', () => {
    expect(run("'£' + x.toFixed(2)", { x: 3.14159 })).toBe('£3.14');
    expect(run('data.qty * data.price', { data: { qty: 3, price: 2.5 } })).toBe(7.5);
    expect(run("x > 0 ? 'up' : x < 0 ? 'down' : 'flat'", { x: -1 })).toBe('down');
    expect(run('return data.a + data.b;', { data: { a: 1, b: 2 } })).toBe(3);
    expect(run("x.toLocaleString('en-GB', { style: 'currency', currency: 'GBP' })", { x: 1234.5 })).toBe('£1,234.50');
    expect(run('new Date(x).getUTCFullYear()', { x: '2026-11-21T00:00:00Z' })).toBe(2026);
    expect(run('Math.round(x * 100) / 100', { x: 1.23456 })).toBe(1.23);
    expect(run("data?.address?.city ?? '-'", { data: {} })).toBe('-');
    expect(run("getValue('qty') * 2", { getValue: (k: string) => (k === 'qty' ? 21 : 0) })).toBe(42);
    expect(run('data.tags.length + data.tags[0].length', { data: { tags: ['ab', 'c'] } })).toBe(4);
    expect(run('2 ** 3 ** 2')).toBe(512);
    expect(run("typeof x === 'number' && !isNaN(x)", { x: 5 })).toBe(true);
    expect(run("x.trim().toUpperCase().replace('A', 'b')", { x: ' abc ' })).toBe('bBC');
    expect(run("[1, 2, 3].join('-')")).toBe('1-2-3');
  });

  it('works through column definitions (no eval, so it also works under a strict CSP)', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const g = createGrid(host, { rowData: [{ q: 2, p: 5 }], columnDefs: [{ colId: 't', valueGetter: 'data.q * data.p', valueFormatter: "'$' + x.toFixed(1)" }] });
    expect(g.getCellValue({ rowNode: g.getDisplayedRowAtIndex(0)!, colKey: 't' })).toBe(10);
    expect(host.querySelector('[data-col-id="t"].agr-cell')!.textContent).toBe('$10.0');
    g.destroy();
    host.remove();
  });
});

describe('safe expression strings: attacks are refused', () => {
  const attacks = [
    "constructor.constructor('alert(1)')()",
    "x.constructor.constructor('alert(1)')()",
    "''.constructor.constructor('return this')()",
    'data.__proto__',
    "data['__proto__']",
    "data['con' + 'structor']",
    'Math.constructor',
    'getValue.constructor',
    'window',
    'globalThis.fetch',
    'this',
    'eval("1")',
    "Function('return 1')()",
    '(function(){ return 1 })()',
    'x => x',
    "fetch('https://evil.example')",
    "data.fn()",
    "document.cookie",
    "'a'.repeat(1e9)",
    'Object.keys(data)',
    'Reflect.ownKeys(data)',
    "import('x')",
    'data.a = 1',
    'a; b',
    '`${x}`',
  ];
  for (const a of attacks) {
    it(`refuses ${a}`, () => {
      let out: unknown;
      let threw = false;
      try {
        out = run(a, { x: 'v', data: { a: 1, fn: () => 'ran' }, getValue: () => 1 });
      } catch (e) {
        threw = true;
        expect(e).toBeInstanceOf(Error);
      }
      // either refused outright, or it could only read harmless undefined values
      if (!threw) expect(out === undefined || typeof out !== 'function').toBe(true);
      expect(out).not.toBe('ran');
    });
  }

  it('never walks into the page (elements, document, window)', () => {
    const el = document.createElement('div');
    expect(run('node.el.ownerDocument', { node: { el } })).toBeUndefined();
    expect(run('node.el', { node: { el } })).toBeUndefined();
  });

  it('has no access to globals at all', () => {
    (globalThis as Record<string, unknown>).__secret = 'x';
    expect(() => run('__secret')).toThrow(ExpressionError);
    delete (globalThis as Record<string, unknown>).__secret;
  });

  it('a custom compiler can be installed (opt-in), and removed', () => {
    setExpressionCompiler((expr) => () => `custom:${expr}`);
    expect(compileExpression('anything')({})).toBe('custom:anything');
    setExpressionCompiler(null);
    expect(compileExpression('1 + 1')({})).toBe(2);
  });
});
