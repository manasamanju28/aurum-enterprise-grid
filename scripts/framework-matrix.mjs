#!/usr/bin/env node
// Runs the React, Vue and Angular adapter tests against every supported major/minor framework version.
// Each version is installed into its own folder under .framework-matrix/ and the tests are pointed at it
// with resolve aliases, so the workspace's own dev versions are never touched.
//
//   node scripts/framework-matrix.mjs            # all
//   node scripts/framework-matrix.mjs react      # one framework
//
// Writes reports/framework-matrix.json and exits non-zero if any combination fails.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const WORK = join(ROOT, '.framework-matrix');

const MATRIX = [
  { fw: 'react', label: 'React 18.2', deps: { react: '18.2.0', 'react-dom': '18.2.0' } },
  { fw: 'react', label: 'React 18.3', deps: { react: '18.3.1', 'react-dom': '18.3.1' } },
  { fw: 'react', label: 'React 19.0', deps: { react: '19.0.0', 'react-dom': '19.0.0' } },
  { fw: 'react', label: 'React 19 (latest)', deps: { react: '19', 'react-dom': '19' } },
  { fw: 'vue', label: 'Vue 3.3', deps: { vue: '~3.3.0' } },
  { fw: 'vue', label: 'Vue 3.4', deps: { vue: '~3.4.0' } },
  { fw: 'vue', label: 'Vue 3.5 (latest 3.x)', deps: { vue: '3' } },
  ...['20', '21', '22'].map((v) => ({
    fw: 'angular',
    label: `Angular ${v}`,
    deps: Object.fromEntries(
      ['core', 'common', 'compiler', 'platform-browser', 'platform-browser-dynamic'].map((p) => [`@angular/${p}`, `^${v}.0.0`]),
    ),
    extra: { rxjs: '^7.8.0', 'zone.js': '>=0.15.0' },
  })),
];

const only = process.argv[2];
const results = [];
for (const combo of MATRIX.filter((c) => !only || c.fw === only)) {
  const dir = join(WORK, combo.label.replace(/[^A-Za-z0-9.]+/g, '-'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fm', private: true, dependencies: { ...combo.deps, ...(combo.extra ?? {}) } }, null, 2));
  process.stdout.write(`\n== ${combo.label}: installing… `);
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', '--legacy-peer-deps'], { cwd: dir, stdio: 'ignore' });
  const nm = join(dir, 'node_modules');
  const installed = Object.fromEntries(
    Object.keys(combo.deps).map((p) => [p, JSON.parse(execFileSync('node', ['-p', `JSON.stringify(require('${p}/package.json').version)`], { cwd: dir }).toString())]),
  );
  process.stdout.write(Object.entries(installed).map(([p, v]) => `${p}@${v}`).slice(0, 2).join(' ') + '\n');

  const cfg = join(dir, 'vitest.config.mjs');
  const aliasNames = [...Object.keys(combo.deps), ...Object.keys(combo.extra ?? {})].filter((p) => !p.startsWith('@angular/'));
  writeFileSync(join(dir, 'resolve.mjs'), 'export const resolveHere = (s) => import.meta.resolve(s);\n');
  const names = [...Object.keys(combo.deps), ...Object.keys(combo.extra ?? {})];
  writeFileSync(
    cfg,
    `import base from ${JSON.stringify(join(ROOT, 'vitest.config.ts'))};
import { fileURLToPath } from 'node:url';
import { resolveHere } from ${JSON.stringify(join(dir, 'resolve.mjs'))};
const names = ${JSON.stringify(names)};
const owns = (id) => names.some((p) => id === p || id.startsWith(p + '/')) || /^@angular\\//.test(id);
export default {
  ...base,
  root: ${JSON.stringify(ROOT)},
  plugins: [{
    name: 'framework-matrix',
    enforce: 'pre',
    resolveId(id) {
      if (!owns(id)) return null;
      try { return fileURLToPath(resolveHere(id)); } catch { return null; }
    },
  }],
  server: { deps: { inline: [/@angular/] } },
  test: { ...base.test, include: [${JSON.stringify(`packages/${combo.fw}/test/**/*.test.ts`)}], server: { deps: { inline: [/@angular/, /zone\\.js/] } } },
};
`,
  );
  if (!existsSync(join(nm, Object.keys(combo.deps)[0]))) throw new Error(`install failed for ${combo.label}`);
  const t0 = Date.now();
  const r = spawnSync('npx', ['vitest', 'run', '--config', cfg, '--reporter=dot'], { cwd: ROOT, encoding: 'utf8' });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const tests = /Tests\s+(.+?)\s*\(/.exec(out)?.[1] ?? '?';
  const ok = r.status === 0;
  results.push({ framework: combo.fw, label: combo.label, versions: installed, ok, tests, ms: Date.now() - t0 });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${combo.label}  ${tests}`);
  if (!ok) console.log(out.split('\n').filter((l) => /FAIL|Error|×/.test(l)).slice(0, 15).join('\n'));
}

mkdirSync(join(ROOT, 'reports'), { recursive: true });
writeFileSync(join(ROOT, 'reports/framework-matrix.json'), JSON.stringify({ node: process.version, date: new Date().toISOString(), results }, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} combinations passed`);
process.exit(failed.length ? 1 : 0);
