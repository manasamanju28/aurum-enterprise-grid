#!/usr/bin/env node
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { migrateSource } from './index.js';

const args = process.argv.slice(2);
const write = args.includes('--write');
const root = args.find((a) => !a.startsWith('--')) ?? '.';
const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.vue', '.css', '.scss']);
const SKIP = new Set(['node_modules', 'dist', 'build', '.git', '.next', 'coverage']);

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (EXT.has(extname(name))) yield p;
  }
}

let files = 0;
let changed = 0;
let warns = 0;
for (const file of statSync(root).isDirectory() ? walk(root) : [root]) {
  files++;
  const src = readFileSync(file, 'utf8');
  if (!/ag-grid|AgGrid|ag-theme|gridOptions\.api|columnApi/.test(src)) continue;
  const res = migrateSource(src);
  const rel = relative(process.cwd(), file);
  if (res.changed) {
    changed++;
    console.log(`\n${write ? '✔ updated' : '• would update'} ${rel}`);
    for (const c of res.changes) console.log(`  L${c.line}: ${c.before}\n     → ${c.after}`);
    if (write) writeFileSync(file, res.code);
  }
  for (const w of res.warnings) {
    warns++;
    console.log(`  ⚠ ${rel}:${w.line} ${w.message}`);
  }
}
console.log(`\nScanned ${files} files · ${changed} ${write ? 'updated' : 'to update'} · ${warns} warnings${write ? '' : '\nRun again with --write to apply.'}`);
