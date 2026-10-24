import { describe, it, expect, vi } from 'vitest';
import { compact, moveItem, resizeItem, addItem, stackLayout, collides, runQuery, formatKpi, kpiDelta, CrossFilterState, parseDashboard, serializeDashboard, type LayoutItem } from '../src/index';

const L: LayoutItem[] = [
  { i: 'a', x: 0, y: 0, w: 6, h: 2 },
  { i: 'b', x: 6, y: 0, w: 6, h: 2 },
  { i: 'c', x: 0, y: 5, w: 12, h: 3 },
];
const overlaps = (l: LayoutItem[]) => l.some((a) => l.some((b) => collides(a, b)));

describe('layout engine', () => {
  it('compacts vertically and deterministically', () => {
    const out = compact(L);
    expect(out.find((x) => x.i === 'c')!.y).toBe(2);
    expect(compact(out)).toEqual(out);
  });
  it('moves with push-down and never overlaps', () => {
    const out = moveItem(compact(L), 'c', 0, 0);
    expect(out.find((x) => x.i === 'c')!.y).toBe(0);
    expect(out.find((x) => x.i === 'a')!.y).toBe(3);
    expect(overlaps(out)).toBe(false);
  });
  it('resizes within constraints', () => {
    const out = resizeItem(compact([{ ...L[0], minW: 3, maxW: 8 }, L[1], L[2]]), 'a', 20, 4);
    expect(out.find((x) => x.i === 'a')!.w).toBe(8);
    expect(overlaps(out)).toBe(false);
  });
  it('places new items in the first free spot and stacks for mobile', () => {
    const out = addItem(compact([L[0]]), { i: 'n', w: 6, h: 2 });
    expect(out.find((x) => x.i === 'n')).toMatchObject({ x: 6, y: 0 });
    const stacked = stackLayout(compact(L), 1);
    expect(stacked.map((x) => [x.i, x.y, x.w])).toEqual([['a', 0, 1], ['b', 2, 1], ['c', 4, 1]]);
  });
});

describe('query engine', () => {
  const rows = [
    { desk: 'FX', region: 'EMEA', pnl: 10 }, { desk: 'FX', region: 'APAC', pnl: 30 }, { desk: 'Rates', region: 'EMEA', pnl: -5 },
  ];
  it('filters, groups, aggregates, sorts and limits', () => {
    expect(runQuery(rows, { filters: [{ field: 'pnl', op: '>', value: 0 }] }).length).toBe(2);
    const g = runQuery(rows, { groupBy: ['desk'], measures: [{ field: 'pnl', agg: 'sum', as: 'pnl' }, { field: 'pnl', agg: 'count' }], sort: [{ field: 'pnl', dir: 'desc' }], limit: 1 });
    expect(g).toEqual([{ desk: 'FX', pnl: 40, count: 2 }]);
    expect(runQuery(rows, { filters: [{ field: 'region', op: 'in', value: ['APAC'] }] })[0].pnl).toBe(30);
  });
});

describe('KPI formatting', () => {
  it('formats numbers, currency, percent, compact and deltas', () => {
    expect(formatKpi(1234.5, 'number', { locale: 'en-US' })).toBe('1,234.5');
    expect(formatKpi(2_500_000, 'currency', { currency: 'USD', locale: 'en-US' })).toBe('$2.5M');
    expect(formatKpi(0.1234, 'percent', { locale: 'en-US' })).toBe('12.3%');
    expect(formatKpi(15300, 'compact', { locale: 'en-US' })).toBe('15.3K');
    expect(formatKpi(null)).toBe('—');
    expect(kpiDelta(110, 100)).toMatchObject({ direction: 'up', pct: 0.1 });
    expect(kpiDelta(90, 100)!.label).toContain('▼');
  });
});

describe('cross filter', () => {
  it('toggles, removes and clears with notifications; source widget keeps context', () => {
    const cf = new CrossFilterState();
    const fn = vi.fn();
    cf.subscribe(fn);
    cf.toggle('desk', 'FX', 'chart1');
    cf.toggle('region', 'EMEA', 'chart2');
    const rows = [{ desk: 'FX', region: 'EMEA' }, { desk: 'FX', region: 'APAC' }, { desk: 'Rates', region: 'EMEA' }];
    expect(cf.apply(rows).length).toBe(1);
    expect(cf.apply(rows, 'chart1').length).toBe(2);
    cf.remove('region', 'EMEA');
    expect(cf.list()).toEqual([{ field: 'desk', values: ['FX'], source: 'chart1' }]);
    cf.clear();
    expect(cf.list()).toEqual([]);
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('state', () => {
  it('round-trips and rejects malformed state', () => {
    const s = { version: 1 as const, layout: compact(L), widgets: [{ id: 'a', type: 'kpi' as const, title: 'A' }, { id: 'b', type: 'chart' as const, title: 'B' }], filters: [{ field: 'desk', values: ['FX'] }] };
    const back = parseDashboard(serializeDashboard(s))!;
    expect(back.layout.map((l) => l.i)).toEqual(['a', 'b']);
    expect(back.filters).toEqual(s.filters);
    expect(parseDashboard('{"version":2}')).toBeNull();
    expect(parseDashboard('not json')).toBeNull();
    expect(parseDashboard(JSON.stringify({ ...s, widgets: [{ id: 'x', type: 'evil', title: 't' }] }))).toBeNull();
  });
});
