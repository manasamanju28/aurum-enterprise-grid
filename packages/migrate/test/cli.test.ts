/** Runs the built CLI (dist/cli.js, what `npx @aurum-grid/migrate` runs) on a throwaway project. */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI = resolve(__dirname, '../dist/cli.js');
const run = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

let dir: string;
beforeAll(() => {
  if (!existsSync(CLI)) execFileSync('pnpm', ['--filter', '@aurum-grid/migrate', 'build'], { stdio: 'ignore' });
  dir = mkdtempSync(join(tmpdir(), 'agmig-'));
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'vitest' }, dependencies: { react: '19', 'ag-grid-react': '34', 'ag-grid-community': '34' } }));
  writeFileSync(join(dir, 'pnpm-lock.yaml'), '');
  writeFileSync(join(dir, 'src/App.tsx'), "import { AgGridReact } from 'ag-grid-react';\nexport const App = () => <AgGridReact rowData={[]} columnDefs={[]} />;\n");
  symlinkSync(dir, join(dir, 'src/loop')); // a symlink loop must not hang the scan
});

describe('migrate CLI', () => {
  it('previews without changing files, then --write --prompt rewrites and writes the prompt', () => {
    const preview = run(dir);
    expect(preview.status).toBe(0);
    expect(preview.stdout).toContain('would update');
    expect(readFileSync(join(dir, 'src/App.tsx'), 'utf8')).toContain('ag-grid-react');
    const done = run(dir, '--write', '--prompt');
    expect(done.status).toBe(0);
    expect(readFileSync(join(dir, 'src/App.tsx'), 'utf8')).toContain('@aurum-grid/react');
    const prompt = readFileSync(join(dir, 'AURUM_MIGRATION_PROMPT.md'), 'utf8');
    expect(prompt).toContain('pnpm add @aurum-grid/core @aurum-grid/react');
  });
  it('explains a wrong path or option instead of crashing', () => {
    const missing = run(dir, 'nope');
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("Can't find");
    const bad = run(dir, '--wirte');
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain('Unknown option --wirte');
  });
  it('reports an invalid package.json clearly', () => {
    const broken = mkdtempSync(join(tmpdir(), 'agmig-bad-'));
    writeFileSync(join(broken, 'package.json'), '{ nope');
    const r = run(broken, '--prompt');
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('is not valid JSON');
  });
});
