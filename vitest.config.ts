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
    include: ['packages/*/test/**/*.test.ts', 'packages/*/test/**/*.test.tsx', 'apps/demo/test/**/*.test.ts'],
    // `pnpm coverage` fails if coverage drops below today's level (ratchet up, never down).
    coverage: {
      provider: 'v8',
      include: ['packages/*/src/**'],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'reports/coverage',
      thresholds: { statements: 82, branches: 70, functions: 79, lines: 86 },
    },
  },
});
