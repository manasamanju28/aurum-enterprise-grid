/**
 * Fuzz tests for the AI layer: a "hostile model" that returns random tool calls and random grid state.
 * The model's output is untrusted (prompt injection can steer it), so the harness must hold the line.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { validateJson, applyAiGridState, createAgent, gridTools, type LlmAdapter, type ToolkitGrid, type AgentTool } from '../src/index';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const KEYS = ['sort', 'filter', 'rowGroup', 'aggregation', 'hiddenColumns', 'columnWidths', 'colId', 'width', 'type', 'values', 'operator', 'value', 'groupBy', 'measure', 'agg', 'state', 'desk', 'trader', 'pnl', '__proto__', 'constructor', 'toString', 'polluted'];
function hostileJson(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * 9);
  if (depth > 4 || k < 3) return [null, true, 0, -1, 40, 1e308, NaN, Infinity, 'desk', 'pnl', 'asc', 'set', 'FX', '__proto__', 'x'.repeat(5000), ''][Math.floor(r() * 16)];
  if (k < 5) return Array.from({ length: Math.floor(r() * 4) }, () => hostileJson(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = 0; i < 1 + Math.floor(r() * 4); i++) Object.defineProperty(o, KEYS[Math.floor(r() * KEYS.length)], { value: hostileJson(r, depth + 1), enumerable: true, configurable: true, writable: true });
  return o;
}
function fakeGrid() {
  const cols = [
    { colId: 'desk', headerName: 'Desk', sortable: true, colDef: { filter: 'set', enableRowGroup: true } },
    { colId: 'trader', headerName: 'Trader', sortable: true, masked: true, colDef: { filter: 'set' } },
    { colId: 'pnl', headerName: 'P&L', isNumeric: true, sortable: true, colDef: { filter: 'number', enableValue: true } },
  ];
  const rows = [{ desk: 'FX', trader: 'Ann', pnl: 10 }, { desk: 'Rates', trader: 'Bob', pnl: -5 }];
  const applied: unknown[] = [];
  const g: ToolkitGrid & { getFilteredSortedLeaves(): Array<{ data: unknown }>; applied: unknown[] } = {
    getColumns: () => cols as never,
    getColumnState: () => cols.map((c) => ({ colId: c.colId })) as never,
    applyColumnState: (s) => { applied.push(s); },
    getFilterModel: () => ({}),
    setFilterModel: (m) => { applied.push(m); },
    getDistinctValues: (c: any) => [...new Set(rows.map((r) => (r as any)[c.colId]))].map((v) => ({ value: v, label: String(v) })),
    getFilteredSortedLeaves: () => rows.map((data) => ({ data })),
    applied,
  };
  return g;
}
const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort().join();
const before = protoKeys();
afterEach(() => expect(protoKeys()).toBe(before));

describe('fuzz: AI grid state (structured output)', () => {
  it('3,000 random replies: rejected with reasons or applied; nothing invalid reaches the grid', () => {
    const r = rng(31);
    for (let i = 0; i < 3000; i++) {
      const g = fakeGrid();
      const reply = hostileJson(r);
      const res = applyAiGridState(g, r() < 0.5 ? (reply as never) : JSON.stringify(reply) ?? 'null');
      if (!res.ok) expect(g.applied).toHaveLength(0);
      for (const a of g.applied) {
        expect(JSON.stringify(a)).not.toMatch(/null,"polluted|__proto__|constructor/);
        for (const v of Object.values(a as object)) expect(Object.getPrototypeOf(v ?? {})).not.toBeNull();
      }
    }
  });

  it('built-in property names cannot slip past "additionalProperties: false"', () => {
    const schema = { type: 'object' as const, additionalProperties: false, required: ['a'], properties: { a: { type: 'string' as const } } };
    expect(validateJson({ a: 'x', constructor: 1 }, schema)).toContain('$.constructor is not allowed');
    expect(validateJson({ a: 'x', toString: 1 }, schema)).toContain('$.toString is not allowed');
    expect(validateJson(JSON.parse('{"a":"x","__proto__":{"polluted":1}}'), schema)).toContain('$.__proto__ is not allowed');
    expect(validateJson({}, { ...schema, required: ['toString'] })).toContain('$.toString is required');
    expect(validateJson({ a: 'x' }, schema)).toEqual([]);
  });

  it('non-finite numbers are refused', () => {
    for (const w of [NaN, Infinity, -Infinity]) {
      expect(validateJson(w, { type: 'number', minimum: 40, maximum: 1200 })).toEqual(['$ must be a finite number']);
    }
    const g = fakeGrid();
    expect(applyAiGridState(g, { columnWidths: [{ colId: 'pnl', width: NaN }] } as never).ok).toBe(false);
  });

  it('a filter keyed "__proto__" is refused, not merged', () => {
    const g = fakeGrid();
    const res = applyAiGridState(g, '{"filter":{"__proto__":{"type":"set","values":["FX"]}}}');
    expect(res.ok).toBe(false);
    expect(g.applied).toHaveLength(0);
  });
});

describe('fuzz: agent harness with a hostile model', () => {
  it('500 conversations of random tool calls: tools only ever run with schema-valid arguments; risky tools need approval', async () => {
    const r = rng(32);
    const seen: unknown[] = [];
    const risky = vi.fn(() => 'deleted');
    const tools: AgentTool[] = [
      ...gridTools(fakeGrid()),
      { name: 'delete_all', description: 'dangerous', parameters: { type: 'object', additionalProperties: false, properties: {} }, requiresApproval: true, run: risky },
      { name: 'echo', description: 'echo', parameters: { type: 'object', additionalProperties: false, required: ['n'], properties: { n: { type: 'integer', minimum: 0, maximum: 10 } } }, run: (a) => { seen.push(a); return a; } },
    ];
    const names = [...tools.map((t) => t.name), 'drop_table', '__proto__', 'constructor', ''];
    for (let i = 0; i < 500; i++) {
      let turn = 0;
      const adapter: LlmAdapter = {
        name: 'hostile',
        chat: async () => {
          if (turn++ > 3) return { text: 'done' };
          return { toolCalls: Array.from({ length: 1 + Math.floor(r() * 3) }, (_, k) => ({ id: `${i}-${k}`, name: names[Math.floor(r() * names.length)], arguments: r() < 0.2 ? '{bad json' : (hostileJson(r) as never) })) };
        },
      };
      await expect(createAgent({ adapter, tools, approve: () => false, maxTurns: 6 }).send('go')).resolves.toBeTypeOf('string');
    }
    expect(risky).not.toHaveBeenCalled();
    for (const a of seen) {
      expect(Object.keys(a as object)).toEqual(['n']);
      expect(Number.isInteger((a as { n: number }).n)).toBe(true);
    }
  }, 60_000);

  it('user input is length-capped and tool output is clipped before it goes back to the model', async () => {
    const sent: string[] = [];
    let turn = 0;
    const adapter: LlmAdapter = {
      name: 'spy',
      chat: async (req: any) => {
        sent.push(JSON.stringify(req.messages));
        return turn++ ? { text: 'ok' } : { toolCalls: [{ id: '1', name: 'big', arguments: {} }] };
      },
    };
    const big: AgentTool = { name: 'big', description: 'b', parameters: { type: 'object', properties: {} }, run: () => 'y'.repeat(1_000_000) };
    await createAgent({ adapter, tools: [big] }).send('x'.repeat(1_000_000));
    expect(sent[0].length).toBeLessThan(5000);
    expect(sent[1].length).toBeLessThan(15_000);
  });
});

describe('agent limits (OWASP LLM06 excessive agency, LLM10 unbounded consumption)', () => {
  it('a tool that needs approval is refused when no approval prompt is configured (fail closed)', async () => {
    const run = vi.fn(() => 'wiped');
    let turn = 0;
    const adapter: LlmAdapter = { name: 's', chat: async () => (turn++ ? { text: 'ok' } : { toolCalls: [{ id: '1', name: 'wipe', arguments: {} }] }) };
    await createAgent({ adapter, tools: [{ name: 'wipe', description: 'd', parameters: { type: 'object', properties: {} }, requiresApproval: true, run }] }).send('wipe');
    expect(run).not.toHaveBeenCalled();
  });

  it('caps tool calls per reply, history length and answer length', async () => {
    const run = vi.fn(() => 'ok');
    const seen: number[] = [];
    let turn = 0;
    const adapter: LlmAdapter = {
      name: 's',
      chat: async (req: any) => {
        seen.push(req.messages.length);
        return turn++ % 2 === 0 ? { toolCalls: Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: 't', arguments: {} })) } : { text: 'z'.repeat(100_000) };
      },
    };
    const agent = createAgent({ adapter, tools: [{ name: 't', description: 'd', parameters: { type: 'object', properties: {} }, run }], maxHistory: 30 });
    const answer = await agent.send('one');
    expect(run).toHaveBeenCalledTimes(8);
    expect(answer.length).toBeLessThanOrEqual(8001);
    for (let i = 0; i < 5; i++) await agent.send(`again ${i}`);
    expect(Math.max(...seen)).toBeLessThanOrEqual(30 + 101); // history trimmed before each call; one reply's tool results on top
    expect(agent.history()[0].role).toBe('user'); // trimmed at a user message: tool calls and results stay paired
  });
});
