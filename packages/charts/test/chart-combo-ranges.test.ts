/** Combination charts, switched category / series, aggFunc functions, full theme overrides and chart range highlighting. */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '../../core/src/index';
import { IntegratedChartsModule, getIntegratedCharts, comboSeriesTypes, themeOverrideCss } from '../src/index';

interface Row { id: string; desk: string; pnl: number; qty: number; fees: number }
const rows: Row[] = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], pnl: (i + 1) * 100, qty: i + 1, fees: 10 * (6 - i) }));
let grid: Grid<Row>;
let host: HTMLElement;
beforeEach(() => ModuleRegistry.register(IntegratedChartsModule as never));
afterEach(() => {
  for (const h of getIntegratedCharts()) h.close();
  grid?.destroy();
  host?.remove();
  ModuleRegistry.unregisterAll();
});
const make = (o: Record<string, unknown> = {}) => {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: rows.map((r) => ({ ...r })),
    getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'desk' }, { field: 'pnl', type: 'numericColumn' }, { field: 'qty', type: 'numericColumn' }, { field: 'fees', type: 'numericColumn' }],
    ...o,
  });
  return grid;
};
const box = () => {
  const b = document.createElement('div');
  b.style.cssText = 'width:600px;height:400px';
  document.body.append(b);
  return b;
};
const range = { rowStartIndex: 0, rowEndIndex: 5, columns: ['desk', 'pnl', 'qty', 'fees'] };

describe('combination charts', () => {
  it('AG presets: first half columns (or stacked areas), the rest lines (or columns)', () => {
    expect(comboSeriesTypes('columnLineCombo', ['a', 'b', 'c']).map((x) => x.chartType)).toEqual(['groupedColumn', 'groupedColumn', 'line']);
    expect(comboSeriesTypes('areaColumnCombo', ['a', 'b']).map((x) => x.chartType)).toEqual(['stackedArea', 'groupedColumn']);
    expect(comboSeriesTypes('customCombo', ['a', 'b'], [{ colId: 'b', chartType: 'area', secondaryAxis: true }])).toEqual([
      { colId: 'a', chartType: 'groupedColumn', secondaryAxis: false }, { colId: 'b', chartType: 'area', secondaryAxis: true },
    ]);
  });
  it('columnLineCombo draws columns and lines, and reports the combo in its model', () => {
    make();
    const ref = grid.createRangeChart!({ cellRange: range, chartType: 'columnLineCombo', chartContainer: box() })!;
    const el = ref.chartElement;
    expect(el.querySelectorAll('.agc-svg rect[rx]').length).toBeGreaterThan(0);
    expect(el.querySelectorAll('.agc-line').length).toBe(1); // fees, the second half
    const [m] = grid.getChartModels!();
    expect(m.chartType).toBe('columnLineCombo');
    expect(m.seriesChartTypes!.map((x) => x.chartType)).toEqual(['groupedColumn', 'groupedColumn', 'line']);
  });
  it('customCombo with seriesChartTypes: stacked columns, an area, a line on the secondary axis', () => {
    make();
    const ref = grid.createRangeChart!({
      cellRange: range, chartType: 'customCombo', chartContainer: box(),
      seriesChartTypes: [{ colId: 'pnl', chartType: 'stackedColumn' }, { colId: 'qty', chartType: 'area' }, { colId: 'fees', chartType: 'line', secondaryAxis: true }],
    } as never)!;
    const el = ref.chartElement;
    expect(el.querySelectorAll('.agc-area').length).toBe(1);
    expect(el.querySelectorAll('.agc-line-secondary').length).toBe(1);
    expect(el.querySelectorAll('.agc-axis-secondary').length).toBeGreaterThan(0);
    const [m] = grid.getChartModels!();
    expect(m.seriesChartTypes!.find((x) => x.colId === 'fees')).toEqual({ colId: 'fees', chartType: 'line', secondaryAxis: true });
    // updateChart changes series types; restoreChart keeps them
    grid.updateChart!({ type: 'rangeChartUpdate', chartId: ref.chartId, seriesChartTypes: [{ colId: 'pnl', chartType: 'line' }] } as never);
    expect(el.querySelectorAll('.agc-line').length).toBeGreaterThanOrEqual(2);
    const model = grid.getChartModels!()[0];
    ref.destroyChart();
    const again = grid.restoreChart!(model, box())!;
    expect(grid.getChartModels!()[0].seriesChartTypes).toEqual(model.seriesChartTypes);
    expect(again.chartElement.querySelectorAll('.agc-line').length).toBeGreaterThanOrEqual(2);
  });
});

describe('switchCategorySeries and aggFunc functions', () => {
  it('switchCategorySeries: the desks become series, the value columns categories', () => {
    make();
    const ref = grid.createRangeChart!({ cellRange: { rowStartIndex: 0, rowEndIndex: 5, columns: ['desk', 'pnl', 'qty'] }, chartType: 'groupedColumn', chartContainer: box(), switchCategorySeries: true } as never)!;
    const legend = [...ref.chartElement.querySelectorAll('.agc-legend-item')].map((x) => x.textContent!.trim());
    expect(legend.sort()).toEqual(['Credit', 'FX', 'Rates']);
    const table = ref.chartElement.querySelector('table.agc-sr-only')!.textContent!;
    expect(table).toContain('Pnl');
    expect(table).toContain('Qty');
    expect(grid.getChartModels!()[0].switchCategorySeries).toBe(true);
  });
  it('aggFunc as a function gets each category\'s values', () => {
    make();
    const seen: unknown[][] = [];
    const ref = grid.createRangeChart!({
      cellRange: { rowStartIndex: 0, rowEndIndex: 5, columns: ['desk', 'pnl'] }, chartType: 'groupedColumn', chartContainer: box(),
      aggFunc: ({ values }: { values: unknown[] }) => (seen.push(values), Math.max(...(values as number[]))),
    } as never)!;
    expect(seen.slice(-3).map((v) => v.length)).toEqual([2, 2, 2]); // once per desk on each draw
    const table = ref.chartElement.querySelector('table.agc-sr-only')!.textContent!;
    expect(table).toContain('600'); // max of Credit: 300, 600
  });
});

describe('chart theme overrides', () => {
  it('turns AG overrides into scoped CSS: title, axes, grid lines, series, legend position, background', () => {
    const css = themeOverrideCss('[data-chart-id="c1"]', {
      common: { title: { fontSize: 18, color: 'red' }, legend: { position: 'right' }, background: { fill: '#101010' }, axes: { number: { label: { fontSize: 9 }, gridLine: { style: [{ stroke: 'gold', lineDash: [4, 2] }] } } } },
      line: { series: { strokeWidth: 4, marker: { enabled: false } } },
    }, 'line');
    expect(css).toContain('[data-chart-id="c1"] .agc-ic-title{font-size:18px;fill:red;color:red}');
    expect(css).toContain('.agc-axis-text{font-size:9px}');
    expect(css).toContain('.agc-grid{stroke:gold;stroke-dasharray:4 2}');
    expect(css).toContain('.agc-line{stroke-width:4px}');
    expect(css).toContain('.agc-dot{display:none}');
    expect(css).toContain('grid-template-columns:1fr auto');
    expect(css).toContain('background:#101010');
    expect(themeOverrideCss('x', { common: { background: { fill: 'red;}body{display:none' } } }, 'column')).not.toContain('}body{');
  });
  it('grid chartThemeOverrides, a custom theme\'s overrides and the chart\'s own are all applied', () => {
    make({ chartThemeOverrides: { common: { title: { color: 'blue' } } }, customChartThemes: { mine: { baseTheme: 'ag-default', overrides: { bar: { series: { cornerRadius: 6 } } } } }, chartThemes: ['mine'] });
    const ref = grid.createRangeChart!({ cellRange: range, chartType: 'groupedColumn', chartContainer: box(), chartThemeOverrides: { common: { axes: { category: { label: { color: 'green' } } } } } })!;
    const css = ref.chartElement.querySelector('style')!.textContent!;
    expect(css).toContain('fill:blue');
    expect(css).toContain('rx:6px');
    expect(css).toContain('fill:green');
  });
});

describe('chart ranges', () => {
  const classes = (row: number, col: string) => host.querySelector(`.agr-row[data-row-index="${row}"] [data-col-id="${col}"]`)!.className;
  const flush = () => new Promise((r) => requestAnimationFrame(() => r(null)));
  it('highlights the charted cells (category and series) until you click in the grid', async () => {
    make();
    const ref = grid.createRangeChart!({ cellRange: { rowStartIndex: 1, rowEndIndex: 3, columns: ['desk', 'pnl'] }, chartType: 'groupedColumn', chartContainer: box() })!;
    await flush();
    expect(classes(2, 'desk')).toContain('agr-cell-range-chart-category');
    expect(classes(2, 'pnl')).toContain('agr-cell-range-chart');
    expect(classes(2, 'qty')).not.toContain('agr-cell-range-chart');
    expect(classes(0, 'pnl')).not.toContain('agr-cell-range-chart');
    grid.dispatch('cellClicked' as never, {} as never);
    expect(classes(2, 'pnl')).not.toContain('agr-cell-range-chart');
    ref.chartElement.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(classes(2, 'pnl')).toContain('agr-cell-range-chart');
    ref.destroyChart();
    expect(classes(2, 'pnl')).not.toContain('agr-cell-range-chart');
  });
  it('suppressChartRanges (chart param or grid option) turns it off', async () => {
    make();
    grid.createRangeChart!({ cellRange: { rowStartIndex: 1, rowEndIndex: 3, columns: ['desk', 'pnl'] }, chartType: 'groupedColumn', chartContainer: box(), suppressChartRanges: true });
    await flush();
    expect(classes(2, 'pnl')).not.toContain('agr-cell-range-chart');
    expect(grid.getChartModels!()[0].suppressChartRanges).toBe(true);
  });
});

describe('combo settings in the chart panel', () => {
  it('each series gets a type and an axis; changing one makes a custom combo', () => {
    make();
    const ref = grid.createRangeChart!({ cellRange: range, chartType: 'columnLineCombo', chartContainer: box() })!;
    const sel = ref.chartElement.querySelector<HTMLSelectElement>('select[aria-label="Fees series type"]')!;
    expect(sel.value).toBe('line');
    sel.value = 'area';
    sel.dispatchEvent(new Event('change'));
    const axis = ref.chartElement.querySelector<HTMLInputElement>('input[aria-label="Fees on the secondary axis"]')!;
    axis.checked = true;
    axis.dispatchEvent(new Event('change'));
    const m = grid.getChartModels!()[0];
    expect(m.chartType).toBe('customCombo');
    expect(m.seriesChartTypes!.find((x) => x.colId === 'fees')).toEqual({ colId: 'fees', chartType: 'area', secondaryAxis: true });
    expect(ref.chartElement.querySelectorAll('.agc-area').length).toBe(1);
  });
});

describe("agSparklineCellRenderer", () => {
  it('draws line, area and bar sparklines from numbers, [x, y] pairs or objects', () => {
    make({ columnDefs: [
      { colId: 'l', valueGetter: () => [1, 3, 2, 5], cellRenderer: 'agSparklineCellRenderer' },
      { colId: 'b', valueGetter: () => [[0, 2], [1, -1], [2, 4]], cellRenderer: 'agSparklineCellRenderer', cellRendererParams: { sparklineOptions: { type: 'bar', fill: 'purple' } } },
      { colId: 'a', valueGetter: () => [{ y: 1 }, { y: 4 }], cellRenderer: 'agSparklineCellRenderer', cellRendererParams: { sparklineOptions: { type: 'area', marker: { enabled: false } } } },
    ] });
    const cell = (id: string) => host.querySelector(`.agr-row [data-col-id="${id}"]`)!;
    expect(cell('l').querySelector('.agc-spark-line')).not.toBeNull();
    const bars = cell('b').querySelectorAll<SVGRectElement>('.agc-spark-bar');
    expect(bars.length).toBe(3);
    expect(bars[0].style.fill).toBe('purple');
    expect(cell('a').querySelector('.agc-spark-area')).not.toBeNull();
    expect(cell('a').querySelector('circle')).toBeNull();
  });
});
