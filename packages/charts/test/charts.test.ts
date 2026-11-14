import { describe, it, expect, vi } from 'vitest';
import { createChart, createChartToolbar, CHART_TYPES, niceTicks, histogramBins, stack, waterfall, treemap, aggregateBy, compactNumber, type ChartType } from '../src/index';

const data = [
  { desk: 'FX', pnl: 120, risk: 40, trades: 9 },
  { desk: 'Rates', pnl: -30, risk: 70, trades: 4 },
  { desk: 'Credit', pnl: 60, risk: 20, trades: 6 },
];

describe('transforms', () => {
  it('nice ticks span the domain', () => {
    expect(niceTicks(0, 97)).toEqual([0, 20, 40, 60, 80, 100]);
    const t = niceTicks(-30, 120);
    expect(t[0]).toBeLessThanOrEqual(-30);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(120);
  });
  it('bins, stacks, waterfalls and treemaps', () => {
    const bins = histogramBins([1, 2, 2, 3, 10], 3);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(5);
    expect(stack([[1, -2], [3, -4]])).toEqual([[[0, 1], [-2, 0]], [[1, 4], [-6, -2]]]);
    const wf = waterfall(['a', 'b'], [10, -4]);
    expect(wf.at(-1)).toMatchObject({ kind: 'total', end: 6 });
    const rects = treemap([6, 3, 1], { x: 0, y: 0, w: 100, h: 100 });
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    expect(Math.round(area)).toBe(10000);
    expect(Math.round(rects[0].w * rects[0].h)).toBe(6000);
  });
  it('aggregates rows by category', () => {
    const out = aggregateBy([{ c: 'a', v: 1 }, { c: 'a', v: 3 }, { c: 'b', v: '2' }], 'c', [{ key: 'v', agg: 'sum' }]);
    expect(out).toEqual([{ c: 'a', v: 4 }, { c: 'b', v: 2 }]);
    expect(compactNumber(1_250_000)).toBe('1.3M');
  });
});

describe('chart rendering', () => {
  it.each(CHART_TYPES.map((t) => t.value))('renders %s without errors and with accessible labels', (type) => {
    const host = document.createElement('div');
    document.body.append(host);
    const chart = createChart(host, { type: type as ChartType, data, categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L' }, { key: 'risk', name: 'Risk' }, { key: 'trades' }], title: 'Desk P&L', width: 500 });
    expect(host.querySelector('svg')!.getAttribute('aria-label')).toContain('Desk P&L');
    expect(host.querySelectorAll('.agc-mark').length).toBeGreaterThan(0);
    expect(host.querySelector('table caption')!.textContent).toBe('Desk P&L');
    chart.destroy();
    expect(host.childElementCount).toBe(0);
  });
  it('shows an empty state', () => {
    const host = document.createElement('div');
    createChart(host, { type: 'column', data: [], categoryKey: 'desk', series: [{ key: 'pnl' }], emptyText: 'Nothing yet' });
    expect(host.querySelector<HTMLElement>('.agc-empty')!.hidden).toBe(false);
    expect(host.textContent).toContain('Nothing yet');
  });
  it('fires point clicks (mouse and keyboard) for cross-filtering and dims others', () => {
    const host = document.createElement('div');
    const onPointClick = vi.fn();
    const chart = createChart(host, { type: 'column', data, categoryKey: 'desk', series: [{ key: 'pnl' }], onPointClick, width: 400 });
    const marks = host.querySelectorAll<SVGElement>('.agc-mark');
    marks[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(onPointClick).toHaveBeenCalledWith(expect.objectContaining({ category: 'Rates', value: -30 }));
    marks[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(onPointClick).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'Credit' }));
    expect(marks[0].getAttribute('role')).toBe('button');
    chart.update({ selectedCategory: 'FX' });
    expect(host.querySelectorAll('.agc-dim').length).toBe(2);
  });
  it('legend toggles series visibility', () => {
    const host = document.createElement('div');
    createChart(host, { type: 'column', data, categoryKey: 'desk', series: [{ key: 'pnl' }, { key: 'risk' }], width: 400 });
    expect(host.querySelectorAll('.agc-mark').length).toBe(6);
    host.querySelector<HTMLButtonElement>('button.agc-legend-item')!.click();
    expect(host.querySelectorAll('.agc-mark').length).toBe(3);
  });
  it('toolbar has an inline "Chart:" label bound to the selector', () => {
    const host = document.createElement('div');
    const onTypeChange = vi.fn();
    const tb = createChartToolbar(host, { value: 'line', onTypeChange, actions: [{ label: 'Export SVG', onClick: () => {} }] });
    const label = host.querySelector('label.agc-field')!;
    expect(label.textContent).toContain('Chart:');
    const sel = label.querySelector('select')!;
    expect(sel.value).toBe('line');
    sel.value = 'pie';
    sel.dispatchEvent(new Event('change'));
    expect(onTypeChange).toHaveBeenCalledWith('pie');
    expect(tb.el.getAttribute('role')).toBe('toolbar');
  });
});

describe('pie charts with negative values', () => {
  it('say how many values are not shown instead of dropping them silently', () => {
    const host = document.createElement('div');
    document.body.append(host);
    createChart(host, { type: 'donut', categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L' }], width: 500, height: 320,
      data: [{ desk: 'FX', pnl: 10 }, { desk: 'Rates', pnl: -4 }, { desk: 'Credit', pnl: -1 }] });
    expect(host.textContent).toContain('2 negative values are not shown');
    expect(host.textContent).toContain('P&L (positive)');
    expect(host.textContent).toContain('Rates (negative, not shown)');
    host.remove();
  });
});
