/** Runs the built MCP server CLI over stdio, as an MCP client (Claude Desktop, Cursor…) would. */
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI = resolve(__dirname, '../dist/cli.js');
let dir: string;
beforeAll(() => {
  if (!existsSync(CLI)) execFileSync('pnpm', ['--filter', '@aurum-grid/mcp', 'build'], { stdio: 'ignore' });
  dir = mkdtempSync(join(tmpdir(), 'agmcp-'));
  writeFileSync(join(dir, 'rows.json'), JSON.stringify([{ id: 1, desk: 'FX', pnl: 10 }, { id: 2, desk: 'Rates', pnl: -4 }]));
  writeFileSync(join(dir, 'bad.json'), '[{');
});
const run = (args: string[], input = '') => spawnSync(process.execPath, [CLI, ...args], { input, encoding: 'utf8' });

describe('MCP CLI', () => {
  it('answers initialize and tools/list over stdio', () => {
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    ].map((m) => JSON.stringify(m)).join('\n') + '\nnot json\n';
    const r = run(['--data', join(dir, 'rows.json')], msgs);
    expect(r.status).toBe(0);
    const out = r.stdout.trim().split('\n').map((l) => JSON.parse(l));
    expect(out[0].id).toBe(1);
    expect(out[1].result.tools.length).toBeGreaterThan(0);
    expect(out[2].error.code).toBe(-32700);
    expect(r.stderr).toContain('serving 2 rows');
  });
  it('gives clear errors for a missing file, bad JSON and a bad --max-rows', () => {
    expect(run([]).stderr).toContain('Usage');
    expect(run(['--data', join(dir, 'missing.json')]).stderr).toContain("can't read");
    expect(run(['--data', join(dir, 'bad.json')]).stderr).toContain('is not valid JSON');
    expect(run(['--data', join(dir, 'rows.json'), '--max-rows', 'lots']).stderr).toContain('--max-rows');
  });
});
