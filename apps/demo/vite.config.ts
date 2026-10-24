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
      { find: '@a-grid/core/styles.css', replacement: pkg('core/src/styles.css') },
      { find: '@a-grid/enterprise/styles.css', replacement: pkg('enterprise/src/styles.css') },
      { find: '@a-grid/charts/styles.css', replacement: pkg('charts/src/styles.css') },
      { find: '@a-grid/gantt/styles.css', replacement: pkg('gantt/src/styles.css') },
      { find: '@a-grid/core', replacement: pkg('core/src/index.ts') },
      { find: '@a-grid/license', replacement: pkg('license/src/index.ts') },
      { find: '@a-grid/enterprise', replacement: pkg('enterprise/src/index.ts') },
      { find: '@a-grid/charts', replacement: pkg('charts/src/index.ts') },
      { find: '@a-grid/react', replacement: pkg('react/src/index.tsx') },
      { find: '@a-grid/ai', replacement: pkg('ai/src/index.ts') },
      { find: '@a-grid/dashboard', replacement: pkg('dashboard/src/index.ts') },
      { find: '@a-grid/gantt', replacement: pkg('gantt/src/index.ts') },
    ],
  },
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist', chunkSizeWarningLimit: 2000, assetsInlineLimit: mode === 'single' ? 100_000_000 : 4096 },
  server: { port: 5173, host: true },
}));
