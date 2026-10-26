import { describe, it, expect, vi } from 'vitest';
import { inferSchema, dataQuality, generateInsights, suggestCharts, answerQuestion, sanitizeQuestion, createOpenAICompatibleProvider, askWithProvider, buildLlmContext, MAX_QUESTION_LENGTH } from '../src/index';

const rows = Array.from({ length: 120 }, (_, i) => ({
  tradeId: `T${i}`,
  desk: ['FX', 'Rates', 'Credit', 'Equities'][i % 4],
  region: ['EMEA', 'APAC', 'Americas'][i % 3],
  pnl: (i % 4 === 0 ? 1000 : 100) + i,
  notional: 1000 * (i + 1),
  date: `2026-${String((i % 6) + 1).padStart(2, '0')}-15`,
}));

describe('schema & quality', () => {
  it('infers measures, dimensions, dates and ids', () => {
    const s = inferSchema(rows);
    expect(s.measures).toEqual(expect.arrayContaining(['pnl', 'notional']));
    expect(s.dimensions).toEqual(expect.arrayContaining(['desk', 'region']));
    expect(s.dates).toEqual(['date']);
    expect(s.fields.find((f) => f.key === 'tradeId')!.kind).toBe('id');
  });
  it('flags missing values, duplicates and outliers', () => {
    const dirty = [...rows, { ...rows[0] }, { ...rows[1], pnl: null }, { ...rows[2], tradeId: 'T999', pnl: 9e9 }];
    const issues = dataQuality(dirty);
    expect(issues[0].severity).toBe('error');
    expect(issues.map((i) => i.title).join('\n')).toMatch(/duplicate tradeId/);
    expect(issues.some((i) => i.title.includes('pnl') && i.title.includes('missing'))).toBe(true);
    expect(issues.some((i) => i.title.includes('extreme'))).toBe(true);
  });
});

describe('insights & charts', () => {
  it('produces explainable insights and chart suggestions', () => {
    const ins = generateInsights(rows);
    expect(ins.some((i) => i.kind === 'breakdown' && i.title.includes('FX'))).toBe(true);
    expect(ins.some((i) => i.kind === 'trend')).toBe(true);
    const charts = suggestCharts(rows);
    expect(charts.length).toBeGreaterThan(2);
    charts.forEach((c) => expect(c.rationale.length).toBeGreaterThan(5));
  });
});

describe('questions', () => {
  it('answers grouped, top-N, trend and scalar questions offline', () => {
    const a = answerQuestion('which desk made the most money?', rows);
    expect(a.ok).toBe(true);
    expect(a.text).toMatch(/^FX has the highest/);
    const b = answerQuestion('top 2 region by notional', rows);
    expect(b.table!.length).toBe(2);
    const c = answerQuestion('pnl over time', rows);
    expect(c.chart!.type).toBe('line');
    expect(answerQuestion('average pnl', rows).text).toMatch(/^Average P&L/);
    expect(answerQuestion('how many rows', rows).text).toBe('There are 120 rows.');
  });
  it('declines unsupported questions with suggestions', () => {
    const r = answerQuestion('what is the meaning of life', rows);
    expect(r.ok).toBe(false);
    expect(r.followUps.length).toBeGreaterThan(0);
  });
  it('sanitises and limits input', () => {
    expect(sanitizeQuestion('a\u0000b\n c')).toBe('a b c');
    expect(sanitizeQuestion('x'.repeat(1000)).length).toBe(MAX_QUESTION_LENGTH);
  });
});

describe('provider', () => {
  it('rejects insecure endpoints', () => {
    expect(() => createOpenAICompatibleProvider({ endpoint: 'http://evil.example/v1', model: 'm' })).toThrow(/https/);
    expect(() => createOpenAICompatibleProvider({ endpoint: 'http://localhost:8080/v1/chat/completions', model: 'm' })).not.toThrow();
  });
  it('sends aggregates only and falls back offline on failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal('fetch', fetchMock);
    const p = createOpenAICompatibleProvider({ endpoint: 'https://llm.example/v1/chat/completions', model: 'm', apiKey: 'k' });
    const ans = await askWithProvider(p, 'total pnl by desk', rows);
    expect(ans.source).toBe('offline');
    expect(ans.text).toContain('HTTP 401');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[1].content).not.toContain('T17');
    expect(buildLlmContext(rows)).toContain('Sum of pnl by desk');
    vi.unstubAllGlobals();
  });
});
