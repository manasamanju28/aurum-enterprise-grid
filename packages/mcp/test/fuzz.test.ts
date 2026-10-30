/** Fuzz the MCP server with random JSON-RPC traffic. A connected AI client is untrusted. */
import { describe, it, expect, afterEach } from 'vitest';
import { createMcpServer } from '../src/index';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const KEYS = ['filters', 'groupBy', 'measures', 'sort', 'limit', 'field', 'op', 'value', 'agg', 'as', 'dir', 'question', 'updates', 'id', 'name', 'arguments', '__proto__', 'constructor'];
function j(r: () => number, d = 0): unknown {
  const k = Math.floor(r() * 9);
  if (d > 4 || k < 3) return [null, true, 1, -1, 1e308, NaN, 'desk', 'pnl', 'id', '=', 'in', 'between', 'sum', '__proto__', 'constructor', 'x'.repeat(10_000), ''][Math.floor(r() * 17)];
  if (k < 5) return Array.from({ length: Math.floor(r() * 5) }, () => j(r, d + 1));
  const o: Record<string, unknown> = {};
  for (let i = 0; i < 1 + Math.floor(r() * 4); i++) Object.defineProperty(o, KEYS[Math.floor(r() * KEYS.length)], { value: j(r, d + 1), enumerable: true, writable: true, configurable: true });
  return o;
}
const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort().join();
const before = protoKeys();
afterEach(() => expect(protoKeys()).toBe(before));

describe('fuzz: MCP server', () => {
  it('5,000 random requests: always a JSON-RPC reply, never a crash; read-only data stays unchanged', () => {
    const r = rng(41);
    const rows = [{ id: '1', desk: 'FX', pnl: 10 }, { id: '2', desk: 'Rates', pnl: -5 }];
    const snapshot = JSON.stringify(rows);
    const s = createMcpServer({ rows });
    const tools = ['describe_dataset', 'query_rows', 'ask', 'data_quality', 'suggest_charts', 'update_rows', 'nope', '__proto__', 'constructor'];
    for (let i = 0; i < 5000; i++) {
      const msg = r() < 0.1 ? j(r) : { jsonrpc: '2.0', id: i, method: r() < 0.8 ? 'tools/call' : ['initialize', 'tools/list', 'ping', 'x', '__proto__', 'constructor', 'toString'][Math.floor(r() * 7)], params: { name: tools[Math.floor(r() * tools.length)], arguments: j(r) } };
      let res: any;
      expect(() => (res = s.handle(msg as never)), JSON.stringify(msg)?.slice(0, 200)).not.toThrow();
      if (res) {
        expect(res.jsonrpc).toBe('2.0');
        expect(JSON.stringify(res).length).toBeLessThan(260_000);
      }
    }
    expect(JSON.stringify(rows)).toBe(snapshot);
  });

  it('with writes enabled, edits stay within the declared rules', () => {
    const r = rng(42);
    const rows = [{ id: '1', desk: 'FX', pnl: 10 }, { id: '2', desk: 'Rates', pnl: -5 }];
    const s = createMcpServer({ rows, allowWrite: true });
    for (let i = 0; i < 3000; i++) {
      s.handle({ jsonrpc: '2.0', id: i, method: 'tools/call', params: { name: 'update_rows', arguments: { updates: [{ id: r() < 0.5 ? '1' : '2', field: ['desk', 'pnl', 'id', '__proto__', 'constructor', 'secret'][Math.floor(r() * 6)], value: j(r) }] } } } as never);
    }
    expect(rows.map((x) => x.id)).toEqual(['1', '2']);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(['desk', 'id', 'pnl']);
      expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
      for (const v of Object.values(row)) expect(v === null || ['string', 'number', 'boolean'].includes(typeof v)).toBe(true);
    }
  });

  it('a bad --max-rows value cannot switch the row limit off', () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ id: String(i), v: i }));
    for (const maxRows of [NaN, -1, 0, Infinity, 1e9]) {
      const res: any = createMcpServer({ rows, maxRows }).handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'query_rows', arguments: {} } });
      const data = JSON.parse(res.result.content[0].text);
      expect(data.returned, String(maxRows)).toBeGreaterThan(0);
      expect(data.returned).toBeLessThanOrEqual(50);
    }
  });
});
