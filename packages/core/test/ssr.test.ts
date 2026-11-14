// @vitest-environment node
/** Every package can be imported where there is no DOM (Next.js / Nuxt / Angular SSR, Node scripts). */
import { describe, it, expect } from 'vitest';

const PACKAGES = ['core', 'enterprise', 'charts', 'license', 'migrate', 'ai', 'dashboard', 'gantt', 'vanilla', 'react', 'vue'];

describe('server-side import', () => {
  for (const p of PACKAGES) {
    it(`@aurum-grid/${p} imports without a DOM`, async () => {
      expect(typeof document).toBe('undefined');
      const m = await import(`../../${p}/src/index${p === 'react' ? '.tsx' : '.ts'}`);
      expect(Object.keys(m).length).toBeGreaterThan(0);
    });
  }
});
