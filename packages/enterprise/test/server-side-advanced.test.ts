import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type IServerSideGetRowsRequest } from '@aurum-grid/core';
import { createMemoryServerSideDatasource, ServerSideRowModelModule, RowGroupingModule, PivotModule } from '../src/index';

let host: HTMLDivElement;
let grid: Grid<any>;
beforeEach(() => {
  ModuleRegistry.register(ServerSideRowModelModule, RowGroupingModule, PivotModule);
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});
const row = (i: number) => grid.getDisplayedRowAtIndex(i)!;

describe('server-side tree data', () => {
  // A file system: folders are groups; the server answers per folder path.
  const FS: Record<string, Array<{ name: string; folder?: boolean; size?: number }>> = {
    '': [{ name: 'docs', folder: true }, { name: 'src', folder: true }, { name: 'README.md', size: 4 }],
    'docs': [{ name: 'guide.md', size: 10 }, { name: 'img', folder: true }],
    'docs/img': [{ name: 'logo.png', size: 99 }],
    'src': [{ name: 'index.ts', size: 2 }],
  };

  it('loads children of any row on demand, at any depth', async () => {
    const requests: IServerSideGetRowsRequest[] = [];
    grid = createGrid(host, {
      rowModelType: 'serverSide', treeData: true,
      isServerSideGroup: (d) => !!d.folder, getServerSideGroupKey: (d) => d.name,
      columnDefs: [{ field: 'size' }],
      autoGroupColumnDef: { headerName: 'Name', field: 'name' },
      serverSideDatasource: {
        getRows: (p) => {
          requests.push(p.request);
          const list = FS[p.request.groupKeys.join('/')] ?? [];
          setTimeout(() => p.success({ rowData: list, rowCount: list.length }), 0);
        },
      },
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(3));
    expect(requests[0].rowGroupCols).toEqual([]);
    expect(row(0).group).toBe(true);
    expect(row(2).group).toBe(false); // README.md
    grid.setRowNodeExpanded(row(0), true);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(5));
    expect(requests.at(-1)!.groupKeys).toEqual(['docs']);
    await vi.waitFor(() => expect(row(2).group).toBe(true)); // docs/img
    expect(row(2).level).toBe(1);
    grid.setRowNodeExpanded(row(2), true);
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(6));
    expect(requests.at(-1)!.groupKeys).toEqual(['docs', 'img']);
    await vi.waitFor(() => expect(row(3).data?.name).toBe('logo.png'));
    expect(row(3).level).toBe(2);
  });
});

describe('server-side pivoting', () => {
  const sales = [
    { country: 'UK', year: 2025, metal: 'gold', amount: 10 },
    { country: 'UK', year: 2026, metal: 'gold', amount: 5 },
    { country: 'UK', year: 2026, metal: 'silver', amount: 3 },
    { country: 'FR', year: 2025, metal: 'gold', amount: 7 },
  ];

  it('sends pivotCols, builds column groups from pivotResultFields, and turns off cleanly', async () => {
    const requests: IServerSideGetRowsRequest[] = [];
    grid = createGrid(host, {
      rowModelType: 'serverSide', pivotMode: true,
      columnDefs: [
        { field: 'country', rowGroup: true },
        { field: 'year', pivot: true },
        { field: 'metal', pivot: true },
        { field: 'amount', aggFunc: 'sum', headerName: 'Amount' },
      ],
      serverSideDatasource: createMemoryServerSideDatasource(sales, { onRequest: (r) => requests.push(r) }),
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(2));
    expect(requests[0]).toMatchObject({ pivotMode: true, pivotCols: [{ id: 'year' }, { id: 'metal' }], valueCols: [{ id: 'amount', aggFunc: 'sum' }] });
    await vi.waitFor(() => expect(grid.getColumn('2025_gold_amount')).toBeDefined());
    const ids = grid.getAllDisplayedColumns().map((c) => c.colId);
    expect(ids).toEqual(expect.arrayContaining(['2025_gold_amount', '2026_gold_amount', '2026_silver_amount']));
    expect(ids).not.toContain('amount');
    expect(host.textContent).toContain('2026');
    expect(host.textContent).toContain('silver');
    const uk = [0, 1].map(row).find((n) => n.key === 'UK')!;
    expect(grid.getCellValue(uk, '2026_gold_amount')).toBe(5);
    expect(grid.getCellValue(uk, '2026_silver_amount')).toBe(3);
    expect(uk.leafGroup).toBe(true); // nothing to open at the bottom of a pivot
    expect(host.querySelector('.agr-row[data-row-index="0"] .agr-group-toggle')).toBeNull();

    grid.setGridOption('pivotMode', false);
    await vi.waitFor(() => expect(grid.getColumn('amount')).toBeDefined());
    expect(grid.getColumn('2025_gold_amount')).toBeUndefined();
    expect(requests.at(-1)!.pivotMode).toBe(false);
  });
});

describe('server-side transactions', () => {
  const make = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, v: i }));

  it('updates, adds and removes loaded rows without reloading', async () => {
    const rows = make(30);
    const ds = createMemoryServerSideDatasource(rows);
    const spy = vi.spyOn(ds, 'getRows');
    grid = createGrid(host, {
      rowModelType: 'serverSide', cacheBlockSize: 10, getRowId: ({ data }) => data.id,
      columnDefs: [{ field: 'id' }, { field: 'v' }], serverSideDatasource: ds,
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(30));
    await vi.waitFor(() => expect(row(9).stub).toBe(false));
    const calls = spy.mock.calls.length;

    let r = grid.applyServerSideTransaction({ update: [{ id: 'r1', v: 100 }] })!;
    expect(r.status).toBe('Success');
    expect(r.update.map((n) => n.id)).toEqual(['r1']);
    expect(grid.getCellValue(row(1), 'v')).toBe(100);

    r = grid.applyServerSideTransaction({ remove: [{ id: 'r0', v: 0 }], add: [{ id: 'new', v: -1 }], addIndex: 2 })!;
    expect(r.remove.map((n) => n.id)).toEqual(['r0']);
    expect(row(0).id).toBe('r1');
    expect(row(2).id).toBe('new');
    expect(grid.getDisplayedRowCount()).toBe(30);
    expect(spy.mock.calls.length).toBe(calls); // nothing reloaded for the rows on screen

    expect(grid.applyServerSideTransaction({ route: ['nope'], add: [{ id: 'x', v: 0 }] })!.status).toBe('StoreNotFound');
  });

  it('async transactions are batched into one redraw', async () => {
    grid = createGrid(host, {
      rowModelType: 'serverSide', cacheBlockSize: 50, getRowId: ({ data }) => data.id, asyncTransactionWaitMillis: 20,
      columnDefs: [{ field: 'id' }, { field: 'v' }], serverSideDatasource: createMemoryServerSideDatasource(make(5)),
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(5));
    const updated = vi.fn();
    grid.addEventListener('modelUpdated', updated);
    const done: string[] = [];
    for (let i = 0; i < 5; i++) grid.applyServerSideTransactionAsync({ update: [{ id: `r${i}`, v: i * 10 }] }, (res) => done.push(res!.status));
    expect(done).toEqual([]);
    await vi.waitFor(() => expect(done).toHaveLength(5));
    expect(updated).toHaveBeenCalledTimes(1);
    expect(grid.getCellValue(row(4), 'v')).toBe(40);
  });
});

describe('server-side group counts', () => {
  it('shows no "(0)" when the server sends no child count', async () => {
    grid = createGrid(host, {
      rowModelType: 'serverSide', treeData: true,
      isServerSideGroup: (d) => !!d.folder, getServerSideGroupKey: (d) => d.name,
      columnDefs: [{ field: 'size' }],
      autoGroupColumnDef: { headerName: 'Name', field: 'name' },
      serverSideDatasource: { getRows: (p) => setTimeout(() => p.success({ rowData: p.request.groupKeys.length ? [] : [{ name: 'a', folder: true }, { name: 'b', folder: true, childCount: 4 }], rowCount: 2 }), 0) },
    });
    await vi.waitFor(() => expect(row(1).data?.name).toBe('b'));
    const counts = [...host.querySelectorAll('.agr-group-count')].map((e) => e.textContent);
    expect(counts).toEqual(['(4)']);
  });
});
