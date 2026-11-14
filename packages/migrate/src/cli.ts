#!/usr/bin/env node
import { existsSync, lstatSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, extname, relative, dirname } from 'node:path';
import { migrateSource, buildMigrationPrompt, reportFromPackageJson, type ProjectReport } from './index.js';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: npx @aurum-grid/migrate [path] [--write] [--prompt]

  path      folder or file to scan (default: .)
  --write   apply the safe rewrites (imports, components, CSS, filter names, columnApi calls)
  --prompt  also write AURUM_MIGRATION_PROMPT.md: one prompt for an AI coding agent
            (Claude Code, Cursor, Copilot…) that finishes this project's migration and checks it`);
  process.exit(0);
}
const KNOWN = new Set(['--write', '--prompt', '--help', '-h']);
for (const a of args) if (a.startsWith('-') && !KNOWN.has(a)) {
  console.error(`Unknown option ${a}. Run with --help to see the options.`);
  process.exit(2);
}
const write = args.includes('--write');
const wantPrompt = args.includes('--prompt');
const report: ProjectReport['files'] = [];
const root = args.find((a) => !a.startsWith('--')) ?? '.';
const EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.vue', '.html', '.css', '.scss']);
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', '.git', '.next', '.nuxt', '.output', '.svelte-kit', '.angular', '.turbo', '.cache', '.vercel']);
if (args.filter((a) => !a.startsWith('-')).length > 1) {
  console.error('Give one folder or file to scan. Run with --help to see the options.');
  process.exit(2);
}
if (!existsSync(root)) {
  console.error(`Can't find "${root}". Run this in your project folder, or pass the folder to scan: npx @aurum-grid/migrate src`);
  process.exit(2);
}

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    const st = lstatSync(p); // don't follow symlinks: avoids loops and files outside the project
    if (st.isSymbolicLink()) continue;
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
  if (!/ag-grid|AgGrid|ag-theme|gridOptions\.api|columnApi|LicenseManager/.test(src)) continue;
  const res = migrateSource(src);
  const rel = relative(process.cwd(), file);
  if (res.changed) {
    changed++;
    console.log(`\n${write ? '✔ updated' : '• would update'} ${rel}`);
    for (const c of res.changes) console.log(`  L${c.line}: ${c.before}\n     → ${c.after}`);
    if (write) writeFileSync(file, res.code);
  }
  report.push({ path: rel, changes: res.changes.length, warnings: res.warnings });
  for (const w of res.warnings) {
    warns++;
    console.log(`  ⚠ ${rel}:${w.line} ${w.message}`);
  }
}
console.log(`\nScanned ${files} files · ${changed} ${write ? 'updated' : 'to update'} · ${warns} warnings${write ? '' : '\nRun again with --write to apply.'}`);

if (wantPrompt) {
  // package.json: the scanned folder, or the nearest one above it
  let dir = statSync(root).isDirectory() ? root : dirname(root);
  while (!existsSync(join(dir, 'package.json')) && dirname(dir) !== dir) dir = dirname(dir);
  const pkgPath = join(dir, 'package.json');
  let pkg: Record<string, unknown> = {};
  if (existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    } catch {
      console.error(`\n${relative(process.cwd(), pkgPath)} is not valid JSON, so the prompt can't list your packages. Fix it and run again.`);
      process.exit(1);
    }
  }
  const pm = existsSync(join(dir, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(join(dir, 'yarn.lock')) ? 'yarn' : 'npm';
  const info = reportFromPackageJson(pkg);
  const usesEnterprise = info.usesEnterprise || report.some((f) => f.warnings.some((w) => /registerEnterprise/.test(w.message)));
  const prompt = buildMigrationPrompt({ ...info, usesEnterprise, files: report, wrote: write }, pm);
  const out = join(dir, 'AURUM_MIGRATION_PROMPT.md');
  writeFileSync(out, prompt + '\n');
  console.log(`\nWrote ${relative(process.cwd(), out) || out}. Paste it into your AI coding agent, or tell the agent: "Follow AURUM_MIGRATION_PROMPT.md".`);
}
