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
const abs = resolve(dataPath);
const raw = readFileSync(abs, 'utf8');
const rows = extname(abs).toLowerCase() === '.csv' ? parseCsv(raw) : JSON.parse(raw);
if (!Array.isArray(rows)) {
  process.stderr.write('Dataset must be a JSON array of objects or a CSV file\n');
  process.exit(2);
}
const server = createMcpServer({ rows, datasetName: arg('--name') ?? basename(abs), allowWrite: args.includes('--allow-write'), maxRows: Number(arg('--max-rows') ?? 200) });
process.stderr.write(`aurum-grid-mcp: serving ${rows.length} rows from ${basename(abs)} (${args.includes('--allow-write') ? 'read/write in memory' : 'read-only'})\n`);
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
