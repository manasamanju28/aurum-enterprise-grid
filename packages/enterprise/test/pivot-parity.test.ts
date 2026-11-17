import { describe, it, expect, afterEach, vi } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; desk: string; region: string; year: number; pnl: number; qty: number }
const data: R[] = [
  { id: '1', desk: 'Rates', region: 'EMEA', year: 2024, pnl: 100, qty: 1 },
  { id: '2', desk: 'Rates', region: 'APAC', year: 2024, pnl: -40, qty: 2 },
  { id: '3', desk: 'FX', region: 'EMEA', year: 2025, pnl: 70, qty: 3 },
  { id: '4', desk: 'FX', region: 'EMEA', year: 2024, pnl: 30, qty: 4 },
];
let host: HTMLDivElement;
let grid: Grid<R>;
afterEach(() => {
  grid?.destroy();
  host?.remove();
});
const make = (extra: Record<string, unknown> = {}) => {
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid<R>(host, {
    columnDefs: [
      { field: 'desk', rowGroup: true }, { field: 'region', pivot: true }, { field: 'year' },
      { field: 'pnl', aggFunc: 'sum' }, { field: 'qty', aggFunc: 'sum' },
    ],
    rowData: data.map((d) => ({ ...d })),
    getRowId: ({ data: d }) => d.id,
    ...extra,
  });
  return grid;
};
const groupRow = (key: string) => {
  for (let i = 0; i < grid.getDisplayedRowCount(); i++) {
    const n = grid.getDisplayedRowAtIndex(i)!;
    if (n.group && n.key === key) return n;
  }
  return null;
};

describe('pivot (AG Grid parity)', () => {
  it('gridOptions.pivotMode pivots: groups with aggregates per pivot key, no data rows', async () => {
    make({ pivotMode: true });
    await Promise.resolve();
    expect(grid.isPivotMode()).toBe(true);
    const fx = groupRow('FX')!;
    const col = grid.getPivotResultColumn(['EMEA'], 'pnl')!;
    expect(fx.aggData![col.colId]).toBe(100);
    expect(grid.getPivotResultColumns()!.length).toBe(4);
    // leaf rows are not shown in pivot mode
    fx.setExpanded(true);
    expect([...Array(grid.getDisplayedRowCount()).keys()].every((i) => grid.getDisplayedRowAtIndex(i)!.group)).toBe(true);
  });

  it('pivot and value column API with events', () => {
    make();
    const pivotChanged = vi.fn();
    const modeChanged = vi.fn();
    grid.addEventListener('columnPivotChanged', pivotChanged);
    grid.addEventListener('columnPivotModeChanged', modeChanged);
    grid.setPivotMode(true);
    expect(modeChanged).toHaveBeenCalledTimes(1);
    expect(grid.getPivotColumns().map((c) => c.colId)).toEqual(['region']);
    grid.addPivotColumns(['year']);
    expect(pivotChanged).toHaveBeenCalled();
    expect(grid.getPivotResultColumn(['EMEA', '2024'], 'pnl')).toBeTruthy();
    grid.removeValueColumns(['qty']);
    expect(grid.getValueColumns().map((c) => c.colId)).toEqual(['pnl']);
    expect(grid.getPivotResultColumn(['EMEA', '2024'], 'qty')).toBeNull();
    grid.setPivotColumns([]);
    expect(grid.getPivotColumns()).toEqual([]);
  });

  it('row totals, column group totals, single value header and max columns', () => {
    make({ pivotMode: false, pivotRowTotals: 'after', removePivotHeaderRowWhenSingleValueColumn: true });
    grid.setValueColumns(['pnl']);
    grid.setPivotMode(true);
    const ids = grid.getAllDisplayedColumns().map((c) => c.colId);
    expect(ids[ids.length - 1]).toContain('pivotRowTotal_pnl');
    expect(grid.getPivotResultColumn(['APAC'], 'pnl')!.headerName).toBe('APAC');
    expect(groupRow('Rates')!.aggData!['pivotRowTotal_pnl']).toBe(60);
    grid.setPivotMode(false);
    const exceeded = vi.fn();
    grid.addEventListener('pivotMaxColumnsExceeded', exceeded);
    grid.setGridOption('pivotMaxGeneratedColumns', 1);
    grid.setPivotMode(true);
    expect(exceeded).toHaveBeenCalled();
  });

  it('column group totals and processPivotResultColDef', () => {
    make({ pivotColumnGroupTotals: 'after', processPivotResultColDef: (d: { headerName?: string }) => { d.headerName = `[${d.headerName}]`; } });
    grid.setValueColumns(['pnl']);
    grid.setPivotColumns(['region', 'year']);
    grid.setPivotMode(true);
    const total = grid.getAllGridColumns().find((c) => c.colDef.pivotTotalColumnIds && c.colDef.pivotKeys?.[0] === 'EMEA')!;
    expect(total).toBeTruthy();
    expect(groupRow('FX')!.aggData![total.colId]).toBe(100);
    expect(grid.getPivotResultColumn(['EMEA', '2024'], 'pnl')!.headerName).toMatch(/^\[/);
  });

  it('custom aggFuncs by name and the pivot panel', () => {
    make({ pivotPanelShow: 'always', aggFuncs: { range: (p: { values: number[] }) => Math.max(...p.values) - Math.min(...p.values) } });
    grid.setColumnAggFunc('pnl', 'range');
    expect(host.querySelector('.agr-pivot-panel')!.textContent).toContain('Region');
    grid.setPivotMode(false);
    grid.setGridOption('pivotMode', false);
    const rates = groupRow('Rates')!;
    expect(rates.aggData!.pnl).toBe(140);
  });
});

describe('row group panel (AG Grid parity)', () => {
  it("onlyWhenGrouping, chip sort and reordering", () => {
    make({ rowGroupPanelShow: 'onlyWhenGrouping', columnDefs: [{ field: 'desk' }, { field: 'region' }, { field: 'pnl', aggFunc: 'sum' }] });
    const panel = () => host.querySelector<HTMLElement>('.agr-group-panel')!;
    expect(panel().hidden).toBe(true);
    grid.addRowGroupColumns(['desk', 'region']);
    expect(panel().hidden).toBe(false);
    grid.moveRowGroupColumn(1, 0);
    expect(grid.getRowGroupColumns().map((c) => c.colId)).toEqual(['region', 'desk']);
    panel().querySelector<HTMLElement>('.agr-chip[data-col-id="desk"]')!.click();
    expect(grid.getColumn('desk')!.sort).toBe('asc');
    grid.removeRowGroupColumns(['desk', 'region']);
    expect(panel().hidden).toBe(true);
  });
});

describe('group display and totals (AG Grid parity)', () => {
  it("groupDisplayType 'custom' with your own group column, and a scrolling grand total row", () => {
    make({
      groupDisplayType: 'custom', grandTotalRow: 'bottom',
      columnDefs: [{ headerName: 'Desk', showRowGroup: true, cellRenderer: 'agGroupCellRenderer' } as never, { field: 'desk', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }],
    });
    expect(grid.getAllGridColumns().some((c) => c.isAutoGroup)).toBe(false);
    const first = host.querySelector('.agr-row[data-row-index="0"] .agr-cell-group');
    expect(first!.textContent).toMatch(/^(FX|Rates)\(2\)$/);
    const last = grid.getDisplayedRowAtIndex(grid.getDisplayedRowCount() - 1)!;
    expect(last.grandTotal).toBe(true);
    expect(last.aggData!.pnl).toBe(160);
  });
});
