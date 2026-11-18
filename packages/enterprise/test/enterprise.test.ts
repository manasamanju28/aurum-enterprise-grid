import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import {
  registerEnterprise, computePivot, buildXlsx, readXlsx, describeAdvancedFilter, evaluateAdvancedFilter,
  createServerSideDatasource, colLetter, crc32,
} from '../src/index';

interface Row { id: string; region: string; desk: string; year: number; pnl: number; qty: number }
const data: Row[] = [
  { id: '1', region: 'EMEA', desk: 'FX', year: 2025, pnl: 100, qty: 1 },
  { id: '2', region: 'EMEA', desk: 'Rates', year: 2026, pnl: -40, qty: 2 },
  { id: '3', region: 'APAC', desk: 'FX', year: 2026, pnl: 70, qty: 3 },
  { id: '4', region: 'APAC', desk: 'FX', year: 2025, pnl: 30, qty: 4 },
  { id: '5', region: 'Americas', desk: 'Rates', year: 2026, pnl: 55, qty: 5 },
];

let host: HTMLDivElement;
let grid: Grid<Row>;

beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid<Row>(host, {
    columnDefs: [
      { field: 'id' }, { field: 'region', enableRowGroup: true }, { field: 'desk' }, { field: 'year', type: 'numericColumn' },
      { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }, { field: 'qty', type: 'numericColumn' },
    ],
    rowData: data.map((d) => ({ ...d })),
    getRowId: ({ data }) => data.id,
    statusBar: true,
    sideBar: { defaultToolPanel: 'columns' },
    viewStorage: (() => {
      const m = new Map<string, string>();
      return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    })(),
  });
});
afterEach(() => {
  grid.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});

describe('module registry', () => {
  it('registers enterprise features as opt-in modules on the grid API', () => {
    expect(ModuleRegistry.getRegistered().map((m) => m.name)).toContain('PivotModule');
    expect(typeof grid.exportDataAsExcel).toBe('function');
    expect(typeof grid.getCellRanges).toBe('function');
    grid.destroy();
    expect((grid as any).exportDataAsExcel).toBeUndefined();
  });
});

describe('pivot', () => {
  it('computes a pivot with totals', () => {
    const res = computePivot(data, { rows: ['region'], columns: ['year'], values: [{ colId: 'pnl', aggFunc: 'sum' }] });
    expect(res.pivotKeys).toEqual(['2025', '2026']);
    const emea = res.rowData.find((r) => r.region === 'EMEA')!;
    expect(emea.pivot_2025_pnl_sum).toBe(100);
    expect(emea.pivot_2026_pnl_sum).toBe(-40);
    expect(emea.total_pnl_sum).toBe(60);
    expect(res.columnDefs.map((c) => c.headerName)).toEqual(['region', '2025', '2026', 'Total sum(pnl)']);
  });
  it('toggles pivot mode on the grid and restores the original view', () => {
    grid.setPivotMode(true, { rows: ['desk'], columns: ['region'], values: [{ colId: 'pnl', aggFunc: 'sum' }] });
    expect(grid.isPivotMode()).toBe(true);
    expect(grid.getDisplayedRowCount()).toBe(2);
    // as in AG Grid: one column group per pivot key, with the value columns inside
    expect(grid.getColumns().map((c) => c.getParent()?.colGroupDef.headerName)).toContain('APAC');
    expect(grid.getPivotResultColumn(['APAC'], 'pnl')!.colDef.pivotKeys).toEqual(['APAC']);
    grid.setPivotMode(false);
    expect(grid.getDisplayedRowCount()).toBe(5);
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['id', 'region', 'desk', 'year', 'pnl', 'qty']);
  });
});

describe('range selection', () => {
  it('aggregates and copies a cell range', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 2, columnStart: 'pnl', columnEnd: 'qty' });
    expect(grid.getCellRanges()).toEqual([{ startRow: 0, endRow: 2, columns: ['pnl', 'qty'] }]);
    const a = grid.getRangeAggregates()!;
    expect(a.sum).toBe(100 - 40 + 70 + 1 + 2 + 3);
    expect(a.count).toBe(6);
    expect(host.querySelector('.agr-status-bar')!.textContent).toContain('Sum: 136');
    expect(host.querySelectorAll('.agr-cell-range').length).toBe(6);
    grid.clearRangeSelection();
    expect(grid.getCellRanges()).toEqual([]);
  });
});

describe('excel', () => {
  it('round-trips an xlsx workbook', async () => {
    const bytes = buildXlsx([{ name: 'T', header: ['Name', 'Value', 'Ok'], rows: [['a & <b>', 1.5, true], ['c', -2, false]] }]);
    expect(bytes[0]).toBe(0x50);
    const out = await readXlsx(bytes);
    expect(out.header).toEqual(['Name', 'Value', 'Ok']);
    expect(out.rows).toEqual([['a & <b>', 1.5, true], ['c', -2, false]]);
    expect(colLetter(0)).toBe('A');
    expect(colLetter(27)).toBe('AB');
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686);
  });
  it('exports grid data and imports it back', async () => {
    const blob = grid.getDataAsExcel();
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    grid.setRowData([]);
    const n = await grid.importExcel(blob);
    expect(n).toBe(5);
    expect(grid.getRowData()[2]).toMatchObject({ id: '3', region: 'APAC', pnl: 70 });
  });
});

describe('advanced filter', () => {
  it('describes and evaluates nested expressions', () => {
    const model = { type: 'join' as const, op: 'AND' as const, conditions: [
      { type: 'condition' as const, colId: 'region', op: 'equals' as const, value: 'EMEA' },
      { type: 'join' as const, op: 'OR' as const, conditions: [
        { type: 'condition' as const, colId: 'pnl', op: 'greaterThan' as const, value: 50 },
        { type: 'condition' as const, colId: 'desk', op: 'equals' as const, value: 'Rates' },
      ] },
    ] };
    expect(describeAdvancedFilter(model)).toBe('[region] = "EMEA" AND ([pnl] > 50 OR [desk] = "Rates")');
    const row = data[1];
    expect(evaluateAdvancedFilter(model, (c) => (row as any)[c], (c) => String((row as any)[c]), (c) => c === 'pnl')).toBe(true);
  });
  it('filters the grid and survives state round-trip', () => {
    grid.setAdvancedFilterModel({ type: 'condition', colId: 'pnl', op: 'lessThan', value: 60 });
    expect(grid.getDisplayedRowCount()).toBe(3);
    expect(grid.getAdvancedFilterExpression()).toBe('[Pnl] < 60');
    const state = JSON.parse(JSON.stringify(grid.getState()));
    grid.setAdvancedFilterModel(null);
    expect(grid.getDisplayedRowCount()).toBe(5);
    grid.setState(state);
    expect(grid.getDisplayedRowCount()).toBe(3);
  });
});

describe('saved views', () => {
  it('saves, lists, applies and deletes views', () => {
    grid.setSortModel([{ colId: 'pnl', sort: 'desc' }]);
    grid.setColumnsVisible(['qty'], false);
    grid.saveView('Top P&L');
    grid.setSortModel([]);
    grid.setColumnsVisible(['qty'], true);
    expect(grid.listViews().map((v) => v.name)).toEqual(['Top P&L']);
    expect(grid.applyView('Top P&L')).toBe(true);
    expect(grid.getSortModel()).toEqual([{ colId: 'pnl', sort: 'desc' }]);
    expect(grid.getColumn('qty')!.visible).toBe(false);
    expect(grid.deleteView('Top P&L')).toBe(true);
    expect(grid.listViews()).toEqual([]);
  });
  it('shares a view as a text token that another grid can import', () => {
    grid.setSortModel([{ colId: 'pnl', sort: 'desc' }]);
    grid.setFilterModel({ region: { filterType: 'text', type: 'equals', filter: 'EMEA' } });
    grid.saveView('EMEA by P&L — ünïcode');
    const token = grid.exportView('EMEA by P&L — ünïcode');
    expect(token.startsWith('agv1.')).toBe(true);
    expect(token).toMatch(/^[A-Za-z0-9._-]+$/); // URL-safe
    grid.setSortModel([]);
    grid.setFilterModel({});
    grid.deleteView('EMEA by P&L — ünïcode');
    const v = grid.importView(token, { apply: true });
    expect(v.name).toBe('EMEA by P&L — ünïcode');
    expect(grid.getSortModel()).toEqual([{ colId: 'pnl', sort: 'desc' }]);
    expect(grid.getDisplayedRowCount()).toBe(2);
    expect(grid.listViews().map((x) => x.name)).toEqual(['EMEA by P&L — ünïcode']);
  });

  it('rejects tokens that are not views and never keeps selection from a token', () => {
    expect(() => grid.importView('hello')).toThrow(/not a saved-view link/);
    expect(() => grid.importView('agv1.!!!')).toThrow(/damaged/);
    const evil = 'agv1.' + btoa(JSON.stringify({ name: 'x', state: { version: 1, columnState: [], selectedRowIds: ['1', '2'], filterModel: {} } })).replace(/=+$/, '');
    const v = grid.importView(evil);
    expect(v.state.selectedRowIds).toEqual([]);
    expect(() => grid.importView('agv1.' + btoa(JSON.stringify({ state: { version: 2 } })))).toThrow(/damaged/);
  });
});

describe('side bar & context menu', () => {
  it('renders tool panels that change column visibility and grouping', () => {
    const panel = host.querySelector('.agr-side-panel')!;
    expect(panel.textContent).toContain('Columns');
    const cb = panel.querySelector<HTMLInputElement>('input[aria-label="Show Desk"]')!;
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect(grid.getColumn('desk')!.visible).toBe(false);
    host.querySelector<HTMLButtonElement>('button[aria-label="Group by Region"]')!.click();
    expect(grid.getRowGroupColumns().map((c) => c.colId)).toEqual(['region']);
    grid.closeToolPanel();
    expect(grid.getOpenedToolPanel()).toBeNull();
  });
  it('adds enterprise items to the context menu', () => {
    const items = grid.contextMenuItems(grid.getRowNode('1')!, grid.getColumn('pnl')!);
    expect(items.map((i) => i.name)).toEqual(expect.arrayContaining(['Copy', 'Export', 'View']));
    const exp = items.find((i) => i.name === 'Export')!;
    expect(exp.subMenu!.map((i) => i.name)).toEqual(expect.arrayContaining(['CSV (.csv)', 'Excel (.xlsx)', 'PDF (.pdf)']));
  });
});

describe('server-side datasource', () => {
  it('passes sort/filter to the fetcher and surfaces errors', async () => {
    const calls: any[] = [];
    const ds = createServerSideDatasource<Row>(async (req) => {
      calls.push(req);
      if (req.startRow >= 100) throw new Error('nope');
      return { rows: data, lastRow: data.length };
    });
    const ok = await new Promise<any>((resolve) => ds.getRows({ startRow: 0, endRow: 100, sortModel: [{ colId: 'pnl', sort: 'asc' }], filterModel: {}, quickFilterText: '', successCallback: (rows, last) => resolve({ rows, last }), failCallback: resolve }));
    expect(ok.last).toBe(5);
    expect(calls[0].sortModel).toEqual([{ colId: 'pnl', sort: 'asc' }]);
    const err = await new Promise<any>((resolve) => ds.getRows({ startRow: 100, endRow: 200, sortModel: [], filterModel: {}, quickFilterText: '', successCallback: () => resolve(null), failCallback: resolve }));
    expect(String(err)).toContain('nope');
  });
});

describe('advanced filter builder keeps nested groups', () => {
  it('opening the builder and pressing Apply does not drop a nested OR group', async () => {
    const { AdvancedFilterModule } = await import('../src/index');
    const { ModuleRegistry: MR, createGrid: cg } = await import('@aurum-grid/core');
    MR.register(AdvancedFilterModule);
    const el = document.createElement('div');
    document.body.append(el);
    const g = cg<{ a: string; n: number }>(el, { rowData: [{ a: 'x', n: 1 }, { a: 'y', n: 5 }, { a: 'z', n: 9 }], columnDefs: [{ field: 'a', filter: 'text' }, { field: 'n', filter: 'number' }] });
    const model = { type: 'join' as const, op: 'AND' as const, conditions: [
      { type: 'condition' as const, colId: 'n', op: 'greaterThan' as const, value: 0 },
      { type: 'join' as const, op: 'OR' as const, conditions: [{ type: 'condition' as const, colId: 'a', op: 'equals' as const, value: 'x' }, { type: 'condition' as const, colId: 'a', op: 'equals' as const, value: 'z' }] },
    ] };
    g.setAdvancedFilterModel(model);
    expect(g.getDisplayedRowCount()).toBe(2);
    g.showAdvancedFilterBuilder(el);
    const apply = [...document.querySelectorAll<HTMLButtonElement>('.agr-adv-actions button')].find((b) => b.textContent === 'Apply')!;
    expect(document.querySelector('.agr-adv-nested')!.textContent).toContain('OR');
    apply.click();
    expect(g.getAdvancedFilterModel()).toEqual(model);
    expect(g.getDisplayedRowCount()).toBe(2);
    g.destroy();
    el.remove();
  });
});
