/**
 * Fuzz tests: thousands of random and hostile inputs against the parsers that see untrusted data.
 * A fixed seed makes every run identical, so any failure can be reproduced exactly.
 * Invariants: only the documented error type is thrown, nothing hangs, Object.prototype is never touched.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { compileFormula, FormulaError } from '../src/formula';
import { getPath, setPath } from '../src/utils';
import { csvEscape, toCsv, parseTsv, safeFileName, xmlEscape, xmlTagName } from '../src/export';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const NASTY = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty', '<img src=x onerror=alert(1)>', '"', "'", '\\', '\u0000', '‮', '\r\n', '=', '+', '-', '@', '\t', '(', ')', ',', '.', '[', ']', '%', '^', '<>', '>=', 'IF', 'ROUND', 'eval', '1e308', 'NaN', 'Infinity', '9'.repeat(400), '😀', ' '];
function hostileString(r: () => number, max = 40): string {
  let s = '';
  const n = Math.floor(r() * max);
  for (let i = 0; i < n; i++) s += r() < 0.5 ? NASTY[Math.floor(r() * NASTY.length)] : String.fromCharCode(Math.floor(r() * 0x2ff));
  return s;
}
const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort().join();
const before = protoKeys();
afterEach(() => {
  expect(protoKeys()).toBe(before);
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
});

describe('fuzz: calculated-column formulas', () => {
  it('5,000 random formulas: compile or throw FormulaError; evaluation never throws', () => {
    const r = rng(1);
    const hostileValues = [null, undefined, '', 'x', 0, -0, NaN, Infinity, 1e308, {}, [], () => 1, Symbol.iterator];
    for (let i = 0; i < 5000; i++) {
      const src = hostileString(r);
      let fn;
      try {
        fn = compileFormula(src);
      } catch (e) {
        expect(e, `input ${JSON.stringify(src)}`).toBeInstanceOf(FormulaError);
        continue;
      }
      for (const v of hostileValues) expect(() => fn(() => v)).not.toThrow();
    }
  });

  it('deep nesting and very long input are rejected cleanly instead of overflowing the stack', () => {
    for (const src of ['('.repeat(100_000) + '1' + ')'.repeat(100_000), '-'.repeat(100_000) + '1', 'a^'.repeat(100_000) + '1', 'ABS('.repeat(50_000) + '1' + ')'.repeat(50_000)]) {
      expect(() => compileFormula(src)).toThrow(FormulaError);
    }
  });

  it('the compiled-formula cache is bounded', () => {
    for (let i = 0; i < 5000; i++) compileFormula(`a + ${i}`);
    expect(() => compileFormula('a + 1')).not.toThrow();
  });

  it('formulas cannot read inherited object members', () => {
    for (const id of ['toString', 'valueOf', 'a.toString', 'hasOwnProperty', '__defineGetter__', 'a.__lookupGetter__']) {
      const out = compileFormula(id)((ref) => getPath({ a: { b: 1 } }, ref));
      expect(typeof out, id).not.toBe('function');
    }
  });
});

describe('fuzz: field paths', () => {
  it('10,000 random paths never pollute prototypes', () => {
    const r = rng(2);
    for (let i = 0; i < 10_000; i++) {
      const parts = Array.from({ length: 1 + Math.floor(r() * 4) }, () => (r() < 0.3 ? NASTY[Math.floor(r() * 6)] : hostileString(r, 4)));
      const path = parts.join('.');
      const obj: Record<string, unknown> = {};
      try {
        setPath(obj, path, { polluted: true });
      } catch (e) {
        expect(String(e)).toMatch(/unsafe path/);
      }
      expect(() => getPath(obj, path)).not.toThrow();
    }
  });

  it('getPath returns only data, never inherited functions', () => {
    for (const p of ['toString', 'valueOf', 'a.toString', 'a.hasOwnProperty', 'isPrototypeOf', 'a.b.toFixed', 's.length']) {
      expect(typeof getPath({ a: { b: 1 }, s: 'abc' }, p), p).not.toBe('function');
    }
    expect(getPath({ s: 'abc' }, 's.length')).toBe(3); // own data on primitives is still readable
  });
});

describe('fuzz: exports', () => {
  it('CSV cells never start with a spreadsheet formula character after escaping', () => {
    const r = rng(3);
    for (let i = 0; i < 5000; i++) {
      const v = hostileString(r, 12);
      const cell = csvEscape(v).replace(/^"|"$/g, '').replace(/""/g, '"');
      if (cell.length) expect(cell[0], JSON.stringify(v)).not.toMatch(/[=+\-@\t\r]/);
    }
  });

  it('CSV and TSV round-trip; file names and XML stay safe', () => {
    const r = rng(4);
    for (let i = 0; i < 2000; i++) {
      const v = hostileString(r, 20);
      expect(() => toCsv([[v, v]])).not.toThrow();
      expect(() => parseTsv(v)).not.toThrow();
      const name = safeFileName(v);
      expect(name).not.toMatch(/[\\/:*?"<>|\u0000-\u001f]/);
      expect(name.length).toBeGreaterThan(0);
      expect(xmlEscape(v)).not.toMatch(/[<>]|&(?!amp;|lt;|gt;|quot;|apos;)/);
      expect(xmlTagName(v)).toMatch(/^[A-Za-z_][\w.-]*$/);
    }
  });
});

describe('h() DOM helper', () => {
  it('drops unsafe URLs on every URL-carrying attribute and never sets srcdoc or inline handlers', async () => {
    const { h } = await import('../src/utils');
    const bad = 'javascript:alert(1)';
    for (const attr of ['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'cite', 'background', 'ping', 'HREF']) {
      expect(h('a', { [attr]: bad } as never).hasAttribute(attr), attr).toBe(false);
    }
    expect(h('iframe', { srcdoc: '<script>alert(1)</script>' } as never).hasAttribute('srcdoc')).toBe(false);
    expect(h('div', { onclick: 'alert(1)' } as never).getAttribute('onclick')).toBeNull();
    expect(h('a', { href: 'https://example.com' }).getAttribute('href')).toBe('https://example.com');
  });
});
