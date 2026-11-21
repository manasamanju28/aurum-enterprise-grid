// Table-driven checks that pin every operator, lexer rule and guard in the safe expression evaluator
// (found by mutation testing: many of these could change without a failing test).
import { describe, it, expect } from 'vitest';
import { compileSafeExpression, ExpressionError } from '../src/safe-expression';

const run = (expr: string, scope: Record<string, unknown> = {}) => compileSafeExpression(expr)(scope);
const bad = (expr: string, scope: Record<string, unknown> = {}, msg?: RegExp) => {
  let err: unknown;
  try {
    compileSafeExpression(expr)(scope);
  } catch (e) {
    err = e;
  }
  expect(err, expr).toBeInstanceOf(ExpressionError);
  if (msg) expect((err as Error).message).toMatch(msg);
};

describe('binary operators', () => {
  it.each([
    ['7 - 2', 5], ['2 - 7', -5], ['7 % 3', 1], ['-7 % 3', -1], ['6 / 4', 1.5], ['3 * 4', 12], ['2 ** 10', 1024],
    ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['10 - 4 - 3', 3], ['100 / 10 / 5', 2], ['2 * 3 % 4', 2],
    ["'1' == 1", true], ["'1' != 1", false], ["'2' != 1", true], ["'1' === 1", false], ['1 === 1', true],
    ["'1' !== 1", true], ['1 !== 1', false], ['null == undefined', true], ['null === undefined', false],
    ['1 < 2', true], ['2 < 1', false], ['2 < 2', false], ['2 > 1', true], ['1 > 2', false], ['2 > 2', false],
    ['2 <= 2', true], ['3 <= 2', false], ['1 <= 2', true], ['2 >= 2', true], ['1 >= 2', false], ['3 >= 2', true],
    ['1 + 2 < 4', true], ['1 < 2 === true', true], ['1 == 1 && 2 > 1', true],
    ['0 && 5', 0], ['3 && 5', 5], ['0 || 5', 5], ['3 || 5', 3], ['null ?? 4', 4], ['0 ?? 4', 0],
    ['false || 0 || null', null], ['1 && 0 || 9', 9], ['1 || 0 && 0', 1],
  ])('%s → %j', (expr, want) => {
    expect(run(expr)).toBe(want);
  });
  it('&& and || short-circuit: the right side is not evaluated', () => {
    expect(run('false && nope()')).toBe(false);
    expect(run('true || nope()')).toBe(true);
    expect(run('1 ?? nope()')).toBe(1);
    bad('true && nope()');
    bad('false || nope()');
  });
  it('** is right-associative, others left', () => {
    expect(run('2 ** 3 ** 2')).toBe(512);
    expect(run('(2 ** 3) ** 2')).toBe(64);
    expect(run('8 - 2 - 1')).toBe(5);
  });
});

describe('unary operators and typeof', () => {
  it.each([['!0', true], ['!1', false], ['-x', -5], ['+s', 3], ['- -x', 5], ['!!x', true], ['-(2 + 3)', -5]])('%s', (expr, want) => {
    expect(run(expr, { x: 5, s: '3' })).toBe(want);
  });
  it('typeof of a missing name is "undefined" instead of an error; of known names their type', () => {
    expect(run('typeof missing')).toBe('undefined');
    expect(run('typeof x', { x: 1 })).toBe('number');
    expect(run('typeof x', { x: undefined })).toBe('undefined');
    expect(run('typeof Math')).toBe('object');
    expect(run('typeof Number')).toBe('function');
    expect(run("typeof x === 'string'", { x: 'a' })).toBe(true);
    expect(run('typeof data.a', { data: { a: true } })).toBe('boolean');
    bad('missing');
  });
});

describe('literals and the lexer', () => {
  it.each([
    ['0x1F', 31], ['0XfF', 255], ['1.5', 1.5], ['.5', 0.5], ['5.', 5], ['1e3', 1000], ['1E-2', 0.01], ['2.5e+1', 25], ['007', 7],
    ['true', true], ['false', false], ['null', null], ['undefined', undefined],
  ])('%s', (expr, want) => {
    expect(run(expr)).toBe(want);
  });
  it('strings: all three quote kinds and escapes', () => {
    expect(run(`'a' + "b" + \`c\``)).toBe('abc');
    expect(run(String.raw`'a\nb\tc\rd'`)).toBe('a\nb\tc\rd');
    expect(run(String.raw`'it\'s' + "\"q\""`)).toBe(`it's"q"`);
    expect(run(String.raw`'back\\slash'`)).toBe('back\\slash');
    expect(run(String.raw`'\x'`)).toBe('x');
    expect(run('`$5 and {x}`')).toBe('$5 and {x}');
    expect(run(`"it's"`)).toBe("it's");
  });
  it('rejects template substitutions and unterminated strings', () => {
    bad('`a${x}`', { x: 1 }, /Template/);
    bad("'abc", {}, /Unterminated/);
    bad('"abc\\"', {}, /Unterminated/);
  });
  it('object and array literals, including string and number keys', () => {
    expect(run("({ a: 1, 'b c': 2, 3: x }).a + ({ 'b c': 2 })['b c']", { x: 0 })).toBe(3);
    expect(run('({ 3: 9 })[3]')).toBe(9);
    expect(run('[1, x, 3][1]', { x: 7 })).toBe(7);
    expect(run('[].length')).toBe(0);
    expect(run('({}).a')).toBeUndefined();
    expect(run('[1, 2,].length')).toBe(2);
    bad('({ [x]: 1 })', { x: 'a' }, /Bad object key/);
    bad("({ __proto__: 1 })", {}, /__proto__/);
    bad("({ 'constructor': 1 })", {}, /constructor/);
  });
  it('a leading return and trailing semicolon are accepted, nothing after', () => {
    expect(run('return 1;')).toBe(1);
    expect(run('  return   2  ')).toBe(2);
    expect(run('3;')).toBe(3);
    expect(run('returned', { returned: 4 })).toBe(4);
    bad('1; 2', {}, /single expression/);
    bad('1 2', {}, /single expression/);
  });
  it('optional chaining forms and the ?. vs ?.5 ambiguity', () => {
    expect(run('a?.b', { a: null })).toBeUndefined();
    expect(run('a?.b', { a: { b: 2 } })).toBe(2);
    expect(run("a?.['b']", { a: { b: 3 } })).toBe(3);
    expect(run("a?.['b']", { a: undefined })).toBeUndefined();
    expect(run('f?.(1)', { f: undefined })).toBeUndefined();
    expect(run('f?.(1)', { f: (v: number) => v + 1 })).toBe(2);
    expect(run('x?.5:1', { x: true })).toBe(0.5);
    expect(run('x?.5:1', { x: false })).toBe(1);
    expect(run('a.b.c', { a: {} })).toBeUndefined();
    bad('a?.1', { a: {} });
  });
  it('parse errors name what went wrong', () => {
    bad('', {}, /end of expression/);
    bad('1 +', {}, /end of expression/);
    bad(')', {}, /Unexpected "\)"/);
    bad('(1', {}, /Expected "\)"/);
    bad('a.(b)', { a: {}, b: 1 }, /property name/);
    bad('new Foo()', {}, /new Date/);
    bad('new x.y()', { x: {} }, /new Date/);
  });
});

describe('guards', () => {
  it.each(['function', 'class', 'this', 'import', 'eval', 'window', 'globalThis', 'self', 'document', 'Function', 'Reflect'])('reserved name %s is refused', (name) => {
    bad(name, { [name]: 1 });
  });
  it.each(['__proto__', 'prototype', 'constructor', 'caller', 'callee', 'arguments', '__defineGetter__', '__lookupSetter__'])('property %s is refused, dotted and computed', (p) => {
    bad(`a.${p}`, { a: {} });
    bad(`a['${p}']`, { a: {} });
  });
  it('functions are opaque: no properties, cannot be called unless passed in or allow-listed', () => {
    expect(run('f.name', { f() {} })).toBeUndefined();
    expect(run('f.length', { f: (a: number) => a })).toBeUndefined();
    bad('data.fn()', { data: { fn: () => 1 } }, /not allowed/);
    bad('g()', { data: { g: () => 1 }, g: undefined }, /Only allowed functions/);
    expect(run('Number(s) + parseInt(t, 16) + parseFloat(u)', { s: '1', t: 'ff', u: '0.5' })).toBe(256.5);
    expect(run("String(1) + Boolean('') + isNaN('x') + isFinite('2')")).toBe('1falsetruetrue');
    expect(run('Math.max(1, 3) + Math.PI * 0 + Math.E * 0 + Math.abs(-2)')).toBe(5);
    bad('Math.random2()', {}, /Math.random2 is not available/);
  });
  it('methods: only on primitives, dates and arrays, and only allow-listed ones', () => {
    expect(run("'ab'.toUpperCase()")).toBe('AB');
    expect(run('(1.005).toFixed(1)')).toBe('1.0');
    expect(run('true.toString()')).toBe('true');
    expect(run("[1,2].join('-')")).toBe('1-2');
    expect(run('new Date(0).getTime()')).toBe(0);
    expect(run("s?.trim()", { s: null })).toBeUndefined();
    expect(run('s.trim()', { s: undefined })).toBeUndefined();
    bad("({ a: 1 }).toString()", {}, /not allowed/);
    bad("'a'.big()", {}, /not allowed/);
    bad('[1].map(x)', { x: 1 }, /not allowed/);
    expect(run("'abc'.at.call()")).toBeUndefined();
    bad('(5).trim()', {}, /not a method/);
  });
  it('replace with a function and huge repeat/pad are refused, exact limit allowed', () => {
    bad("'a'.replace('a', f)", { f: () => 'b' }, /function/);
    bad("'a'.replaceAll('a', f)", { f: () => 'b' }, /function/);
    expect(run("'aa'.replace('a', 'b')")).toBe('ba');
    expect(run("'aa'.replaceAll('a', 'b')")).toBe('bb');
    expect(run("'a'.repeat(10000).length")).toBe(10000);
    bad("'a'.repeat(10001)", {}, /repeat is limited/);
    expect(run("'a'.padStart(10000).length")).toBe(10000);
    bad("'a'.padStart(10001)", {}, /padStart is limited/);
    expect(run("'a'.padEnd(10000).length")).toBe(10000);
    bad("'a'.padEnd(10001)", {}, /padEnd is limited/);
  });
  it('property reads: strings, arrays, own data, getters, inherited non-functions', () => {
    expect(run('s.length + s[1]', { s: 'abc' })).toBe('3b');
    expect(run('a[0] + a.length', { a: [5, 6] })).toBe(7);
    expect(run("s['x']", { s: 'abc' })).toBeUndefined();
    expect(run('s.toUpperCase', { s: 'abc' })).toBeUndefined();
    expect(run('a.map', { a: [] })).toBeUndefined();
    expect(run('o.v', { o: { v: 0 } })).toBe(0);
    expect(run('o.g', { o: { get g() { return 7; } } })).toBe(7);
    class P { get area() { return 12; } method() { return 1; } }
    expect(run('p.area', { p: new P() })).toBe(12);
    expect(run('p.method', { p: new P() })).toBeUndefined();
    expect(run('n.x', { n: 5 })).toBeUndefined();
    expect(run('b.x', { b: true })).toBeUndefined();
    expect(run('o[k]', { o: { 1: 'one' }, k: 1 })).toBe('one');
  });
  it('page objects are never reachable', () => {
    const el = document.createElement('div');
    expect(run('e', { e: el })).toBe(el);
    expect(run('e.parentNode', { e: el })).toBeUndefined();
    expect(run('d.el', { d: { el } })).toBeUndefined();
    expect(run('d.s', { d: { s: localStorage } })).toBeUndefined();
    expect(run('d.loc', { d: { loc: location } })).toBeUndefined();
    expect(run('d.w', { d: { w: window } })).toBeUndefined();
    expect(run('d.g', { d: { g: globalThis } })).toBeUndefined();
    expect(run('e.id', { e: el })).toBeUndefined();
  });
  it('new Date with arguments', () => {
    expect(run('new Date(2026, 0, 2).getDate()')).toBe(2);
    expect(run('new Date(x).getUTCMonth()', { x: Date.UTC(2026, 4, 1) })).toBe(4);
  });
});
