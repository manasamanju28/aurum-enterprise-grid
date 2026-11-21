// Tests that exercise the code under mutation testing (see stryker.config.json): faster, and leaves
// out tests that compare generated files on disk (Stryker rewrites sources in its sandbox).
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(`./packages/${p}`, import.meta.url));

export default defineConfig({
  // Every test runs against package sources, so a module registered in one package is the same
  // ModuleRegistry the grid reads (no second copy from dist/).
  resolve: {
    alias: [
      { find: /^@aurum-grid\/core$/, replacement: src('core/src/index.ts') },
      { find: /^@aurum-grid\/enterprise$/, replacement: src('enterprise/src/index.ts') },
      { find: /^@aurum-grid\/license$/, replacement: src('license/src/index.ts') },
      { find: /^@aurum-grid\/migrate$/, replacement: src('migrate/src/index.ts') },
      { find: /^@aurum-grid\/charts$/, replacement: src('charts/src/index.ts') },
      { find: /^@aurum-grid\/ai$/, replacement: src('ai/src/index.ts') },
      { find: /^@aurum-grid\/mcp$/, replacement: src('mcp/src/index.ts') },
    ],
  },
  test: {
    environment: 'jsdom',
    include: [
      'packages/core/test/safe-expression.test.ts',
      'packages/core/test/security.test.ts',
      'packages/core/test/fuzz.test.ts',
      'packages/core/test/grid.test.ts',
      'packages/core/test/parity-api.test.ts',
      'packages/core/test/parity-columns.test.ts',
      'packages/core/test/layout-features.test.ts',
      'packages/core/test/custom-components.test.ts',
      'packages/enterprise/test/export-parity.test.ts',
      'packages/enterprise/test/pentest-0.8.test.ts',
      'packages/license/test/license.test.ts',
      'packages/license/test/fuzz.test.ts',
      'packages/license/test/license-boundaries.test.ts',
      'packages/core/test/export-boundaries.test.ts',
      'packages/core/test/safe-expression-boundaries.test.ts',
    ],
  },
});
