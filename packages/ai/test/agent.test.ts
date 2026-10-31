import { describe, it, expect, vi } from 'vitest';
import { getStructuredSchema, validateJson, applyAiGridState, getAiGridState, createAgent, gridTools, type LlmAdapter, type AgentToolCall, type ToolkitGrid } from '../src/index';

/** In-memory stand-in for the grid API surface the toolkit uses. */
function fakeGrid() {
  const cols = [
    { colId: 'desk', headerName: 'Desk', sortable: true, colDef: { filter: 'set', enableRowGroup: true } },
    { colId: 'trader', headerName: 'Trader', sortable: true, masked: true, colDef: { filter: 'set' } },
    { colId: 'pnl', headerName: 'P&L', isNumeric: true, sortable: true, colDef: { filter: 'number', enableValue: true } },
    { colId: 'note', headerName: 'Note', sortable: false, colDef: { filter: 'text', resizable: false } },
  ];
  const rows = [{ desk: 'FX', trader: 'Ann', pnl: 10 }, { desk: 'Rates', trader: 'Bob', pnl: -5 }, { desk: 'FX', trader: 'Cy', pnl: 7 }];
  let colState: Array<Record<string, unknown>> = cols.map((c) => ({ colId: c.colId }));
  let filter: Record<string, unknown> = {};
  const g: ToolkitGrid & { getFilteredSortedLeaves(): Array<{ data: unknown }>; colState: () => typeof colState } = {
    getColumns: () => cols as never,
    getColumnState: () => colState as never,
    applyColumnState: ({ state, defaultState }) => {
      colState = colState.map((c) => ({ ...c, ...(defaultState ?? {}), ...(state.find((s) => s.colId === c.colId) ?? {}) }));
    },
    getFilterModel: () => filter,
    setFilterModel: (m) => { filter = m ?? {}; },
    getDistinctValues: (c: any) => [...new Set(rows.map((r) => (r as any)[c.colId]))].map((v) => ({ value: v, label: String(v) })),
    getFilteredSortedLeaves: () => rows.filter((r) => !(filter as any).desk || (filter as any).desk.values.includes(r.desk)).map((data) => ({ data })),
    colState: () => colState,
  };
  return g;
}

describe('structured schema (AI toolkit)', () => {
  it('only offers what the grid allows; masked column values are never listed', () => {
    const s = getStructuredSchema(fakeGrid());
    const p = s.properties!;
    expect((p.sort!.items!.properties!.colId.enum)).toEqual(['desk', 'trader', 'pnl']); // 'note' is not sortable
    expect(p.rowGroup!.items!.enum).toEqual(['desk']);
    expect(p.filter!.properties!.desk.properties!.values.items!.enum).toEqual(['FX', 'Rates']);
    expect(p.filter!.properties!.trader.properties!.values.items!.enum).toBeUndefined(); // PII not leaked
    expect(p.filter!.properties!.note).toBeDefined(); // plain text column: filterable by text
    expect(p.columnWidths!.items!.properties!.colId.enum).not.toContain('note');
  });

  it('exclude removes features from the schema', () => {
    const s = getStructuredSchema(fakeGrid(), { exclude: ['filter', 'columnSizing'] });
    expect(Object.keys(s.properties!)).toEqual(['sort', 'rowGroup', 'aggregation', 'hiddenColumns']);
  });

  it('applies a valid reply and rejects invented columns or actions', () => {
    const g = fakeGrid();
    const ok = applyAiGridState(g, { sort: [{ colId: 'pnl', sort: 'desc' }], filter: { desk: { type: 'set', values: ['FX'] } }, rowGroup: ['desk'] });
    expect(ok.ok).toBe(true);
    expect(g.colState().find((c) => c.colId === 'pnl')!.sort).toBe('desc');
    expect(g.getFilterModel()).toEqual({ desk: { filterType: 'set', values: ['FX'] } });
    expect(getAiGridState(g).rowGroup).toEqual(['desk']);
    const bad = applyAiGridState(g, '{"sort":[{"colId":"salary","sort":"desc"}],"deleteAllRows":true}');
    expect(bad.ok).toBe(false);
    expect(bad.errors.join(' ')).toMatch(/salary|deleteAllRows/);
    expect(applyAiGridState(g, 'not json').errors).toEqual(['The reply is not valid JSON']);
  });

  it('validateJson handles nested schemas', () => {
    expect(validateJson({ a: [1, 2] }, { type: 'object', properties: { a: { type: 'array', maxItems: 1, items: { type: 'integer' } } } })).toEqual(['$.a has more than 1 items']);
  });
});

/** A scripted LLM: returns the queued replies in order and records what it was sent. */
function scripted(replies: Array<{ text?: string; toolCalls?: AgentToolCall[] }>): LlmAdapter & { seen: unknown[] } {
  const seen: unknown[] = [];
  return { name: 'scripted', seen, chat: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); return replies.shift() ?? { text: 'done' }; } };
}

describe('agent harness', () => {
  it('runs tool calls, feeds results back, and returns the final answer', async () => {
    const g = fakeGrid();
    const events: string[] = [];
    const adapter = scripted([
      { toolCalls: [{ id: '1', name: 'query_grid', arguments: '{"groupBy":"desk","measure":"pnl","agg":"sum"}' }] },
      { text: 'FX made 17.' },
    ]);
    const agent = createAgent({ adapter, tools: gridTools(g), onEvent: (e) => events.push(e.type) });
    expect(await agent.send('Which desk made most?')).toBe('FX made 17.');
    const second = adapter.seen[1] as { messages: Array<{ role: string; content: string }> };
    const toolMsg = second.messages.find((m) => m.role === 'tool')!;
    expect(JSON.parse(toolMsg.content).table[0]).toEqual({ desk: 'FX', sum_pnl: 17 });
    expect(events).toEqual(['user', 'tool', 'assistant']);
  });

  it('invalid or unknown tool calls are refused before running and reported to the model', async () => {
    const run = vi.fn();
    const adapter = scripted([
      { toolCalls: [{ id: 'a', name: 'drop_table', arguments: {} }, { id: 'b', name: 'safe', arguments: { n: 'x' } }] },
      { text: 'ok' },
    ]);
    const agent = createAgent({ adapter, tools: [{ name: 'safe', description: 'd', parameters: { type: 'object', required: ['n'], properties: { n: { type: 'integer' } } }, run }] });
    await agent.send('go');
    expect(run).not.toHaveBeenCalled();
    const msgs = (adapter.seen[1] as { messages: Array<{ role: string; content: string }> }).messages.filter((m) => m.role === 'tool');
    expect(msgs[0].content).toMatch(/Unknown tool/);
    expect(msgs[1].content).toMatch(/Invalid arguments/);
  });

  it('masked columns cannot be queried by the agent', async () => {
    const adapter = scripted([{ toolCalls: [{ id: '1', name: 'query_grid', arguments: { groupBy: 'trader', measure: 'pnl', agg: 'sum' } }] }, { text: 'x' }]);
    await createAgent({ adapter, tools: gridTools(fakeGrid()) }).send('pnl by trader');
    const tool = (adapter.seen[1] as { messages: Array<{ role: string; content: string }> }).messages.find((m) => m.role === 'tool')!;
    expect(tool.content).toMatch(/masked/);
  });

  it('tools marked requiresApproval only run when the user approves', async () => {
    const run = vi.fn(() => 'done');
    const tool = { name: 'wipe', description: 'remove', parameters: { type: 'object' as const, properties: {} }, requiresApproval: true, run };
    const agent = createAgent({ adapter: scripted([{ toolCalls: [{ id: '1', name: 'wipe', arguments: {} }] }, { text: 'ok' }]), tools: [tool], approve: () => false });
    await agent.send('wipe it');
    expect(run).not.toHaveBeenCalled();
  });

  it('stops after maxTurns if the model keeps calling tools', async () => {
    const loop: LlmAdapter = { name: 'loop', chat: async () => ({ toolCalls: [{ id: 'x', name: 'get_grid_schema', arguments: {} }] }) };
    const reply = await createAgent({ adapter: loop, tools: gridTools(fakeGrid()), maxTurns: 3 }).send('loop');
    expect(reply).toMatch(/stopped after several steps/);
  });
});
