import { describe, it, expect, vi } from 'vitest';
import {
  linearRegression, holtForecast, nextLabels, recommendCharts, explainChart, createChart, createSparkline,
  sparklineRenderer, createChartStudio, looksLikeTime,
} from '../src/index';

const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map((m, i) => ({ month: m, pnl: 10 + i * 2, trades: 1000 + i * 40 }));

describe('statistics', () => {
  it('fits a regression and forecasts with a widening interval', () => {
    const r = linearRegression([1, 3, 5, 7]);
    expect(r.slope).toBeCloseTo(2);
    expect(r.r2).toBeCloseTo(1);
    const fc = holtForecast([10, 12, 14, 16, 18], 3);
    expect(fc).toHaveLength(3);
    expect(fc[0].value).toBeGreaterThan(18);
    expect(fc[2].high - fc[2].low).toBeGreaterThanOrEqual(fc[0].high - fc[0].low);
  });
  it('continues period labels', () => {
    expect(nextLabels(['2026-11', '2026-12'], 2)).toEqual(['2027-01', '2027-02']);
    expect(nextLabels(['Q3 2026', 'Q4 2026'], 1)).toEqual(['Q1 2027']);
    expect(nextLabels(['a'], 2)).toEqual(['+1', '+2']);
    expect(looksLikeTime(months.map((m) => m.month))).toBe(true);
  });
});

describe('recommendations & explanations', () => {
  it('prefers a line for time series and combo for mismatched scales', () => {
    const recs = recommendCharts(months, 'month', ['pnl']);
    expect(recs[0].type).toBe('line');
    const desks = ['FX', 'Rates', 'Credit', 'Equities'].map((d, i) => ({ desk: d, pnl: 4e7 + i * 1e6, trades: 3000 + i * 100 }));
    const r2 = recommendCharts(desks, 'desk', ['pnl', 'trades']);
    expect(r2[0].type).toBe('combo');
    expect(r2.every((r) => r.reason.length > 10 && r.score > 0 && r.score < 100)).toBe(true);
    const neg = recommendCharts([{ d: 'a', v: -1 }, { d: 'b', v: 3 }, { d: 'c', v: 2 }], 'd', ['v']);
    expect(neg.find((r) => r.type === 'pie')).toBeUndefined();
  });
  it('explains trend and forecast', () => {
    const text = explainChart({ type: 'line', data: months, categoryKey: 'month', series: [{ key: 'pnl', name: 'P&L' }], forecast: 3 });
    expect(text).toMatch(/Highest: 2026-06/);
    expect(text).toMatch(/rising/);
    expect(text).toMatch(/Forecast: 2026-07/);
    expect(explainChart({ type: 'gauge', data: [{ k: 'f', v: 52 }], categoryKey: 'k', series: [{ key: 'v', name: 'Fill rate' }], target: 60, max: 100 })).toMatch(/below the 60 target/);
  });
});

describe('smart overlays render', () => {
  it('draws trend, forecast band, highlights and a reference line', () => {
    const host = document.createElement('div');
    createChart(host, { type: 'line', data: months, categoryKey: 'month', series: [{ key: 'pnl' }], width: 600, trendline: true, forecast: 3, highlights: true, referenceLines: [{ value: 0, label: 'Break-even' }] });
    expect(host.querySelector('.agc-trend')).toBeTruthy();
    expect(host.querySelector('.agc-forecast-band')).toBeTruthy();
    expect(host.querySelectorAll('.agc-dot-forecast').length).toBe(3);
    expect(host.textContent).toContain('High');
    expect(host.textContent).toContain('Low');
    expect(host.querySelector('.agc-reference-label')!.textContent).toBe('Break-even');
    expect(host.textContent).toContain('2026-09');
  });
  it('gauge shows target and threshold bands; radar normalises', () => {
    const host = document.createElement('div');
    createChart(host, { type: 'gauge', data: [{ k: 'Fill', v: 54 }], categoryKey: 'k', series: [{ key: 'v' }], width: 400, max: 100, target: 60, thresholds: [{ from: 0, to: 40, tone: 'bad' }, { from: 40, to: 60, tone: 'warn' }, { from: 60, to: 100, tone: 'good' }] });
    expect(host.querySelectorAll('.agc-gauge-band').length).toBe(3);
    expect(host.querySelector('.agc-gauge-target')).toBeTruthy();
    expect(host.textContent).toContain('Target 60');
    const r = document.createElement('div');
    createChart(r, { type: 'radar', normalize: true, width: 400, categoryKey: 'm', data: [{ m: 'P&L', fx: 50, rates: 100 }, { m: 'Trades', fx: 4000, rates: 2000 }, { m: 'Win %', fx: 0.6, rates: 0.3 }], series: [{ key: 'fx' }, { key: 'rates' }] });
    const labels = [...r.querySelectorAll('.agc-mark')].map((m) => m.querySelector('title')?.textContent ?? '');
    expect(labels.some((l) => l.includes('100 / 100'))).toBe(true);
  });
  it('plots secondary-axis series and 100% stacks', () => {
    const host = document.createElement('div');
    createChart(host, { type: 'combo', data: months, categoryKey: 'month', series: [{ key: 'pnl' }, { key: 'trades' }], secondaryAxis: ['trades'], width: 600 });
    expect(host.querySelectorAll('.agc-axis-secondary').length).toBeGreaterThan(2);
    const n = document.createElement('div');
    createChart(n, { type: 'normalizedColumn', data: months, categoryKey: 'month', series: [{ key: 'pnl' }, { key: 'trades' }], width: 600 });
    expect(n.textContent).toContain('100%');
  });
});

describe('sparklines', () => {
  it('renders a labelled sparkline and a grid renderer', () => {
    const s = createSparkline([1, 2, 3, 2.5, 4]);
    expect(s.getAttribute('aria-label')).toMatch(/Trend up 300.0%/);
    const cell = sparklineRenderer()({ value: [5, 4, 3] });
    expect(cell.querySelector('svg')!.getAttribute('aria-label')).toMatch(/Trend down/);
  });
});

describe('chart studio', () => {
  it('has an inline Chart: selector, toggles overlays, explains, picks best fit and exports SVG', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const download = vi.fn();
    const onChange = vi.fn();
    const st = createChartStudio(host, { chart: { type: 'column', data: months, categoryKey: 'month', series: [{ key: 'pnl', name: 'P&L' }], width: 600 }, download, onChange });
    const label = host.querySelector('label.agc-field-label')!;
    expect(label.textContent).toBe('Chart:');
    expect((host.querySelector(`#${(label as HTMLLabelElement).htmlFor}`) as HTMLSelectElement).value).toBe('column');
    const btn = (t: string) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === t)!;
    btn('Trend').click();
    expect(host.querySelector('.agc-trend')).toBeTruthy();
    expect(btn('Trend').getAttribute('aria-pressed')).toBe('true');
    btn('Forecast').click();
    expect(host.querySelector('.agc-forecast-line')).toBeTruthy();
    btn('Explain').click();
    expect(host.querySelector('.agc-note')!.textContent).toMatch(/Column chart of P&L/);
    btn('Best fit').click();
    expect(st.options.type).toBe('line');
    expect(host.querySelector('.agc-note')!.textContent).toMatch(/Best fit: Line/);
    btn('Show data').click();
    expect(host.querySelector('.agc-data-table')).toBeTruthy();
    btn('SVG').click();
    expect(download).toHaveBeenCalledWith('chart.svg', expect.any(Blob));
    expect(onChange).toHaveBeenCalled();
    st.destroy();
    expect(host.childElementCount).toBe(0);
  });
});
