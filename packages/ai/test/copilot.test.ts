import { describe, it, expect, vi } from 'vitest';
import {
  parseGridCommand, applyGridActions, planCleaning, applyCleaning, Copilot, createGatewayProvider, validateEndpoint,
  createPromptStore, suggestPrompts, inferSchema, buildLlmContext, redactValue, type CommandColumn,
} from '../src/index';

const cols: CommandColumn[] = [
  { field: 'tradeId', headerName: 'Trade ID', type: 'text' },
  { field: 'desk', type: 'set', values: ['FX', 'Rates', 'Credit', 'Equities', 'Commodities'] },
  { field: 'region', type: 'set', values: ['EMEA', 'Americas', 'APAC'] },
  { field: 'pnl', headerName: 'P&L', type: 'number' },
  { field: 'notional', type: 'number' },
];

describe('grid command parser', () => {
  it.each([
    ['Only EMEA', ['region is EMEA']],
    ['Losing trades', ['P&L below 0']],
    ['Top 10 P&L', ['top 10 by P&L']],
    ['Group by desk', ['grouped by desk']],
    ['Desk FX or Rates, sort by pnl desc', ['desk is FX or Rates', 'sorted by P&L descending']],
    ['Reset view', ['reset filters, sorting and grouping']],
    ['notional over 5m', ['notional > 5,000,000']],
    ['Total P&L by region', ['grouped by region']],
  ])('%s', (text, desc) => {
    const p = parseGridCommand(text, cols);
    expect(p.kind).toBe('command');
    expect(p.descriptions).toEqual(desc);
  });
  it('routes questions and unknown requests to the copilot', () => {
    expect(parseGridCommand('Which desk made the most money?', cols).kind).toBe('question');
    expect(parseGridCommand('make me a sandwich', cols).kind).toBe('question');
    expect(parseGridCommand('EMEA trades that look risky', cols).kind).toBe('question');
    expect(parseGridCommand('Total P&L by region', cols).summary).toEqual({ measure: 'pnl', dimension: 'region', agg: 'sum' });
  });
  it('applies actions to a grid and undoes them', () => {
    const state: any = { filter: {}, sort: [], group: [], quick: '', hooks: new Map() };
    const leaves = [{ id: 'a', pnl: 5 }, { id: 'b', pnl: 50 }, { id: 'c', pnl: -10 }];
    const grid = {
      getFilterModel: () => ({ ...state.filter }), setFilterModel: (m: any) => (state.filter = m ?? {}),
      getSortModel: () => state.sort, setSortModel: (m: any) => (state.sort = m),
      getRowGroupColumns: () => state.group.map((c: string) => ({ colId: c })), setRowGroupColumns: (g: string[]) => (state.group = g),
      setQuickFilter: (t: string) => (state.quick = t), getGridOption: () => state.quick,
      addFilterHook: (id: string, fn: any) => (fn ? state.hooks.set(id, fn) : state.hooks.delete(id)),
      getFilteredSortedLeaves: () => leaves.filter((l) => [...state.hooks.values()].every((h: any) => h(l))),
      getCellValue: (n: any, c: string) => n[c], getDisplayedRowCount: () => 0,
    };
    const p = parseGridCommand('Desk FX or Rates, top 2 pnl', cols);
    const res = applyGridActions(grid, p.actions, p.descriptions);
    expect(state.filter.desk).toEqual({ filterType: 'set', values: ['FX', 'Rates'] });
    expect(res.rowCount).toBe(2);
    expect(state.sort).toEqual([{ colId: 'pnl', sort: 'desc' }]);
    res.undo();
    expect(state.filter).toEqual({});
    expect(state.hooks.size).toBe(0);
    expect(state.sort).toEqual([]);
  });
});

const messy = [
  { order: 'O-1', customer: 'acme corp', region: 'APAC', product: 'Swaps', qty: '1,200', price: 10 },
  { order: 'O-2', customer: 'Acme Corp', region: 'APAC', product: 'Swaps ', qty: 300, price: '12.5' },
  { order: 'O-3', customer: 'Acme Corp', region: 'APAC', product: 'Bonds', qty: 50, price: 9 },
  { order: 'O-4', customer: 'Stark Industries', region: 'emea', product: 'Bonds', qty: 10, price: 8 },
  { order: 'O-5', customer: 'Stark Industries', region: 'EMEA', product: 'Bonds', qty: 20, price: 8 },
  { order: 'O-6', customer: 'Stark  Industries', region: '', product: 'Swaps', qty: 30, price: 7 },
  { order: 'O-7', customer: 'Globex', region: 'Americas', product: 'Swaps', qty: 5, price: 7 },
  { order: 'O-8', customer: 'Globex', region: 'Americas', product: 'Options', qty: 6, price: 7 },
  { order: 'O-9', customer: 'Initech', region: 'EMEA', product: 'Options', qty: 6, price: 7 },
  { order: 'O-9', customer: 'Initech', region: 'EMEA', product: 'Options', qty: 6, price: 7 },
];

describe('cleaning agent', () => {
  it('proposes trim, numeric, spelling, fill and duplicate fixes without mutating input', () => {
    const before = JSON.stringify(messy);
    const plan = planCleaning(messy);
    expect(JSON.stringify(messy)).toBe(before);
    const rules = Object.fromEntries(plan.summary.map((s) => [s.rule, s.count]));
    expect(rules.trim).toBe(2);
    expect(rules.numeric).toBe(2);
    expect(rules.spelling).toBeGreaterThanOrEqual(2);
    expect(rules.fill).toBe(1);
    expect(rules.duplicates).toBe(1);
    expect(plan.fixes.find((f) => f.row === 5 && f.field === 'region')!.to).toBe('EMEA');
    expect(plan.fixes.find((f) => f.row === 0 && f.field === 'customer')!.to).toBe('Acme Corp');
  });
  it('applies an approved plan (all or per rule) and keeps the original for undo', () => {
    const plan = planCleaning(messy);
    const res = applyCleaning(messy, plan);
    expect(res.rows).toHaveLength(9);
    expect(res.rows[0]).toMatchObject({ customer: 'Acme Corp', qty: 1200 });
    expect(res.previous).toBe(messy);
    const only = applyCleaning(messy, plan, ['numeric']);
    expect(only.rows).toHaveLength(10);
    expect(only.rows[0].customer).toBe('acme corp');
    expect(only.rows[1].price).toBe(12.5);
  });
});

describe('copilot', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ tradeId: `T${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], pnl: i % 3 === 0 ? 900 + i : 100 + i, tradeDate: `2026-${String((i % 6) + 1).padStart(2, '0')}-10` }));
  const cp = new Copilot({ getRows: () => rows, noun: 'trades' });
  it('answers questions with text, a table and a chart', async () => {
    const r = await cp.ask('Which desk made the most money?');
    expect(r.source).toBe('local');
    expect((r.blocks[0] as any).text).toMatch(/^FX has the highest/);
    expect(r.blocks.some((b) => b.kind === 'chart')).toBe(true);
  });
  it('supports slash commands and agent switching', async () => {
    const help = await cp.ask('/help');
    expect((help.blocks[0] as any).rows.length).toBeGreaterThan(8);
    const sw = await cp.ask('/agent quality');
    expect(sw.effect).toEqual({ type: 'switchAgent', agent: 'quality' });
    expect((await cp.ask('/clear')).effect).toEqual({ type: 'clear' });
    expect((await cp.ask('/nope')).blocks[0].kind).toBe('error');
  });
  it('forecasts, finds anomalies, and proposes cleaning for approval', async () => {
    const f = await cp.ask('forecast pnl');
    const chart = f.blocks.find((b) => b.kind === 'chart') as any;
    expect(chart.spec.forecast).toBe(3);
    const a = await cp.ask('/anomalies');
    expect(a.blocks[0].kind).toBe('text');
    const q = new Copilot({ getRows: () => messy });
    const fix = await q.ask('fix all fixable issues', { agent: 'quality' });
    expect(fix.blocks.some((b) => b.kind === 'proposal')).toBe(true);
    expect(q.greet('quality').blocks.some((b) => b.kind === 'cards')).toBe(true);
  });
  it('supports cancellation', async () => {
    const ctrl = new AbortController();
    const p = cp.ask('summarize this data', { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toThrow(/Cancelled/);
  });
  it('sends only aggregates to a provider and discloses it', async () => {
    const complete = vi.fn().mockResolvedValue('Rates looks weakest.');
    const pc = new Copilot({ getRows: () => rows, provider: { name: 'Acme gateway', complete }, policy: { samplesPerField: 2 } });
    const r = await pc.ask('what is the meaning of these numbers for my bonus');
    expect(r.source).toBe('provider');
    expect(r.disclosure).toMatch(/No raw rows were sent/);
    const prompt = complete.mock.calls[0][0] as string;
    expect(prompt).not.toContain('T17');
    expect(prompt).toContain('Redacted samples of tradeId');
  });
});

describe('providers & prompts', () => {
  it('validates endpoints', () => {
    expect(validateEndpoint('http://example.com/ai').ok).toBe(false);
    expect(validateEndpoint('https://user:pw@example.com/ai').ok).toBe(false);
    expect(validateEndpoint('http://localhost:3000/ai').ok).toBe(true);
    expect(validateEndpoint('ws://feed.example.com', 'ws').ok).toBe(false);
    expect(validateEndpoint('wss://feed.example.com', 'ws').ok).toBe(true);
    expect(() => createGatewayProvider({ name: 'x', endpoint: 'ftp://x' })).toThrow();
  });
  it('gateway posts question, context and policy', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ answer: 'ok' }) });
    vi.stubGlobal('fetch', fetchMock);
    const g = createGatewayProvider({ name: 'GW', endpoint: 'https://gw.example.com/ask' });
    await expect(g.complete('Data summary:\nRows: 3\n\nQuestion: hi')).resolves.toBe('ok');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).toEqual({ question: 'hi', context: 'Rows: 3', policy: { rawRows: false, samplesPerField: 0, redacted: true } });
    vi.unstubAllGlobals();
  });
  it('stores saved prompts with dedupe and removal; suggests grouped prompts', () => {
    const mem = new Map<string, string>();
    const s = createPromptStore('t', { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) });
    s.add('Top 10 P&L');
    s.add('top 10 p&l');
    s.add('Only EMEA');
    expect(s.list()).toEqual(['Only EMEA', 'top 10 p&l']);
    expect(s.remove('Only EMEA')).toEqual(['top 10 p&l']);
    const groups = suggestPrompts(inferSchema([{ desk: 'FX', pnl: 1, d: '2026-01-01' }, { desk: 'Rates', pnl: 2, d: '2026-02-01' }, { desk: 'FX', pnl: 3, d: '2026-03-01' }]));
    expect(groups.map((g) => g.category)).toContain('Data quality');
  });
  it('redacts sample values', () => {
    expect(redactValue('Stark Industries')).toBe('S••••••••••••s (16)');
    expect(redactValue('ann@corp.com')).toBe('a•••@•••.com');
    expect(buildLlmContext([{ name: 'Alice Smith', v: 1 }], undefined, { samplesPerField: 1 })).not.toContain('Alice');
  });
});
