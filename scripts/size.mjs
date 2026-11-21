#!/usr/bin/env node
/**
 * What an app downloads for each package: bundled and minified with esbuild, then gzipped, with the
 * other @aurum-grid packages and framework peers left external (they are counted on their own lines).
 * Fails if a package grows past its budget. Run after `pnpm build`:  node scripts/size.mjs
 *
 * Budgets are today's size plus about 10%; raise one deliberately, in the same change that needs it.
 */
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BUDGET_KB = {
  core: 165, enterprise: 87, charts: 40, ai: 26, dashboard: 8, gantt: 6.5, react: 2.5, vue: 1.5, vanilla: 1,
  'core (createGrid only, tree-shaken)': 142,
};
const external = ['@aurum-grid/*', 'react', 'react-dom', 'react/*', 'vue', '@angular/*', 'rxjs', 'harfbuzzjs'];

async function measure(label, contents, resolveDir) {
  const r = await build({ stdin: { contents, resolveDir, loader: 'js' }, bundle: true, minify: true, format: 'esm', platform: 'browser', write: false, external, logLevel: 'silent', target: 'es2022' });
  const bytes = r.outputFiles[0].contents;
  return { label, minKB: +(bytes.length / 1024).toFixed(1), gzipKB: +(gzipSync(bytes, { level: 9 }).length / 1024).toFixed(1) };
}

const rows = [];
for (const pkg of ['core', 'enterprise', 'charts', 'ai', 'dashboard', 'gantt', 'react', 'vue', 'vanilla']) {
  const entry = join(root, 'packages', pkg, 'dist', 'index.js');
  if (!existsSync(entry)) continue;
  rows.push(await measure(pkg, `export * from ${JSON.stringify(entry)};`, root));
}
rows.push(await measure('core (createGrid only, tree-shaken)', `import { createGrid } from ${JSON.stringify(join(root, 'packages/core/dist/index.js'))}; window.g = createGrid;`, root));

let failed = false;
console.log('package'.padEnd(40), 'min KB'.padStart(8), 'gzip KB'.padStart(8), 'budget'.padStart(8));
for (const r of rows) {
  const budget = BUDGET_KB[r.label];
  const over = budget != null && r.gzipKB > budget;
  failed ||= over;
  console.log(r.label.padEnd(40), String(r.minKB).padStart(8), String(r.gzipKB).padStart(8), String(budget ?? '-').padStart(8), over ? '  OVER BUDGET' : '');
}
mkdirSync(join(root, 'reports'), { recursive: true });
writeFileSync(join(root, 'reports', 'size.json'), JSON.stringify(rows, null, 2));
if (failed) process.exit(1);
