import { describe, it, expect } from 'vitest';
import { createChart } from '../src';

const flows = [
  { from: 'Client deposits', to: 'Bank A', amount: 120 },
  { from: 'Client deposits', to: 'Bank B', amount: 80 },
  { from: 'Bank A', to: 'Holding Co', amount: 90 },
  { from: 'Bank B', to: 'Holding Co', amount: 50 },
  { from: 'Bank A', to: 'Offshore SPV', amount: 30 },
  { from: 'Bank A', to: 'Holding Co', amount: 10 }, // duplicate link: summed
  { from: 'Holding Co', to: 'Client deposits', amount: 5 }, // would close a loop: dropped
  { from: 'Bank B', to: 'Nowhere', amount: 0 }, // zero flow: dropped
];

function draw(extra: Record<string, unknown> = {}) {
  const host = document.createElement('div');
  document.body.append(host);
  const chart = createChart(host, { type: 'sankey', data: flows, categoryKey: 'from', targetKey: 'to', series: [{ key: 'amount', name: 'Amount' }], width: 600, height: 320, ...extra });
  return { host, chart };
}

describe('sankey chart', () => {
  it('draws one node per entity and one band per aggregated flow', () => {
    const { host, chart } = draw();
    expect(host.querySelectorAll('.agc-sankey-node').length).toBe(5);
    expect(host.querySelectorAll('.agc-sankey-link').length).toBe(5);
    const titles = [...host.querySelectorAll('.agc-sankey-link title')].map((t) => t.textContent);
    expect(titles).toContain('Bank A → Holding Co: 100 (76.9% of Bank A)');
    expect(titles.some((t) => t!.startsWith('Holding Co → Client deposits'))).toBe(false);
    expect(host.querySelector('svg')!.getAttribute('aria-label')).toBe('Chart: Sankey chart with 5 flows between 5 nodes');
    chart.destroy();
  });

  it('lays out columns left to right and conserves flow widths', () => {
    const { host, chart } = draw();
    const node = (name: string) => [...host.querySelectorAll<SVGRectElement>('.agc-sankey-node')].find((r) => r.querySelector('title')!.textContent!.startsWith(`${name}:`))!;
    const x = (n: string) => Number(node(n).getAttribute('x'));
    const h = (n: string) => Number(node(n).getAttribute('height'));
    expect(x('Client deposits')).toBeLessThan(x('Bank A'));
    expect(x('Bank A')).toBeLessThan(x('Holding Co'));
    expect(x('Holding Co')).toBe(x('Offshore SPV')); // sinks share the last column
    // node height is proportional to throughput: Bank A carries 130, Bank B 80
    expect(h('Bank A') / h('Bank B')).toBeCloseTo(130 / 80, 1);
    chart.destroy();
  });

  it('has an accessible data table of flows and keyboard-reachable marks when clickable', () => {
    const clicks: string[] = [];
    const { host, chart } = draw({ onPointClick: (p: { category: string }) => clicks.push(p.category) });
    const rows = [...host.querySelectorAll('table.agc-sr-only tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent));
    expect(rows[0]).toEqual(['Client deposits', 'Bank A', '120']);
    expect(host.querySelectorAll('table.agc-sr-only thead th').length).toBe(3);
    const link = host.querySelector<SVGElement>('.agc-sankey-link')!;
    expect(link.getAttribute('tabindex')).toBe('0');
    const source = link.getAttribute('aria-label')!.split(' → ')[0];
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(clicks).toEqual([source]);
    chart.destroy();
  });

  it('without a target field, flows go from each category to each series', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const chart = createChart(host, { type: 'sankey', data: [{ desk: 'FX', pnl: 10, fees: 2 }, { desk: 'Rates', pnl: 5, fees: 1 }], categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L' }, { key: 'fees', name: 'Fees' }], width: 400, height: 200 });
    expect(host.querySelectorAll('.agc-sankey-link').length).toBe(4);
    expect(host.querySelectorAll('.agc-sankey-node').length).toBe(4);
    chart.destroy();
  });
});
