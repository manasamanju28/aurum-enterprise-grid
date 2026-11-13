import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, filterKindFor, type Grid } from '../src/index';
import { registerEnterprise, LicenseManager } from '@aurum-grid/enterprise';

interface Row { id: string; desk: string; qty: number; path: string[] }
const data: Row[] = [
  { id: '1', desk: 'FX', qty: 10, path: ['A'] },
  { id: '2', desk: 'FX', qty: 20, path: ['A', 'B'] },
  { id: '3', desk: 'Rates', qty: 5, path: ['C'] },
];

let host: HTMLDivElement;
let grid: Grid<Row> | null = null;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  grid?.destroy();
  grid = null;
  host.remove();
  warn.mockRestore();
  ModuleRegistry.unregisterAll();
});

describe('Community edition (no Enterprise registered)', () => {
  it('never shows a licence notice', () => {
    grid = createGrid<Row>(host, { columnDefs: [{ field: 'desk' }], rowData: data });
    expect(host.querySelector<HTMLElement>('.agr-watermark')!.hidden).toBe(true);
    expect(host.querySelector('.agr-unlicensed')).toBeNull();
  });

  it('shows rows flat when grouping is asked for, and says once which package adds it', () => {
    grid = createGrid<Row>(host, { columnDefs: [{ field: 'desk', rowGroup: true }, { field: 'qty', aggFunc: 'sum' }], rowData: data });
    expect(grid.getDisplayedRowCount()).toBe(3);
    expect(grid.getDisplayedRowAtIndex(0)!.group).toBe(false);
    expect(grid.getColumn('ag-Grid-AutoColumn')).toBeUndefined();
    grid.refreshCells?.();
    const msgs = warn.mock.calls.map((c) => String(c[0]));
    expect(msgs.filter((m) => m.includes('Row grouping and aggregation is an Enterprise feature')).length).toBe(1);
    expect(msgs[0]).toContain('@aurum-grid/enterprise');
  });

  it('tree data, master/detail and the set filter fall back gracefully', () => {
    grid = createGrid<Row>(host, {
      treeData: true, getDataPath: (d) => d.path, masterDetail: true,
      columnDefs: [{ field: 'desk', filter: 'set' }], rowData: data,
    });
    expect(grid.getDisplayedRowCount()).toBe(3);
    expect(filterKindFor(grid.getColumn('desk')!)).toBe('text');
    const msgs = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(msgs).toContain('Tree data is an Enterprise feature');
    expect(msgs).toContain('Master / detail is an Enterprise feature');
    expect(msgs).toContain('The set filter is an Enterprise feature');
  });

  it('server-side row model and bulk update are Enterprise', () => {
    grid = createGrid<Row>(host, { rowModelType: 'serverSide', serverSideDatasource: { getRows: () => {} }, columnDefs: [{ field: 'desk', editable: true }], rowData: data });
    expect(grid.isServerSide()).toBe(false);
    expect(grid.bulkUpdate({ colId: 'desk', value: 'X', nodes: [] }).updated).toBe(0);
    const msgs = warn.mock.calls.map((c) => String(c[0])).join('\n');
    expect(msgs).toContain('The server-side row model is an Enterprise feature');
    expect(msgs).toContain('Bulk update is an Enterprise feature');
  });
});

describe('Enterprise edition', () => {
  it('registerEnterprise() turns the features on and runs the licence check', async () => {
    registerEnterprise();
    grid = createGrid<Row>(host, { columnDefs: [{ field: 'desk', rowGroup: true }, { field: 'qty', aggFunc: 'sum' }], rowData: data });
    expect(grid.getDisplayedRowAtIndex(0)!.group).toBe(true);
    expect(grid.getDisplayedRowAtIndex(0)!.aggData!.qty).toBe(30);
    expect(warn).not.toHaveBeenCalled();
    // An invalid key shows the notice on Enterprise grids.
    await LicenseManager.setLicenseKey('AGRID1.not-a-real-key');
    await LicenseManager.ready();
    expect(host.querySelector<HTMLElement>('.agr-watermark')!.hidden).toBe(false);
    expect(host.querySelector('.agr-watermark')!.textContent).toContain('Aurum Grid Enterprise');
    await LicenseManager.setLicenseKey(null);
  });
});
