/** The grid chart API (AG Grid createRangeChart & co), chart options and chart events. */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '../../core/src/index';
import { IntegratedChartsModule, getIntegratedCharts } from '../src/index';

interface Row { id: string; desk: string; region: string; pnl: number; qty: number }
const rows: Row[] = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], region: i < 3 ? 'EMEA' : 'APAC', pnl: (i + 1) * 100, qty: i + 1 }));
let grid: Grid<Row>;
let host: HTMLElement;
const events: Array<{ type: string; chartId?: string }> = [];

beforeEach(() => {
  ModuleRegistry.register(IntegratedChartsModule as never);
  events.length = 0;
});
afterEach(() => {
  for (const h of getIntegratedCharts()) h.close();
  grid?.destroy();
  host?.remove();
  ModuleRegistry.unregisterAll();
});
const make = (o: Partial<GridOptions<Row>> = {}) => {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: rows.map((r) => ({ ...r })),
    getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'id' }, { field: 'desk' }, { field: 'region' }, { field: 'pnl', type: 'numericColumn' }, { field: 'qty', type: 'numericColumn', hide: true }],
    onChartCreated: (e) => events.push({ type: 'created', chartId: (e as unknown as { chartId: string }).chartId }),
    onChartDestroyed: (e) => events.push({ type: 'destroyed', chartId: (e as unknown as { chartId: string }).chartId }),
    onChartOptionsChanged: (e) => events.push({ type: 'options', chartId: (e as unknown as { chartId: string }).chartId }),
    ...o,
  });
  return grid;
};

describe('createRangeChart', () => {
  it('charts the rows and columns given, in a container, and reports its model', () => {
    make();
    const box = document.createElement('div');
    document.body.append(box);
    const ref = grid.createRangeChart!({ cellRange: { rowStartIndex: 0, rowEndIndex: 3, columns: ['desk', 'pnl'] }, chartType: 'groupedColumn', chartContainer: box, aggFunc: 'sum' })!;
    expect(box.contains(ref.chartElement)).toBe(true);
    expect(events).toEqual([{ type: 'created', chartId: ref.chartId }]);
    const [model] = grid.getChartModels!();
    expect(model).toMatchObject({ modelType: 'range', chartId: ref.chartId, chartType: 'groupedColumn', cellRange: { rowStartIndex: 0, rowEndIndex: 3, columns: ['desk', 'pnl'] }, aggFunc: 'sum', unlinkChart: false });
    expect(grid.getChartRef!(ref.chartId)!.chartId).toBe(ref.chartId);
    ref.destroyChart();
    expect(grid.getChartModels!()).toEqual([]);
    expect(events.at(-1)).toEqual({ type: 'destroyed', chartId: ref.chartId });
    box.remove();
  });
  it('several charts at once; updateChart changes type and links; the SVG image is ready at once', () => {
    make();
    const a = grid.createRangeChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'pie', chartContainer: document.body })!;
    const b = grid.createRangeChart!({ cellRange: { columnStart: 'region', columnEnd: 'pnl' }, chartType: 'line', chartContainer: document.body })!;
    expect(grid.getChartModels!().length).toBe(2);
    expect(grid.getChartModels!()[1].cellRange).toMatchObject({ columns: ['region', 'pnl'] });
    grid.updateChart!({ type: 'rangeChartUpdate', chartId: a.chartId, chartType: 'donut', unlinkChart: true });
    const m = grid.getChartModels!().find((x) => x.chartId === a.chartId)!;
    expect(m).toMatchObject({ chartType: 'donut', unlinkChart: true });
    expect(events.some((e) => e.type === 'options' && e.chartId === a.chartId)).toBe(true);
    expect(grid.getChartImageDataURL!({ chartId: b.chartId, fileFormat: 'image/svg+xml' })).toMatch(/^data:image\/svg\+xml;base64,/);
  });
  it('createChartContainer puts API charts where you want', () => {
    const mine = document.createElement('section');
    document.body.append(mine);
    make({ createChartContainer: (ref) => mine.append(ref.chartElement) });
    const ref = grid.createRangeChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'bar' })!;
    expect(mine.contains(ref.chartElement)).toBe(true);
    expect(document.querySelector('.agc-ic-backdrop')).toBeNull();
    mine.remove();
  });
  it('restoreChart rebuilds a chart from its model', () => {
    make();
    const ref = grid.createRangeChart!({ cellRange: { columns: ['region', 'pnl'] }, chartType: 'area', chartContainer: document.body })!;
    const model = grid.getChartModels!()[0];
    ref.destroyChart();
    const again = grid.restoreChart!(model, document.body)!;
    expect(again.chartId).toBe(model.chartId);
    expect(grid.getChartModels!()[0]).toMatchObject({ chartType: 'area', cellRange: { columns: ['region', 'pnl'] } });
  });
});

describe('chart options', () => {
  it('chartThemes / customChartThemes pick the colours; chartThemeOverrides the title and legend', () => {
    make({ chartThemes: ['mine'], customChartThemes: { mine: { palette: { fills: ['#123456', '#abcdef'] } } }, chartThemeOverrides: { common: { title: { text: 'P&L' }, legend: { enabled: false } } } });
    const ref = grid.createRangeChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'groupedColumn', chartContainer: document.body })!;
    const model = grid.getChartModels!()[0];
    expect(model).toMatchObject({ chartThemeName: 'mine', chartOptions: { title: 'P&L', legend: false } });
    expect(ref.chartElement.querySelector('.agc-ic-title')!.textContent).toBe('P&L');
    expect(ref.chartElement.innerHTML).toContain('#123456');
  });
  it('chartToolPanelsDef limits the tabs; chartMenuItems the toolbar; open / closeChartToolPanel', () => {
    make({ chartToolPanelsDef: { panels: ['data', 'format'], defaultToolPanel: 'format' }, chartMenuItems: ['chartDownload'] });
    const ref = grid.createRangeChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'bar', chartContainer: document.body })!;
    const tabs = [...ref.chartElement.querySelectorAll('.agc-ic-tab')].map((t) => t.textContent);
    expect(tabs).toEqual(['Set up', 'Customize']);
    expect(ref.chartElement.querySelector('.agc-ic-tab[aria-selected="true"]')!.textContent).toBe('Customize');
    expect(ref.chartElement.querySelector('.agc-ic-link')).toBeNull();
    expect(ref.chartElement.querySelector('[aria-label="Download PNG"]')).toBeTruthy();
    grid.closeChartToolPanel!({ chartId: ref.chartId });
    expect((ref.chartElement.querySelector('.agc-ic-panel') as HTMLElement).hidden).toBe(true);
    grid.openChartToolPanel!({ chartId: ref.chartId, panel: 'data' });
    expect((ref.chartElement.querySelector('.agc-ic-panel') as HTMLElement).hidden).toBe(false);
    expect(ref.chartElement.querySelector('.agc-ic-tab[aria-selected="true"]')!.textContent).toBe('Set up');
  });
  it('includeHiddenColumnsInCharts offers hidden columns in the settings', () => {
    make({ includeHiddenColumnsInCharts: true });
    const ref = grid.createRangeChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'bar', chartContainer: document.body })!;
    const series = [...ref.chartElement.querySelectorAll('.agc-ic-series label')].map((l) => l.textContent?.trim());
    expect(series).toContain('Qty');
  });
});

describe('pivot and cross-filter charts', () => {
  it('createPivotChart charts the group rows', async () => {
    const { registerEnterprise } = await import('../../enterprise/src/index');
    registerEnterprise();
    ModuleRegistry.register(IntegratedChartsModule as never);
    make({ columnDefs: [{ field: 'desk', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }] });
    const ref = grid.createPivotChart!({ chartType: 'groupedColumn', chartContainer: document.body })!;
    expect(grid.getChartModels!()[0].modelType).toBe('pivot');
    expect(ref.chartElement.querySelector('.agc-ic-sub')!.textContent).toContain('3 groups');
  });
  it('createCrossFilterChart: clicking a category filters the grid, clicking again clears it', () => {
    make();
    const ref = grid.createCrossFilterChart!({ cellRange: { columns: ['desk', 'pnl'] }, chartType: 'pie', chartContainer: document.body })!;
    const changed: unknown[] = [];
    grid.addEventListener('chartRangeSelectionChanged', (e) => changed.push(e));
    const handle = getIntegratedCharts().find((h) => h.chartId === ref.chartId)!;
    const opts = (handle.chart as unknown as { options: { onPointClick: (p: { category: string }) => void } }).options;
    opts.onPointClick({ category: 'FX' });
    expect(grid.getDisplayedRowCount()).toBe(2);
    expect(changed.length).toBe(1);
    opts.onPointClick({ category: 'FX' });
    expect(grid.getDisplayedRowCount()).toBe(6);
  });
});
