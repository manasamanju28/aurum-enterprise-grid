import { agSparklineCellRenderer } from './sparkline.js';
import type { ChartType } from './chart.js';
import { openIntegratedChart, type IntegratedChartOptions, type IntegratedGrid } from './integrated.js';
import { installChartApi } from './grid-charts.js';

/** A right-click menu item, in the shape the grid's context menu uses. */
export interface ChartMenuItem {
  name: string;
  icon?: string;
  separator?: boolean;
  disabled?: boolean;
  action?: () => void;
  subMenu?: ChartMenuItem[];
}

/** The parts of a grid the chart menu needs. Structural, so this package has no dependencies. */
export interface ChartMenuGrid extends IntegratedGrid {
  options: { enableCharts?: boolean; onChartRequest?: unknown };
  hooks: { contextMenuItems: Set<(params: unknown) => ChartMenuItem[]> };
}

/** Chart types offered in the right-click "Chart" submenu, grouped like a spreadsheet's chart picker. */
export const CHART_MENU_GROUPS: Array<{ name: string; types: Array<[string, ChartType]> }> = [
  { name: 'Column', types: [['Grouped', 'column'], ['Stacked', 'stackedColumn'], ['100% stacked', 'normalizedColumn']] },
  { name: 'Bar', types: [['Grouped', 'bar'], ['Stacked', 'stackedBar'], ['100% stacked', 'normalizedBar']] },
  { name: 'Pie', types: [['Pie', 'pie'], ['Donut', 'donut'], ['Nightingale rose', 'nightingale']] },
  { name: 'Line', types: [['Line', 'line']] },
  { name: 'Area', types: [['Area', 'area'], ['Stacked', 'stackedArea'], ['100% stacked', 'normalizedArea']] },
  { name: 'X Y (scatter)', types: [['Scatter', 'scatter'], ['Bubble', 'bubble']] },
  { name: 'Polar', types: [['Radar line', 'radar'], ['Radar area', 'radarArea'], ['Radial bar', 'radialBar']] },
  { name: 'Statistical', types: [['Histogram', 'histogram'], ['Box plot', 'boxPlot'], ['Range bar', 'rangeBar']] },
  { name: 'Hierarchical', types: [['Treemap', 'treemap'], ['Sunburst', 'sunburst']] },
  { name: 'Flow', types: [['Sankey', 'sankey']] },
  { name: 'Specialized', types: [['Heatmap', 'heatmap'], ['Waterfall', 'waterfall'], ['Gauge', 'gauge']] },
  { name: 'Funnel', types: [['Funnel', 'funnel'], ['Pyramid', 'pyramid']] },
];

/** What the chart will be built from right now, in the user's words. */
export function chartSourceLabel(grid: IntegratedGrid): string {
  const ranged = grid.getCellRanges?.().some((r) => r.endRow !== r.startRow || r.columns.length > 1);
  if (ranged) return 'Chart range';
  const selected = grid.getSelectedNodes().length;
  return selected ? `Chart ${selected} selected row${selected === 1 ? '' : 's'}` : 'Chart rows in view';
}

/** The "Chart" submenu for a grid. Each entry opens the integrated chart window with that type. */
export function chartMenuItems(grid: IntegratedGrid, open: (chartType?: ChartType) => void): ChartMenuItem[] {
  return [
    {
      name: chartSourceLabel(grid),
      icon: 'chart',
      subMenu: [
        { name: 'Open integrated chart…', icon: 'chart', action: () => open() },
        { name: '', separator: true },
        ...CHART_MENU_GROUPS.map((g) =>
          g.types.length === 1
            ? { name: g.name, action: () => open(g.types[0][1]) }
            : { name: g.name, subMenu: g.types.map(([name, t]) => ({ name, action: () => open(t) })) },
        ),
      ],
    },
  ];
}

/**
 * Add "Chart" to one grid's right-click menu.
 *   const off = enableChartMenu(grid, { valueFormat: (n) => n.toFixed(0) });
 * Users tick rows (or drag a cell range), right-click, and pick a chart type.
 * Returns a function that removes the menu item.
 */
export function enableChartMenu(grid: ChartMenuGrid, opts: IntegratedChartOptions = {}): () => void {
  const provider = (): ChartMenuItem[] => {
    // The enterprise ContextMenuModule already shows this menu for grids with onChartRequest.
    if (grid.options.onChartRequest) return [];
    return [{ name: '', separator: true }, ...chartMenuItems(grid, (chartType) => openIntegratedChart(grid, { ...opts, chartType: chartType ?? opts.chartType }))];
  };
  grid.hooks.contextMenuItems.add(provider);
  return () => grid.hooks.contextMenuItems.delete(provider);
}

/**
 * Register once to give every grid with `enableCharts: true` a "Chart" item on its right-click menu:
 *   ModuleRegistry.register(IntegratedChartsModule);
 *   createGrid(el, { enableCharts: true, rowSelection: 'multiple', ... });
 */
export const IntegratedChartsModule = {
  name: 'IntegratedChartsModule',
  /** AG Grid's sparkline renderer name works in colDef.cellRenderer. */
  provides: { 'cellRenderer:agSparklineCellRenderer': agSparklineCellRenderer },
  install(grid: unknown): void | (() => void) {
    const g = grid as ChartMenuGrid;
    // the chart API (createRangeChart, getChartModels, …) is on every grid; the menu item needs enableCharts
    const offApi = installChartApi(g as never);
    const offMenu = g.options?.enableCharts && g.hooks?.contextMenuItems ? enableChartMenu(g) : null;
    return () => {
      offMenu?.();
      offApi();
    };
  },
};

/** AG Grid's SparklinesModule name: registers 'agSparklineCellRenderer' on its own. */
export const SparklinesModule = {
  name: 'SparklinesModule',
  provides: { 'cellRenderer:agSparklineCellRenderer': agSparklineCellRenderer },
  install(): void {},
};
