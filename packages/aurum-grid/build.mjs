// Builds the CDN bundle (UMD-style IIFE exposing window.AurumGrid) and one combined stylesheet.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

mkdirSync('dist', { recursive: true });
const pkgDir = (name) => join('node_modules', name);
const banner = `/*! Aurum Grid ${JSON.parse(readFileSync('package.json', 'utf8')).version} | Commercial licence: 30-day evaluation, then a paid licence. See LICENSE.md */`;

await build({
  entryPoints: ['dist/index.js'],
  bundle: true,
  format: 'iife',
  globalName: 'AurumGrid',
  minify: true,
  sourcemap: true,
  sourcesContent: false, // ship line mappings only, never our original source
  target: 'es2020',
  legalComments: 'none',
  charset: 'ascii',
  banner: { js: banner },
  outfile: 'dist/aurum-grid.umd.js',
});

// CommonJS build for require() users (Jest, older Node tooling) — avoids "Cannot use import statement
// outside a module" (AG Grid issue #6744).
await build({
  entryPoints: ['dist/index.js'],
  bundle: true,
  format: 'cjs',
  platform: 'neutral',
  mainFields: ['module', 'main'],
  minify: false,
  sourcemap: true,
  sourcesContent: false, // ship line mappings only, never our original source
  target: 'es2020',
  legalComments: 'none',
  banner: { js: banner },
  outfile: 'dist/index.cjs',
});

const css = ['@aurum-grid/core', '@aurum-grid/enterprise', '@aurum-grid/charts', '@aurum-grid/gantt']
  .map((p) => `/* ${p} */\n${readFileSync(join(pkgDir(p), 'dist', 'styles.css'), 'utf8')}`)
  .join('\n');
writeFileSync('dist/aurum-grid.css', `${banner}\n${css}`);
console.log('aurum-grid: dist/index.js, dist/index.cjs, dist/aurum-grid.umd.js, dist/aurum-grid.css');
