/**
 * Every Features example is also the code developers copy. Each one must run on its own, in a fresh
 * page where nothing has been registered yet: no errors, and no "needs @aurum-grid/enterprise" warning
 * (an Enterprise example has to call registerEnterprise() itself).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(__dirname, '../src/examples');
const EXAMPLES = readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'data.js').map((f) => f.replace(/\.js$/, ''));

let host: HTMLDivElement;
beforeEach(async () => {
  vi.resetModules(); // fresh ModuleRegistry, licence state and example module for each example
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
});
afterEach(() => host.remove());

describe('Features examples run on their own', () => {
  for (const id of EXAMPLES) {
    it(id, async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const logs: string[] = [];
      const mod = await import(`../src/examples/${id}.js`);
      const cleanup = await mod.default(host, { theme: 'ivory', log: (m: string) => logs.push(m) });
      await new Promise((r) => setTimeout(r, 50));
      const enterpriseWarnings = warn.mock.calls.map((c) => String(c[0])).filter((m) => /needs @aurum-grid\/enterprise/.test(m));
      expect(enterpriseWarnings).toEqual([]);
      expect(error.mock.calls.map((c) => String(c[0]))).toEqual([]);
      expect(host.childElementCount).toBeGreaterThan(0);
      if (typeof cleanup === 'function') cleanup();
      warn.mockRestore();
      error.mockRestore();
    });
  }
});

describe('every feature has a step-by-step guide', () => {
  it('matches the Features page list, and Enterprise guides say so', async () => {
    const { readFileSync } = await import('node:fs');
    const page = readFileSync(resolve(__dirname, '../src/pages/Features.tsx'), 'utf8');
    const ids = [...page.matchAll(/\{ id: '([^']+)', label: '/g)].map((m) => m[1]);
    const { FEATURE_GUIDES } = await import('../src/feature-guides');
    const { ENTERPRISE_EXAMPLES } = await import('../src/editions');
    expect(ids.length).toBeGreaterThan(20);
    for (const id of ids) {
      const g = FEATURE_GUIDES[id];
      expect(g, `guide for ${id}`).toBeTruthy();
      expect(g.steps.length, id).toBeGreaterThan(0);
      expect(g.tryIt.length, id).toBeGreaterThan(0);
      // the badge on the nav and the guide must agree
      expect(g.edition, id).toBe(ENTERPRISE_EXAMPLES.has(id) ? 'enterprise' : 'community');
    }
  });
});
