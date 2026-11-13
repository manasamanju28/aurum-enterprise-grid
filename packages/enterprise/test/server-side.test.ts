import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions, type IServerSideGetRowsRequest } from '@aurum-grid/core';
import { createMemoryServerSideDatasource, ServerSideRowModelModule, RowGroupingModule, SetFilterModule } from '../src/index';

interface Case {
  id: string;
  region: string;
  risk: string;
  status: string;
  amount: number;
}

const REGIONS = ['EMEA', 'Americas', 'APAC'];
const RISKS = ['High', 'Medium', 'Low'];
const STATUSES = ['Open', 'Review', 'Closed'];

function cases(n: number): Case[] {
  const out: Case[] = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = { id: `C${i}`, region: REGIONS[i % 3], risk: RISKS[Math.floor(i / 3) % 3], status: STATUSES[i % 7 % 3], amount: (i * 7919) % 10_000 };
  }
  return out;
}

let host: HTMLDivElement;
let grid: Grid<Case>;

beforeEach(() => {
  ModuleRegistry.register(ServerSideRowModelModule, RowGroupingModule, SetFilterModule);
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});

function make(opts: Partial<GridOptions<Case>>): Grid<Case> {
  grid = createGrid<Case>(host, {
    rowModelType: 'serverSide',
    cacheBlockSize: 50,
    columnDefs: [
      { field: 'region', rowGroup: true, hide: true },
      { field: 'risk' },
      { field: 'status', filter: 'set' },
      { field: 'amount', type: 'numericColumn', aggFunc: 'sum', sortable: true },
      { field: 'id' },
    ],
    getRowId: ({ data, parentKeys }) => `${(parentKeys ?? []).join('/')}#${data.id}`,
    ...opts,
  });
  return grid;
}

const row = (i: number) => grid.getDisplayedRowAtIndex(i)!;

describe('server-side row model', () => {
  it('loads top-level groups from the server with counts and aggregates', async () => {
    const data = cases(3000);
    const requests: IServerSideGetRowsRequest[] = [];
    make({ serverSideDatasource: createMemoryServerSideDatasource(data, { onRequest: (r) => requests.push(r) }) });
    expect(row(0).stub).toBe(true);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    expect(requests[0]).toMatchObject({
      startRow: 0, endRow: 50, groupKeys: [], pivotMode: false,
      rowGroupCols: [{ id: 'region', field: 'region' }],
      valueCols: [{ id: 'amount', aggFunc: 'sum' }],
    });
    const g = row(0);
    expect(g.group).toBe(true);
    expect(g.key).toBe('Americas');
    expect(g.childCount).toBe(1000);
    const expected = data.filter((c) => c.region === 'Americas').reduce((a, c) => a + c.amount, 0);
    expect(grid.getCellValue(g, 'amount')).toBe(expected);
    expect(host.querySelector('.agr-group-count')!.textContent).toBe('(1,000)');
  });

  it('opens a group lazily and sends its groupKeys', async () => {
    const requests: IServerSideGetRowsRequest[] = [];
    make({ serverSideDatasource: createMemoryServerSideDatasource(cases(3000), { onRequest: (r) => requests.push(r) }) });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    expect([row(0).key, row(1).key, row(2).key]).toEqual(['Americas', 'APAC', 'EMEA']);
    grid.setRowNodeExpanded(row(1), true); // APAC
    expect(row(2).stub).toBe(true);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3 + 1000));
    expect(requests.at(-1)!.groupKeys).toEqual(['APAC']);
    expect(row(2).data!.region).toBe('APAC');
    expect(row(2).level).toBe(1);
    // Only the block on screen was fetched for the child group, not all 1,000 rows.
    expect(row(1001).stub).toBe(true);
    expect(requests.filter((r) => r.groupKeys[0] === 'APAC').length).toBeLessThan(3);
    await vi.waitFor(() => expect(row(1001).data?.region).toBe('APAC'));
    expect(row(1002).key).toBe('EMEA');
    expect(requests.filter((r) => r.groupKeys[0] === 'APAC').every((r) => r.endRow - r.startRow === 50)).toBe(true);
    grid.setRowNodeExpanded(row(1), false);
    expect(grid.getDisplayedRowCount()).toBe(3);
  });

  it('supports multi-level grouping', async () => {
    make({
      serverSideDatasource: createMemoryServerSideDatasource(cases(900)),
      columnDefs: [
        { field: 'region', rowGroup: true, rowGroupIndex: 0, hide: true },
        { field: 'risk', rowGroup: true, rowGroupIndex: 1, hide: true },
        { field: 'amount', aggFunc: 'sum' },
        { field: 'id' },
      ],
      isServerSideGroupOpenByDefault: ({ route }) => route.length === 1 && route[0] === 'APAC',
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3 + 3));
    expect(row(1).key).toBe('APAC');
    expect(row(1).expanded).toBe(true);
    expect([row(2).key, row(3).key, row(4).key]).toEqual(['High', 'Low', 'Medium']);
    expect(row(2).level).toBe(1);
    expect(row(2).childCount).toBe(100);
    grid.setRowNodeExpanded(row(2), true);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(6 + 100));
    expect(row(3).data).toMatchObject({ region: 'APAC', risk: 'High' });
  });

  it('sends sort and filter to the server and reloads', async () => {
    const requests: IServerSideGetRowsRequest[] = [];
    make({
      serverSideDatasource: createMemoryServerSideDatasource(cases(3000), { onRequest: (r) => requests.push(r) }),
      columnDefs: [{ field: 'status', filter: 'set' }, { field: 'amount', sortable: true }, { field: 'id' }],
    });
    await vi.waitFor(() => expect(row(0).stub).toBe(false));
    grid.setSortModel([{ colId: 'amount', sort: 'desc' }]);
    grid.setFilterModel({ status: { filterType: 'set', values: ['Open'] } });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(cases(3000).filter((c) => c.status === 'Open').length));
    const last = requests.at(-1)!;
    expect(last.sortModel).toEqual([{ colId: 'amount', sort: 'desc' }]);
    expect(last.filterModel).toEqual({ status: { filterType: 'set', values: ['Open'] } });
    const a = row(0).data!.amount;
    const b = row(1).data!.amount;
    expect(a).toBeGreaterThanOrEqual(b);
    expect(row(0).data!.status).toBe('Open');
  });

  it('changing the grouping purges and regroups', async () => {
    make({ serverSideDatasource: createMemoryServerSideDatasource(cases(300)) });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    grid.setRowGroupColumns(['status']);
    await vi.waitFor(() => expect(row(0).key).toBe('Closed'));
    grid.setRowGroupColumns([]);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(300));
    expect(row(0).group).toBe(false);
  });

  it('refreshServerSide keeps rows on screen while reloading, and can target one route', async () => {
    const data = cases(300);
    const requests: IServerSideGetRowsRequest[] = [];
    make({ serverSideDatasource: createMemoryServerSideDatasource(data, { onRequest: (r) => requests.push(r) }) });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    grid.setRowNodeExpanded(row(0), true);
    await vi.waitFor(() => expect(row(1).stub).toBe(false));
    const before = requests.length;
    grid.refreshServerSide({ route: ['Americas'] });
    expect(row(1).stub).toBe(false); // old rows stay visible
    await vi.waitFor(() => expect(requests.length).toBe(before + 1));
    expect(requests.at(-1)!.groupKeys).toEqual(['Americas']);
    grid.refreshServerSide({ purge: true });
    expect(row(0).stub).toBe(true);
    await vi.waitFor(() => expect(row(0).key).toBe('Americas'));
    expect(row(0).expanded).toBe(true); // open state survives a purge
  });

  it('shows failed blocks and recovers on refresh', async () => {
    let fail = true;
    make({
      columnDefs: [{ field: 'id' }],
      serverSideDatasource: {
        getRows: (p) => setTimeout(() => (fail ? p.fail() : p.success({ rowData: cases(10), rowCount: 10 })), 0),
      },
    });
    await vi.waitFor(() => expect(row(0).failed).toBe(true));
    fail = false;
    grid.refreshServerSide();
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(10));
  });

  it('ignores responses that arrive after a purge', async () => {
    const pending: Array<() => void> = [];
    make({
      columnDefs: [{ field: 'id' }],
      serverSideDatasource: {
        getRows: (p) => pending.push(() => p.success({ rowData: [{ id: 'stale', region: '', risk: '', status: '', amount: 0 }], rowCount: 1 })),
      },
    });
    grid.getDisplayedRowAtIndex(0);
    expect(pending.length).toBe(1);
    grid.refreshServerSide({ purge: true });
    pending[0]();
    expect(grid.getDisplayedRowAtIndex(0)!.stub).toBe(true);
  });

  it('handles a million rows without building a million-row array', async () => {
    const data = cases(1_000_000);
    const ds = createMemoryServerSideDatasource(data);
    make({ serverSideDatasource: ds, cacheBlockSize: 100 });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    expect(row(1).key).toBe('APAC');
    grid.setRowNodeExpanded(row(1), true); // APAC: 333,333 cases
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3 + 333_333), { timeout: 5000 });
    const t0 = performance.now();
    const deep = grid.getDisplayedRowAtIndex(2 + 250_000)!;
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(50);
    expect(deep.stub).toBe(true);
    await vi.waitFor(() => expect(grid.getDisplayedRowAtIndex(2 + 250_000)!.stub).toBe(false), { timeout: 5000 });
    expect(grid.getDisplayedRowAtIndex(2 + 250_000)!.data!.region).toBe('APAC');
    expect(grid.getDisplayedRowAtIndex(3 + 333_333 - 1)!.key).toBe('EMEA');
    expect(host.querySelectorAll('.agr-row').length).toBeLessThan(80);
    expect(ds.requests).toBeLessThan(10);
  }, 20_000);
});
