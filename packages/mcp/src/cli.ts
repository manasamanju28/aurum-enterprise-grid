#!/usr/bin/env node
/**
 * aurum-grid-mcp --data ./trades.json [--name trades] [--allow-write] [--max-rows 200]
 * Add to an MCP client config as: { "command": "npx", "args": ["@aurum-grid/mcp", "--data", "/abs/path/trades.json"] }
 */
import { readFileSync } from 'node:fs';
import { resolve, basename, extname } from 'node:path';
import { createInterface } from 'node:readline';
import { createMcpServer, parseCsv } from './index.js';

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dataPath = arg('--data');
if (!dataPath) {
  process.stderr.write('Usage: aurum-grid-mcp --data <file.json|file.csv> [--name <dataset>] [--allow-write] [--max-rows N]\n');
  process.exit(2);
}
const fail = (message: string): never => {
  process.stderr.write(`aurum-grid-mcp: ${message}\n`);
  process.exit(2);
};
const abs = resolve(dataPath);
let raw = '';
try {
  raw = readFileSync(abs, 'utf8');
} catch {
  fail(`can't read ${abs}. Check the path given to --data (use an absolute path in MCP client configs).`);
}
let rows: unknown;
try {
  rows = extname(abs).toLowerCase() === '.csv' ? parseCsv(raw) : JSON.parse(raw);
} catch (e) {
  fail(`${basename(abs)} is not valid JSON (${e instanceof Error ? e.message : String(e)}).`);
}
if (!Array.isArray(rows)) fail('the dataset must be a JSON array of objects or a CSV file.');
const maxRowsArg = arg('--max-rows');
const maxRows = maxRowsArg == null ? 200 : Number(maxRowsArg);
if (!Number.isInteger(maxRows) || maxRows < 1) fail('--max-rows must be a whole number of 1 or more.');
const server = createMcpServer({ rows: rows as Record<string, unknown>[], datasetName: arg('--name') ?? basename(abs), allowWrite: args.includes('--allow-write'), maxRows });
process.stderr.write(`aurum-grid-mcp: serving ${(rows as unknown[]).length} rows from ${basename(abs)} (${args.includes('--allow-write') ? 'read/write in memory' : 'read-only'})\n`);
const rl = createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
    return;
  }
  const res = server.handle(msg);
  if (res) process.stdout.write(JSON.stringify(res) + '\n');
});
