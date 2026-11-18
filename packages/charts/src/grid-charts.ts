/**
 * The grid's chart API (AG Grid createRangeChart, createPivotChart, createCrossFilterChart, getChartModels,
 * getChartRef, getChartImageDataURL, downloadChart, open / closeChartToolPanel, updateChart, restoreChart)
 * and the chart grid options (chartThemes, customChartThemes, chartThemeOverrides, chartToolPanelsDef,
 * chartMenuItems, createChartContainer, includeHiddenColumnsInCharts) and events.
 */
import type { ChartType } from './chart.js';
import {
  getIntegratedCharts, openIntegratedChart, type IntegratedChartHandle, type IntegratedChartModel, type IntegratedChartOptions, type IntegratedGrid,
} from './integrated.js';

/** A chart made through the API (AG Grid ChartRef). */
export interface ChartRef {
  chartId: string;
  chartElement: HTMLElement;
  destroyChart(): void;
  focusChart(): void;
}

type ColKey = string | { colId: string };
export interface ChartCellRange {
  rowStartIndex?: number | null;
  rowEndIndex?: number | null;
  rowStartPinned?: 'top' | 'bottom' | null;
  rowEndPinned?: 'top' | 'bottom' | null;
  columns?: ColKey[];
  columnStart?: ColKey;
  columnEnd?: ColKey;
}

interface BaseChartParams {
  chartType: ChartType | string;
  chartThemeName?: string;
  chartContainer?: HTMLElement;
  chartThemeOverrides?: Record<string, any>;
  unlinkChart?: boolean;
}
export interface CreateRangeChartParams extends BaseChartParams {
  cellRange: ChartCellRange;
  suppressChartRanges?: boolean;
  aggFunc?: string | ((params: unknown) => unknown);
  switchCategorySeries?: boolean;
  seriesChartTypes?: unknown[];
}
export type CreatePivotChartParams = BaseChartParams;
export interface CreateCrossFilterChartParams extends BaseChartParams {
  cellRange: ChartCellRange;
  suppressChartRanges?: boolean;
  aggFunc?: string | ((params: unknown) => unknown);
}
export interface UpdateChartParams {
  type: 'rangeChartUpdate' | 'pivotChartUpdate' | 'crossFilterChartUpdate';
  chartId: string;
  chartType?: ChartType | string;
  chartThemeName?: string;
  chartThemeOverrides?: Record<string, any>;
  cellRange?: ChartCellRange;
  aggFunc?: string;
  unlinkChart?: boolean;
  suppressChartRanges?: boolean;
}

/** AG Grid's chart type names → this library's. */
const AG_TYPES: Record<string, ChartType> = {
  groupedColumn: 'column', stackedColumn: 'stackedColumn', normalizedColumn: 'normalizedColumn',
  groupedBar: 'bar', stackedBar: 'stackedBar', normalizedBar: 'normalizedBar',
  line: 'line', stackedLine: 'line', normalizedLine: 'line', scatter: 'scatter', bubble: 'bubble',
  pie: 'pie', donut: 'donut', doughnut: 'donut', area: 'area', stackedArea: 'stackedArea', normalizedArea: 'normalizedArea',
  histogram: 'histogram', radarLine: 'radar', radarArea: 'radarArea', nightingale: 'nightingale', radialColumn: 'radialBar', radialBar: 'radialBar',
  rangeBar: 'rangeBar', rangeArea: 'area', boxPlot: 'boxPlot', treemap: 'treemap', sunburst: 'sunburst', heatmap: 'heatmap', waterfall: 'waterfall',
  columnLineCombo: 'column', areaColumnCombo: 'column', customCombo: 'column', funnel: 'funnel', coneFunnel: 'funnel', pyramid: 'pyramid', sankey: 'sankey', gauge: 'gauge',
};
const toType = (t: string | undefined): ChartType | undefined => (t ? AG_TYPES[t] ?? (t as ChartType) : undefined);

/** AG Grid's built-in chart theme names → colour lists. */
const BUILT_IN_THEMES: Record<string, string[] | null> = {
  'ag-default': null,
  'ag-default-dark': null,
  'ag-material': ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#03a9f4', '#00bcd4'],
  'ag-material-dark': ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#03a9f4', '#00bcd4'],
  'ag-sheets': ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e'],
  'ag-sheets-dark': ['#4472c4', '#ed7d31', '#a5a5a5', '#ffc000', '#5b9bd5', '#70ad47', '#264478', '#9e480e'],
  'ag-polychroma': ['#5c2983', '#0076c5', '#21b372', '#fdde02', '#f76700', '#d30018', '#8a2be2', '#00a3a3'],
  'ag-polychroma-dark': ['#5c2983', '#0076c5', '#21b372', '#fdde02', '#f76700', '#d30018', '#8a2be2', '#00a3a3'],
  'ag-vivid': ['#0083ff', '#00e0ff', '#00ff7a', '#ffea00', '#ff9a00', '#ff2c55', '#d42dff', '#8c46ff'],
  'ag-vivid-dark': ['#0083ff', '#00e0ff', '#00ff7a', '#ffea00', '#ff9a00', '#ff2c55', '#d42dff', '#8c46ff'],
  'ag-financial': ['#089981', '#f23645', '#2962ff', '#ff9800', '#9c27b0', '#00bcd4', '#795548', '#607d8b'],
  'ag-financial-dark': ['#089981', '#f23645', '#2962ff', '#ff9800', '#9c27b0', '#00bcd4', '#795548', '#607d8b'],
};

interface ChartGrid extends IntegratedGrid {
  options: Record<string, any>;
  dispatch(type: string, event: Record<string, unknown>): void;
  getColumns(): Array<{ colId: string; visible?: boolean; colDef: Record<string, any> }>;
  forEachLeafNode(cb: (n: any) => void): void;
  getDisplayedRowCount(): number;
}

/** Install the chart API on a grid (done by IntegratedChartsModule). */
export function installChartApi(grid: ChartGrid): () => void {
  const mine = new Set<string>();
  const colId = (k: ColKey) => (typeof k === 'string' ? k : k.colId);
  const columnsOf = (r: ChartCellRange | undefined): string[] | undefined => {
    if (!r) return undefined;
    if (r.columns?.length) return r.columns.map(colId);
    if (r.columnStart != null && r.columnEnd != null) {
      const shown = grid.getAllDisplayedColumns().map((c) => c.colId);
      const a = shown.indexOf(colId(r.columnStart));
      const b = shown.indexOf(colId(r.columnEnd));
      if (a >= 0 && b >= 0) return shown.slice(Math.min(a, b), Math.max(a, b) + 1);
    }
    return undefined;
  };
  /** Chart theme → colours: customChartThemes, then the built-in names; chartThemes picks the default. */
  const paletteFor = (name: string | undefined): { name: string | undefined; palette: string[] | null } => {
    const o = grid.options;
    const themeName = name ?? (o.chartThemes as string[] | undefined)?.[0];
    const custom = themeName ? (o.customChartThemes as Record<string, any> | undefined)?.[themeName] : undefined;
    if (custom) {
      const fills = custom.palette?.fills ?? (custom.baseTheme ? BUILT_IN_THEMES[custom.baseTheme] : null);
      return { name: themeName, palette: Array.isArray(fills) ? fills : null };
    }
    return { name: themeName, palette: themeName ? BUILT_IN_THEMES[themeName] ?? null : null };
  };
  /** chartThemeOverrides: the parts this chart uses (title, legend, data labels). */
  const overrides = (o: Record<string, any> | undefined): Partial<IntegratedChartOptions> => {
    const all = { ...(grid.options.chartThemeOverrides as Record<string, any> | undefined), ...o };
    const common = all.common ?? {};
    const out: Partial<IntegratedChartOptions> = {};
    if (common.title?.text) out.title = String(common.title.text);
    if (common.legend?.enabled != null) out.legend = !!common.legend.enabled;
    const seriesLabel = Object.values(all).find((v: any) => v?.series?.label?.enabled != null) as any;
    if (seriesLabel) out.dataLabels = !!seriesLabel.series.label.enabled;
    return out;
  };
  /** chartToolPanelsDef → which tabs, and which opens first. */
  const panels = (): Partial<IntegratedChartOptions> => {
    const def = grid.options.chartToolPanelsDef as { panels?: string[]; defaultToolPanel?: string } | undefined;
    const map: Record<string, 'chart' | 'setup' | 'customize'> = { settings: 'chart', data: 'setup', format: 'customize' };
    const out: Partial<IntegratedChartOptions> = {};
    if (def?.panels) out.panels = def.panels.map((p) => map[p]).filter(Boolean);
    if (def?.defaultToolPanel && map[def.defaultToolPanel]) {
      out.defaultPanel = map[def.defaultToolPanel];
      out.panelOpen = true;
    }
    return out;
  };
  /** chartMenuItems (or the older getChartToolbarItems) → the toolbar buttons. */
  const toolbar = (): IntegratedChartOptions['toolbarItems'] => {
    const o = grid.options;
    const defaults = ['chartDownload', 'chartLink', 'chartUnlink', 'chartEdit'];
    let items: string[] | undefined;
    const src = o.chartMenuItems ?? o.getChartToolbarItems;
    try {
      items = typeof src === 'function' ? src({ defaultItems: defaults, api: grid, context: o.context }) : src;
    } catch (err) {
      console.error('Aurum Grid: chartMenuItems threw', err);
    }
    if (!items) return undefined;
    const out = new Set<'download' | 'link' | 'edit' | 'maximise' | 'close'>(['maximise', 'close']);
    for (const i of items) {
      if (i === 'chartDownload') out.add('download');
      else if (i === 'chartLink' || i === 'chartUnlink') out.add('link');
      else if (i === 'chartEdit' || i === 'chartAdvancedSettings') out.add('edit');
    }
    return [...out];
  };
  const open = (params: BaseChartParams & { cellRange?: ChartCellRange; aggFunc?: unknown; suppressChartRanges?: boolean }, kind: 'range' | 'pivot' | 'crossFilter', chartId?: string): ChartRef | undefined => {
    const theme = paletteFor(params.chartThemeName);
    const r = params.cellRange;
    const cols = columnsOf(r);
    const rows = r && r.rowStartIndex != null && r.rowEndIndex != null ? { start: r.rowStartIndex, end: r.rowEndIndex } : undefined;
    const createContainer = grid.options.createChartContainer as ((ref: ChartRef) => void) | undefined;
    const valueCols = cols?.slice(1);
    const agg = typeof params.aggFunc === 'string' && ['sum', 'avg', 'count', 'min', 'max'].includes(params.aggFunc) ? (params.aggFunc as IntegratedChartOptions['agg']) : undefined;
    const handle = openIntegratedChart(grid, {
      chartType: toType(params.chartType),
      rows,
      columns: cols,
      categoryColId: kind !== 'pivot' ? cols?.[0] : undefined,
      valueColIds: kind !== 'pivot' && valueCols?.length ? valueCols : undefined,
      agg: agg ?? (kind === 'range' && !rows ? 'sum' : agg),
      linked: !params.unlinkChart,
      pivot: kind === 'pivot',
      crossFilter: kind === 'crossFilter',
      palette: theme.palette,
      themeName: theme.name,
      container: params.chartContainer ?? null,
      detached: !params.chartContainer && !!createContainer,
      multiple: true,
      includeHiddenColumns: !!grid.options.includeHiddenColumnsInCharts,
      toolbarItems: toolbar(),
      chartId,
      ...panels(),
      ...overrides(params.chartThemeOverrides),
      onEvent: (type, ev) => grid.dispatch(type, ev),
      onClose: () => mine.delete(handle.chartId),
    });
    mine.add(handle.chartId);
    const ref = refOf(handle);
    if (!params.chartContainer && createContainer) {
      try {
        createContainer(ref);
      } catch (err) {
        console.error('Aurum Grid: createChartContainer threw', err);
      }
    }
    return ref;
  };
  const refOf = (h: IntegratedChartHandle): ChartRef => ({
    chartId: h.chartId,
    chartElement: h.element,
    destroyChart: () => h.close(),
    focusChart: () => h.focus(),
  });
  const find = (id: string) => getIntegratedCharts().find((h) => h.chartId === id && mine.has(id));
  const api = {
    createRangeChart: (p: CreateRangeChartParams) => open(p, 'range'),
    createPivotChart: (p: CreatePivotChartParams) => open(p, 'pivot'),
    createCrossFilterChart: (p: CreateCrossFilterChartParams) => open(p, 'crossFilter'),
    getChartModels: (): IntegratedChartModel[] => getIntegratedCharts().filter((h) => mine.has(h.chartId)).map((h) => h.getModel()),
    getChartRef: (chartId: string): ChartRef | undefined => {
      const h = find(chartId);
      return h ? refOf(h) : undefined;
    },
    /** The chart image now: SVG always; PNG / JPEG once the chart has drawn one in the background (else undefined). */
    getChartImageDataURL: (p: { chartId: string; fileFormat?: string }): string | undefined => find(p.chartId)?.imageDataUrl(p.fileFormat) ?? undefined,
    /** Download the chart (PNG by default, or SVG with fileFormat 'image/svg+xml'). */
    async downloadChart(p: { chartId: string; fileName?: string; fileFormat?: string; dimensions?: { width: number; height: number } }): Promise<void> {
      const h = find(p.chartId);
      if (!h) return;
      const format = p.fileFormat ?? 'image/png';
      const url = await h.imageDataUrlAsync(format, p.dimensions);
      const a = document.createElement('a');
      a.href = url;
      a.download = p.fileName ?? `chart.${format === 'image/svg+xml' ? 'svg' : format === 'image/jpeg' ? 'jpg' : 'png'}`;
      document.body.append(a);
      a.click();
      a.remove();
    },
    openChartToolPanel(p: { chartId: string; panel?: 'settings' | 'data' | 'format' }) {
      const map = { settings: 'chart', data: 'setup', format: 'customize' } as const;
      find(p.chartId)?.openPanel(p.panel ? map[p.panel] : undefined);
    },
    closeChartToolPanel(p: { chartId: string }) {
      find(p.chartId)?.closePanel();
    },
    updateChart(p: UpdateChartParams) {
      const h = find(p.chartId);
      if (!h) return;
      const theme = p.chartThemeName ? paletteFor(p.chartThemeName) : null;
      const cols = columnsOf(p.cellRange);
      const r = p.cellRange;
      h.update({
        ...(p.chartType ? { chartType: toType(p.chartType) } : {}),
        ...(theme ? { palette: theme.palette, themeName: theme.name } : {}),
        ...(cols ? { columns: cols, categoryColId: cols[0], valueColIds: cols.slice(1) } : {}),
        ...(r && r.rowStartIndex != null && r.rowEndIndex != null ? { rows: { start: r.rowStartIndex, end: r.rowEndIndex } } : {}),
        ...(p.aggFunc && ['sum', 'avg', 'count', 'min', 'max'].includes(p.aggFunc) ? { agg: p.aggFunc as IntegratedChartOptions['agg'] } : {}),
        ...(p.unlinkChart != null ? { linked: !p.unlinkChart } : {}),
        ...overrides(p.chartThemeOverrides),
      });
    },
    /** Make a chart again from a model (getChartModels). */
    restoreChart(model: IntegratedChartModel, chartContainer?: HTMLElement): ChartRef | undefined {
      const ref = open({
        chartType: model.chartType,
        chartThemeName: model.chartThemeName,
        chartContainer,
        unlinkChart: model.unlinkChart,
        aggFunc: model.aggFunc,
        cellRange: { rowStartIndex: model.cellRange.rowStartIndex, rowEndIndex: model.cellRange.rowEndIndex, columns: model.cellRange.columns },
      }, model.modelType, model.chartId);
      const h = ref ? find(ref.chartId) : undefined;
      if (h) h.update({ title: model.chartOptions.title, legend: model.chartOptions.legend, dataLabels: model.chartOptions.dataLabels });
      return ref;
    },
  };
  Object.assign(grid, api);
  return () => {
    for (const id of [...mine]) find(id)?.close();
    for (const k of Object.keys(api)) delete (grid as unknown as Record<string, unknown>)[k];
  };
}
