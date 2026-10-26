import { describe, it, expect } from 'vitest';
import { createChart, CHART_TYPES, CHART_GROUPS } from '../src';

const data = ['FX', 'Rates', 'Credit', 'FX', 'Rates', 'Equities'].map((desk, i) => ({ desk, pnl: (i + 1) * 100 - 150, notional: 1000 + i * 250, trades: i + 2 }));

describe('chart types', () => {
  it('offers at least 20 types, every one in exactly one gallery group', () => {
    expect(CHART_TYPES.length).toBeGreaterThanOrEqual(20);
    const grouped = CHART_GROUPS.flatMap((g) => g.types);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(CHART_TYPES.map((t) => t.value).sort());
  });
  it.each(CHART_TYPES.map((t) => t.value))('%s renders marks without throwing', (type) => {
    const host = document.createElement('div');
    document.body.append(host);
    const chart = createChart(host, { type, data, categoryKey: 'desk', series: [{ key: 'pnl' }, { key: 'notional' }], width: 480, height: 300 });
    expect(host.querySelectorAll('svg *').length).toBeGreaterThan(2);
    chart.destroy();
  });
});
