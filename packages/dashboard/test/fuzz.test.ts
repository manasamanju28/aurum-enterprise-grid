/** Fuzz tests for Studio formulas, report and dashboard files. Fixed seed: failures are reproducible. */
import { describe, it, expect, afterEach } from 'vitest';
import { compileCalc, FormulaSyntaxError, validateReport, parseDashboard, createReportStore, reportTools, type ReportState } from '../src/index';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const NASTY = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'CONSTRUCTOR', 'HASOWNPROPERTY', '[', ']', '[__proto__]', '"', "'", '(', ')', ',', '&', 'AND', 'OR', 'NOT', 'IF(', 'ROUND(', 'DIVIDE(', '<>', '==', '-', '1e308', '<script>', '\u0000', '😀', ' '];
function hostile(r: () => number, max = 40): string {
  let s = '';
  const n = Math.floor(r() * max);
  for (let i = 0; i < n; i++) s += r() < 0.6 ? NASTY[Math.floor(r() * NASTY.length)] : String.fromCharCode(32 + Math.floor(r() * 95));
  return s;
}
function hostileJson(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * 8);
  if (depth > 4 || k < 2) return [null, true, 0, -1, 1e308, NaN, 'x', '__proto__', '', 2 ** 31][Math.floor(r() * 10)];
  if (k < 4) return Array.from({ length: Math.floor(r() * 4) }, () => hostileJson(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = 0; i < 1 + Math.floor(r() * 4); i++) o[['version', 'pages', 'widgets', 'layout', 'filters', 'id', 'title', 'type', 'x', 'y', 'w', 'h', 'i', 'field', 'values', 'activePage', 'base', 'props', '__proto__', 'constructor'][Math.floor(r() * 20)]] = hostileJson(r, depth + 1);
  return o;
}
const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort().join();
const before = protoKeys();
afterEach(() => expect(protoKeys()).toBe(before));

describe('fuzz: Studio calculated fields', () => {
  it('5,000 random formulas: compile or throw FormulaSyntaxError; evaluation never throws', () => {
    const r = rng(11);
    const rows: Array<Record<string, unknown>> = [{}, { a: 1, b: 'x' }, { a: null, b: {} }, Object.create(null)];
    for (let i = 0; i < 5000; i++) {
      const src = hostile(r);
      let calc;
      try {
        calc = compileCalc(src);
      } catch (e) {
        expect(e, JSON.stringify(src)).toBeInstanceOf(FormulaSyntaxError);
        continue;
      }
      for (const row of rows) {
        expect(() => calc.evaluate(row)).not.toThrow();
        expect(typeof calc.evaluate(row)).not.toBe('function');
      }
    }
  });

  it('deep nesting and very long input are rejected cleanly', () => {
    for (const src of ['('.repeat(100_000) + '1' + ')'.repeat(100_000), '-'.repeat(100_000) + '1', 'NOT '.repeat(50_000) + '1', 'ABS('.repeat(50_000) + '1' + ')'.repeat(50_000), 'a + '.repeat(50_000) + '1']) {
      expect(() => compileCalc(src)).toThrow(FormulaSyntaxError);
    }
  });

  it('function names are matched against the real list only', () => {
    for (const fn of ['CONSTRUCTOR', 'TOSTRING', 'VALUEOF', 'HASOWNPROPERTY', '__PROTO__', '__DEFINEGETTER__']) {
      expect(() => compileCalc(`${fn}(1)`), fn).toThrow(/Unknown function/);
    }
  });
});

describe('fuzz: saved reports and dashboards', () => {
  it('3,000 random documents: validateReport / parseDashboard return null or a valid object, quickly', () => {
    const r = rng(12);
    for (let i = 0; i < 3000; i++) {
      const doc = hostileJson(r);
      const t0 = performance.now();
      expect(() => validateReport(doc)).not.toThrow();
      expect(() => parseDashboard(JSON.stringify(doc))).not.toThrow();
      expect(performance.now() - t0).toBeLessThan(200);
    }
    for (const s of ['', '{', 'null', '[]', '{"version":1,"layout":[null],"widgets":[],"filters":[]}', '{"__proto__":{"polluted":1},"version":1}']) {
      expect(() => parseDashboard(s)).not.toThrow();
    }
  });

  it('huge layout coordinates in a saved dashboard do not hang the layout engine', () => {
    const big = { version: 1, widgets: [{ id: 'a', title: 'A', type: 'kpi' }, { id: 'b', title: 'B', type: 'kpi' }], filters: [], layout: [{ i: 'a', x: 0, y: 1e9, w: 1e9, h: 1e9 }, { i: 'b', x: -1e9, y: 0, w: 1e9, h: 1e9 }] };
    const t0 = performance.now();
    const d = parseDashboard(JSON.stringify(big));
    expect(performance.now() - t0).toBeLessThan(500);
    expect(d).not.toBeNull();
    for (const l of d!.layout) expect(l.h).toBeLessThanOrEqual(1000);
  });

  it('AI report tools reject hostile arguments without corrupting the report', () => {
    const r = rng(13);
    const initial: ReportState = { version: 2, title: 'R', base: 't', activePage: 'p1', pages: [{ id: 'p1', title: 'P', filters: [], widgets: [], layout: [] }] };
    const store = createReportStore({ sources: [{ name: 't', rows: [{ a: 1, b: 'x' }] }], relationships: [], calculated: [] }, initial);
    const tools = reportTools(store);
    for (let i = 0; i < 2000; i++) {
      const tool = tools[Math.floor(r() * tools.length)];
      try {
        tool.run(hostileJson(r) as never);
      } catch {
        /* refusing is fine */
      }
      expect(validateReport(store.get()), `${tool.name} left an invalid report`).not.toBeNull();
    }
  });
});
