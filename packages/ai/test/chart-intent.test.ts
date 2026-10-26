import { describe, it, expect } from 'vitest';
import { Copilot, chartTypeFromText } from '../src/copilot';

const rows = Array.from({ length: 120 }, (_, i) => ({
  desk: ['FX', 'Rates', 'Credit'][i % 3], region: ['EMEA', 'APAC'][i % 2], trader: `T${i % 5}`,
  pnl: (i % 7) * 1000 - 2500, notional: 1000 + i * 10, tradeDate: `2026-0${1 + (i % 6)}-1${i % 9}`,
}));
const chartOf = async (q: string) => {
  const r = await new Copilot({ getRows: () => rows }).ask(q, { agent: 'analyst' });
  const b = r.blocks.find((x) => x.kind === 'chart');
  return b && b.kind === 'chart' ? b.spec : null;
};

describe('Copilot chart building', () => {
  it('maps type words', () => {
    expect(chartTypeFromText('show it as a doughnut')).toBe('donut');
    expect(chartTypeFromText('100% stacked bar please')).toBe('normalizedBar');
    expect(chartTypeFromText('box plot of salary')).toBe('boxPlot');
  });
  it('builds the requested type for one breakdown', async () => {
    const s = await chartOf('Show P&L by desk as a donut chart');
    expect(s?.type).toBe('donut');
    expect(s?.categoryKey).toBe('desk');
    expect(s?.data).toHaveLength(3);
  });
  it('pivots two breakdowns for a heatmap', async () => {
    const s = await chartOf('heatmap of notional by desk and region');
    expect(s?.type).toBe('heatmap');
    expect(s?.series.map((x) => x.key).sort()).toEqual(['APAC', 'EMEA']);
  });
  it('keeps raw rows for a box plot and charts time for a line', async () => {
    expect((await chartOf('box plot of pnl by desk'))?.data).toHaveLength(120);
    expect((await chartOf('chart pnl over time as a line'))?.categoryKey).toBe('month');
  });
  it('counts when asked how many', async () => {
    const s = await chartOf('chart number of trades by region as a pie');
    expect(s?.type).toBe('pie');
    expect(s?.data.reduce((a, d) => a + Number(d.count), 0)).toBe(120);
  });
});
