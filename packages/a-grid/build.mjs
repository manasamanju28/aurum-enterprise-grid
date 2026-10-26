// Builds the CDN bundle (UMD-style IIFE exposing window.AGrid) and one combined stylesheet.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

mkdirSync('dist', { recursive: true });
const pkgDir = (name) => join('node_modules', name);
const banner = `/*! A Grid ${JSON.parse(readFileSync('package.json', 'utf8')).version} | Commercial licence: 30-day evaluation, then a paid licence. See LICENSE.md */`;

await build({
  entryPoints: ['dist/index.js'],
  bundle: true,
  format: 'iife',
  globalName: 'AGrid',
  minify: true,
  sourcemap: true,
  target: 'es2020',
  legalComments: 'none',
  charset: 'ascii',
  banner: { js: banner },
  outfile: 'dist/a-grid.umd.js',
});

const css = ['@a-grid/core', '@a-grid/enterprise', '@a-grid/charts', '@a-grid/gantt']
  .map((p) => `/* ${p} */\n${readFileSync(join(pkgDir(p), 'dist', 'styles.css'), 'utf8')}`)
  .join('\n');
writeFileSync('dist/a-grid.css', `${banner}\n${css}`);
console.log('a-grid: dist/index.js, dist/a-grid.umd.js, dist/a-grid.css');
