import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions, type IServerSideGetRowsRequest } from '@aurum-grid/core';
import { ServerSideRowModelModule, RowGroupingModule } from '../src/index';

/** The simulated server answers asynchronously; allow for a busy test machine. */
const waitFor = <R>(fn: () => R) => vi.waitFor(fn, { timeout: 5000, interval: 20 });

interface Row { id: string; region: string; n: number }
const ROWS: Row[] = Array.from({ length: 50 }, (_, i) => ({ id: String(i), region: ['EMEA', 'APAC'][i % 2], n: i }));
let host: HTMLDivElement;
let grid: Grid<Row>;
let requests: IServerSideGetRowsRequest[];
beforeEach(() => {
  ModuleRegistry.register(ServerSideRowModelModule, RowGroupingModule);
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
  requests = [];
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
  vi.useRealTimers();
});

/** A server: groups by region when asked, sorts by n, answers after a tick (or never, when `hold`). */
const server = (opts: { hold?: boolean; fail?: () => boolean; info?: unknown } = {}) => ({
  getRows: (p: { request: IServerSideGetRowsRequest; success: (r: { rowData: unknown[]; rowCount?: number; groupLevelInfo?: unknown }) => void; fail: () => void }) => {
    requests.push(p.request);
    if (opts.hold) return;
    const r = p.request;
    let list: unknown[];
    if (r.rowGroupCols.length && !r.groupKeys.length) list = [{ region: 'APAC' }, { region: 'EMEA' }];
    else {
      let rows = ROWS.filter((x) => !r.groupKeys.length || x.region === r.groupKeys[0]);
      const s = r.sortModel[0];
      if (s) rows = rows.slice().sort((a, b) => (s.sort === 'desc' ? b.n - a.n : a.n - b.n));
      list = rows;
    }
    const page = list.slice(r.startRow, r.endRow);
    setTimeout(() => (opts.fail?.() ? p.fail() : p.success({ rowData: page, rowCount: list.length, groupLevelInfo: opts.info })), 0);
  },
});
const make = (o: Partial<GridOptions<Row>> = {}) =>
  (grid = createGrid<Row>(host, {
    rowModelType: 'serverSide',
    columnDefs: [{ field: 'region' }, { field: 'n', sortable: true }],
    getRowId: ({ data }) => (data as Row).id ?? `g-${(data as Row).region}`,
    serverSideDatasource: server() as never,
    ...o,
  }));

describe('server-side loading options', () => {
  it('maxConcurrentDatasourceRequests limits requests in flight', async () => {
    make({ cacheBlockSize: 5, maxConcurrentDatasourceRequests: 1, serverSideDatasource: server({ hold: true }) as never, serverSideInitialRowCount: 20 });
    for (let i = 0; i < 20; i++) grid.getDisplayedRowAtIndex(i);
    await new Promise((r) => setTimeout(r, 5));
    expect(requests.length).toBe(1);
  });
  it('blockLoadDebounceMillis waits before asking the server', async () => {
    vi.useFakeTimers();
    make({ blockLoadDebounceMillis: 200 });
    expect(requests.length).toBe(0);
    vi.advanceTimersByTime(250);
    expect(requests.length).toBe(1);
  });
  it('serverSideInitialRowCount sets the loading rows shown first', () => {
    make({ serverSideInitialRowCount: 7, serverSideDatasource: server({ hold: true }) as never });
    expect(grid.getDisplayedRowCount()).toBe(7);
  });
  it('maxBlocksInCache keeps only the most recently shown blocks', async () => {
    make({ cacheBlockSize: 10, maxBlocksInCache: 2 });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.data?.id).toBe('0'));
    grid.getDisplayedRowAtIndex(15);
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(15)?.stub).toBeFalsy());
    grid.getDisplayedRowAtIndex(25);
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(25)?.stub).toBeFalsy());
    const state = grid.getServerSideGroupLevelState()[0];
    expect(state.maxBlocksInCache).toBe(2);
    const blocks = (grid.getCacheBlockState() as Array<{ blocks: Record<number, string> }>)[0].blocks;
    expect(Object.values(blocks).filter((b) => b === 'loaded').length).toBe(2);
  });
  it('getServerSideGroupLevelParams sets the block size per level', async () => {
    make({ getServerSideGroupLevelParams: ({ level }) => ({ cacheBlockSize: level === 0 ? 7 : 3 }) });
    await waitFor(() => expect(requests.length).toBeGreaterThan(0));
    expect(requests[0].endRow - requests[0].startRow).toBe(7);
    expect(grid.getServerSideGroupLevelState()[0].cacheBlockSize).toBe(7);
  });
  it('groupLevelInfo shows in getServerSideGroupLevelState', async () => {
    make({ serverSideDatasource: server({ info: { total: 50 } }) as never });
    await waitFor(() => expect(grid.getServerSideGroupLevelState()[0].info).toEqual({ total: 50 }));
    expect(grid.getServerSideGroupLevelState()[0]).toMatchObject({ route: [], rowCount: 50, lastRowIndexKnown: true });
  });
  it('retryServerSideLoads loads failed blocks again', async () => {
    let failing = true;
    make({ serverSideDatasource: server({ fail: () => failing }) as never });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.failed).toBe(true));
    failing = false;
    grid.retryServerSideLoads();
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.data?.id).toBe('0'));
  });
  it('applyServerSideRowData puts rows in place without a request', () => {
    make({ serverSideDatasource: server({ hold: true }) as never });
    grid.applyServerSideRowData({ successParams: { rowData: [{ id: 'x', region: 'EMEA', n: 1 }], rowCount: 1 } });
    expect(grid.getDisplayedRowCount()).toBe(1);
    expect(grid.getDisplayedRowAtIndex(0)!.data!.id).toBe('x');
  });
});

describe('server-side grouping options', () => {
  const grouped = (o: Partial<GridOptions<Row>> = {}) => make({ columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'n', sortable: true }], ...o });
  it('purgeClosedRowNodes reloads a group when it opens again', async () => {
    grouped({ purgeClosedRowNodes: true });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.group).toBe(true));
    const g = grid.getDisplayedRowAtIndex(0)!;
    grid.setRowNodeExpanded(g, true);
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(1)?.data?.region).toBe('APAC'));
    const before = requests.length;
    grid.setRowNodeExpanded(g, false);
    grid.setRowNodeExpanded(g, true);
    grid.getDisplayedRowAtIndex(1);
    await waitFor(() => expect(requests.length).toBe(before + 1));
  });
  it('a sort on a leaf column reloads only the leaf levels; serverSideSortAllLevels reloads every level', async () => {
    grouped();
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.group).toBe(true));
    grid.setRowNodeExpanded(grid.getDisplayedRowAtIndex(0)!, true);
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(1)?.data?.id).toBe('1'));
    requests.length = 0;
    grid.setSortModel([{ colId: 'n', sort: 'desc' }]);
    grid.getDisplayedRowAtIndex(1);
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(1)?.data?.id).toBe('49'));
    expect(requests.every((r) => r.groupKeys.length === 1)).toBe(true);
    grid.destroy();
    requests.length = 0;
    grouped({ serverSideSortAllLevels: true });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.group).toBe(true));
    requests.length = 0;
    grid.setSortModel([{ colId: 'n', sort: 'desc' }]);
    grid.getDisplayedRowAtIndex(0);
    await waitFor(() => expect(requests.some((r) => r.groupKeys.length === 0)).toBe(true));
  });
  it('serverSideEnableClientSideSort sorts a fully loaded level in the browser', async () => {
    make({ serverSideEnableClientSideSort: true });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.data?.id).toBe('0'));
    requests.length = 0;
    grid.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(grid.getDisplayedRowAtIndex(0)!.data!.id).toBe('49');
    expect(requests.length).toBe(0);
  });
  it('ssrmExpandAllAffectsAllRows: expandAll opens groups loaded later', async () => {
    grouped({ ssrmExpandAllAffectsAllRows: true, serverSideDatasource: server({ hold: true }) as never });
    grid.expandAll();
    grid.applyServerSideRowData({ successParams: { rowData: [{ region: 'APAC' } as Row], rowCount: 1 } });
    expect(grid.getDisplayedRowAtIndex(0)!.expanded).toBe(true);
  });
  it('isApplyServerSideTransaction can cancel a transaction', async () => {
    make({ isApplyServerSideTransaction: () => false });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.data?.id).toBe('0'));
    expect(grid.applyServerSideTransaction({ add: [{ id: 'new', region: 'EMEA', n: 0 }] })!.status).toBe('Cancelled');
  });
  it('suppressServerSideFullWidthLoadingRow: loading rows are drawn per cell', () => {
    make({ serverSideDatasource: server({ hold: true }) as never, suppressServerSideFullWidthLoadingRow: true });
    expect(host.querySelector('.agr-row-loading .agr-loading-cell')).toBeTruthy();
  });
});

describe('server-side selection state', () => {
  it('selectAll covers rows not loaded yet; toggled rows are remembered', async () => {
    make({ rowSelection: { mode: 'multiRow' } });
    await waitFor(() => expect(grid.getDisplayedRowAtIndex(0)?.data?.id).toBe('0'));
    grid.selectAll();
    grid.getDisplayedRowAtIndex(0)!.setSelected(false);
    expect(grid.getServerSideSelectionState()).toEqual({ selectAll: true, toggledNodes: ['0'] });
    grid.setServerSideSelectionState({ selectAll: false, toggledNodes: ['3'] });
    expect(grid.getDisplayedRowAtIndex(3)!.selected).toBe(true);
    expect(grid.getDisplayedRowAtIndex(0)!.selected).toBe(false);
  });
});

describe('client-side selection helpers', () => {
  it('selectAll modes, deprecated helpers and getBestCostNodeSelection', async () => {
    ModuleRegistry.unregisterAll();
    const { registerEnterprise } = await import('../src/index');
    registerEnterprise();
    grid = createGrid<Row>(host, {
      columnDefs: [{ field: 'region', rowGroup: true }, { field: 'n', filter: 'number' }],
      rowData: ROWS.slice(0, 6).map((r) => ({ ...r })),
      getRowId: ({ data }) => data.id,
      rowSelection: { mode: 'multiRow' },
      groupDefaultExpanded: -1,
    });
    grid.setFilterModel({ n: { filterType: 'number', type: 'lessThan', filter: 3 } });
    grid.selectAll('filtered');
    expect(grid.getSelectedNodes().map((n) => n.id).sort()).toEqual(['0', '1', '2']);
    grid.deselectAllFiltered();
    expect(grid.getSelectedNodes()).toEqual([]);
    grid.setFilterModel(null);
    grid.selectAll();
    expect(grid.getSelectedNodes().length).toBe(6);
    grid.getRowNode('1')!.setSelected(false);
    const best = grid.getBestCostNodeSelection()!.map((n) => (n.group ? `G:${n.key}` : n.id));
    expect(best).toEqual(['G:EMEA', '3', '5']);
    expect(grid.getInfiniteRowCount()).toBeUndefined();
  });
});
