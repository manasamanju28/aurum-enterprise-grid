import { describe, it, expect } from 'vitest';
import { compileCalc, FormulaSyntaxError, buildDataset, datasetFields, createReportStore, reportTools, validateReport, type DataModel, type ReportState } from '../src/index';

const model = (): DataModel => ({
  sources: [
    { name: 'trades', rows: [
      { id: 'T1', cpty: 'Barclays', qty: 10, price: 2, pnl: 5 },
      { id: 'T2', cpty: 'HSBC', qty: 3, price: 4, pnl: -2 },
      { id: 'T3', cpty: 'Barclays', qty: 1, price: 1, pnl: 0 },
    ] },
    { name: 'counterparties', rows: [{ name: 'Barclays', rating: 'A', country: 'GB' }, { name: 'HSBC', rating: 'AA', country: 'GB' }] },
    { name: 'countries', rows: [{ code: 'GB', region: 'EMEA' }] },
  ],
  relationships: [
    { from: { source: 'trades', field: 'cpty' }, to: { source: 'counterparties', field: 'name' } },
    { from: { source: 'counterparties', field: 'country' }, to: { source: 'countries', field: 'code' } },
  ],
  calculated: [{ name: 'notional', formula: 'qty * price' }, { name: 'result', formula: 'IF(pnl < 0, "Loss", IF(pnl = 0, "Flat", "Profit"))' }],
});

describe('calculated fields (safe formulas, no eval)', () => {
  it('arithmetic, comparisons, functions and [bracketed names]', () => {
    expect(compileCalc('qty * price + 1').evaluate({ qty: 2, price: 3 })).toBe(7);
    expect(compileCalc('ROUND([unit price] / 3, 2)').evaluate({ 'unit price': 10 })).toBe(3.33);
    expect(compileCalc('pnl > 0 AND desk = "FX"').evaluate({ pnl: 1, desk: 'FX' })).toBe(true);
    expect(compileCalc('CONCAT(UPPER(a), "-", b)').evaluate({ a: 'x', b: 1 })).toBe('X-1');
    expect(compileCalc('DIVIDE(a, b, 0)').evaluate({ a: 1, b: 0 })).toBe(0);
    expect(compileCalc('a / b').evaluate({ a: 1, b: 0 })).toBeNull();
  });
  it('clear errors for bad input; cannot reach JavaScript', () => {
    expect(() => compileCalc('qty * (price')).toThrow(FormulaSyntaxError);
    expect(() => compileCalc('EVAL("1")')).toThrow(/Unknown function EVAL/);
    expect(() => compileCalc('constructor.constructor("x")()')).toThrow(FormulaSyntaxError);
    expect(() => compileCalc('qty * prise', ['qty', 'price'])).toThrow(/Unknown field: prise/);
    expect(compileCalc('__proto__').evaluate({})).toBeUndefined();
    expect(compileCalc('constructor').evaluate({ a: 1 })).toBeUndefined();
    expect(compileCalc('toString').evaluate({})).toBeUndefined();
  });
});

describe('data model joins', () => {
  it('joins related sources transitively and adds calculated fields', () => {
    const rows = buildDataset(model(), 'trades');
    expect(rows[0]).toMatchObject({ id: 'T1', 'counterparties.rating': 'A', 'counterparties.countries.region': 'EMEA', notional: 20, result: 'Profit' });
    expect(rows[1].result).toBe('Loss');
    expect(() => buildDataset({ ...model(), calculated: [{ name: '__proto__', formula: '1' }] }, 'trades')).toThrow(/can't be used/);
    expect(datasetFields(model(), 'trades')).toEqual(expect.arrayContaining(['counterparties.rating', 'notional', 'result']));
  });
});

describe('report store and AI report tools', () => {
  const initial = (): ReportState => ({ version: 2, title: 'Book', base: 'trades', activePage: 'p1', pages: [{ id: 'p1', title: 'Overview', filters: [], widgets: [], layout: [] }] });

  it('page filters apply to every widget on the page', () => {
    const store = createReportStore(model(), initial());
    const t = Object.fromEntries(reportTools(store).map((x) => [x.name, x]));
    t.set_page_filters.run({ filters: [{ field: 'counterparties.rating', op: '=', value: 'A' }] });
    expect(store.rows().map((r) => r.id)).toEqual(['T1', 'T3']);
    const q = t.query_data.run({ groupBy: 'result', measure: 'notional', agg: 'sum' }) as { rows: Array<Record<string, unknown>> };
    expect(q.rows).toEqual([{ result: 'Profit', value: 20 }, { result: 'Flat', value: 1 }]);
  });

  it('add_page / add_widget build a report; unknown fields are rejected', () => {
    const store = createReportStore(model(), initial());
    const t = Object.fromEntries(reportTools(store).map((x) => [x.name, x]));
    const { pageId } = t.add_page.run({ title: 'Risk' }) as { pageId: string };
    t.add_widget.run({ type: 'chart', title: 'Notional by rating', dimension: 'counterparties.rating', measure: 'notional', chartType: 'pie' });
    expect(store.get().activePage).toBe(pageId);
    expect(store.page().widgets[0]).toMatchObject({ type: 'chart', props: { chartType: 'pie', dimension: 'counterparties.rating' } });
    expect(store.page().layout).toHaveLength(1);
    expect(() => t.add_widget.run({ type: 'chart', title: 'x', dimension: 'salary', measure: 'notional' })).toThrow(/Unknown field "salary"/);
    expect(validateReport(store.get())).not.toBeNull();
    expect(validateReport({ version: 1 })).toBeNull();
  });
});
