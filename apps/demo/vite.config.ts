import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { fileURLToPath } from 'node:url';

const pkg = (p: string) => fileURLToPath(new URL(`../../packages/${p}`, import.meta.url));

// The demo consumes the workspace packages' source directly (no duplicated implementations).
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  resolve: {
    alias: [
      { find: '@aurum-grid/core/styles.css', replacement: pkg('core/src/styles.css') },
      { find: '@aurum-grid/enterprise/styles.css', replacement: pkg('enterprise/src/styles.css') },
      { find: '@aurum-grid/charts/styles.css', replacement: pkg('charts/src/styles.css') },
      { find: '@aurum-grid/gantt/styles.css', replacement: pkg('gantt/src/styles.css') },
      { find: '@aurum-grid/core', replacement: pkg('core/src/index.ts') },
      { find: '@aurum-grid/license', replacement: pkg('license/src/index.ts') },
      { find: '@aurum-grid/enterprise', replacement: pkg('enterprise/src/index.ts') },
      { find: '@aurum-grid/charts', replacement: pkg('charts/src/index.ts') },
      { find: '@aurum-grid/react', replacement: pkg('react/src/index.tsx') },
      { find: '@aurum-grid/ai', replacement: pkg('ai/src/index.ts') },
      { find: '@aurum-grid/dashboard', replacement: pkg('dashboard/src/index.ts') },
      { find: '@aurum-grid/gantt', replacement: pkg('gantt/src/index.ts') },
      { find: '@aurum-grid/migrate', replacement: pkg('migrate/src/index.ts') },
    ],
  },
  // es2022: the optional PDF text shaper (harfbuzzjs) uses top-level await
  build: { target: 'es2022', outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 2000, assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096 },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
  server: { port: 5173, host: true },
}));
