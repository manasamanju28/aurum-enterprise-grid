/** The right-click "Chart" menu: present when enabled, built from the ticked rows. */
import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '../../core/src/index';
import { enableChartMenu, IntegratedChartsModule, chartMenuItems, getOpenIntegratedChart, type ChartMenuGrid } from '../src/index';

interface Row { id: string; desk: string; pnl: number }
const rows: Row[] = Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], pnl: (i + 1) * 100 }));
let grid: Grid<Row> | null = null;
let host: HTMLElement;

function make(extra: Record<string, unknown> = {}) {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: rows,
    getRowId: ({ data }) => data.id,
    rowSelection: 'multiple',
    columnDefs: [{ field: 'id', checkboxSelection: true }, { field: 'desk' }, { field: 'pnl', type: 'numericColumn' }],
    ...extra,
  });
  return grid;
}
function rightClick(row: number) {
  const cell = host.querySelector<HTMLElement>(`.agr-row[data-row-index="${row}"] .agr-cell[data-col-id="desk"]`)!;
  cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  return [...document.querySelectorAll('.agr-context-popup [role="menuitem"]')].map((e) => e.textContent?.trim() ?? '');
}

afterEach(() => {
  getOpenIntegratedChart()?.close();
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  grid?.destroy();
  grid = null;
  host?.remove();
});

describe('right-click chart menu', () => {
  it('a plain grid has no right-click menu until charts are enabled', () => {
    make();
    expect(rightClick(0)).toEqual([]);
  });

  it('enableChartMenu adds "Chart N selected rows" with every chart family', () => {
    const g = make();
    const off = enableChartMenu(g as unknown as ChartMenuGrid);
    g.setNodesSelected({ nodes: [0, 2].map((i) => g.getDisplayedRowAtIndex(i)!), newValue: true });
    const items = rightClick(1);
    expect(items.some((t) => t.startsWith('Chart 2 selected rows'))).toBe(true);
    const sub = chartMenuItems(g as unknown as ChartMenuGrid, () => undefined)[0].subMenu!.map((i) => i.name);
    expect(sub).toEqual(expect.arrayContaining(['Open integrated chart…', 'Column', 'Bar', 'Pie', 'Line', 'Area', 'Hierarchical', 'Funnel']));
    off();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
    expect(rightClick(1)).toEqual([]);
  });

  it('picking a type opens the integrated chart with that type, built from the ticked rows', () => {
    const g = make();
    g.setNodesSelected({ nodes: [0, 1].map((i) => g.getDisplayedRowAtIndex(i)!), newValue: true });
    let picked: string | undefined;
    const items = chartMenuItems(g as unknown as ChartMenuGrid, (t) => { picked = t; });
    const pie = items[0].subMenu!.find((i) => i.name === 'Pie')!.subMenu!.find((i) => i.name === 'Donut')!;
    pie.action!();
    expect(picked).toBe('donut');
    enableChartMenu(g as unknown as ChartMenuGrid);
    rightClick(0);
    const open = [...document.querySelectorAll<HTMLElement>('.agr-context-popup [role="menuitem"]')].find((e) => e.textContent?.startsWith('Chart 2'));
    expect(open).toBeTruthy();
  });

  it('IntegratedChartsModule + enableCharts: true gives the menu with no other code', () => {
    ModuleRegistry.register(IntegratedChartsModule as never);
    make({ enableCharts: true });
    expect(rightClick(0).some((t) => t.startsWith('Chart rows in view'))).toBe(true);
    grid!.destroy();
    host.remove();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
    make();
    expect(rightClick(0)).toEqual([]); // grids that don't opt in are unchanged
  });
});

describe('colDef.chartDataType', () => {
  it("'category' picks the axis, 'series' makes a text-looking column plottable, 'excluded' hides a column", async () => {
    const { openIntegratedChart } = await import('../src/index');
    const g = make({
      columnDefs: [
        { field: 'id' }, { field: 'desk', chartDataType: 'category' },
        { field: 'pnl', type: 'numericColumn', chartDataType: 'excluded' },
        { colId: 'code', valueGetter: (p: { data?: Row }) => String(p.data?.pnl ?? ''), chartDataType: 'series' },
      ],
    });
    const h = openIntegratedChart(g as never, { source: 'filtered' });
    const sel = h.element.querySelector<HTMLSelectElement>('select')!;
    expect(sel.value).toBe('desk');
    const options = [...sel.options].map((o) => o.value);
    expect(options).not.toContain('pnl');
    const series = [...h.element.querySelectorAll('label.agc-check')].map((l) => l.textContent?.trim());
    expect(series.join('|')).toContain('code');
    h.close();
  });
});
