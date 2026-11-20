import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';
registerEnterprise();

interface Order { id: string; customer: string; lines: Array<{ sku: string; qty: number }> }
let host: HTMLDivElement;
let grid: Grid<Order>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const orders = (): Order[] => [
  { id: 'o1', customer: 'Ann', lines: [{ sku: 'A', qty: 1 }, { sku: 'B', qty: 2 }] },
  { id: 'o2', customer: 'Bob', lines: [{ sku: 'C', qty: 5 }] },
];
const make = (extra: Record<string, unknown> = {}) =>
  (grid = createGrid<Order>(host, {
    columnDefs: [{ field: 'customer' }],
    rowData: orders(),
    getRowId: ({ data }) => data.id,
    masterDetail: true,
    detailCellRendererParams: {
      detailGridOptions: { columnDefs: [{ field: 'sku' }, { field: 'qty' }] },
      getDetailRowData: ({ data, successCallback }) => successCallback(data.lines),
    },
    ...extra,
  }));

describe('master / detail with nested grids (AG Grid)', () => {
  it('opens a real grid inside the detail row and registers it', () => {
    make();
    grid.getRowNode('o1')!.setExpanded(true);
    const info = grid.getDetailGridInfo('detail_o1')!;
    expect(info).toBeTruthy();
    expect(info.api!.getDisplayedRowCount()).toBe(2);
    expect(host.querySelectorAll('.agr-detail-inner .agr-root').length).toBe(1);
    const ids: string[] = [];
    grid.forEachDetailGridInfo((i) => ids.push(i.id));
    expect(ids).toEqual(['detail_o1']);
  });

  it('closing destroys the detail grid unless keepDetailRows', () => {
    make();
    const n = grid.getRowNode('o1')!;
    n.setExpanded(true);
    n.setExpanded(false);
    expect(grid.getDetailGridInfo('detail_o1')).toBeUndefined();
    grid.destroy();
    host.replaceChildren();
    make({ keepDetailRows: true });
    const m = grid.getRowNode('o1')!;
    m.setExpanded(true);
    const api = grid.getDetailGridInfo('detail_o1')!.api;
    m.setExpanded(false);
    expect(grid.getDetailGridInfo('detail_o1')!.api).toBe(api);
    m.setExpanded(true);
    expect(grid.getDetailGridInfo('detail_o1')!.api).toBe(api);
  });

  it('masterDefaultExpanded / isMasterOpenByDefault and a template', () => {
    make({ isMasterOpenByDefault: ({ rowNode }: { rowNode: { id: string } }) => rowNode.id === 'o2' });
    expect(grid.getRowNode('o2')!.expanded).toBe(true);
    expect(grid.getRowNode('o1')!.expanded).toBe(false);
    grid.destroy();
    host.replaceChildren();
    make({
      masterDefaultExpanded: -1,
      detailCellRendererParams: {
        template: '<div><h3 class="t">Lines</h3><div ref="eDetailGrid" class="g"></div><script>bad()</script></div>',
        detailGridOptions: { columnDefs: [{ field: 'sku' }] },
        getDetailRowData: ({ data, successCallback }: { data: Order; successCallback: (r: unknown[]) => void }) => successCallback(data.lines),
      },
    });
    expect(grid.getRowNode('o1')!.expanded).toBe(true);
    expect(host.querySelector('.agr-detail-inner h3.t')!.textContent).toBe('Lines');
    expect(host.querySelector('.agr-detail-inner script')).toBeNull();
    expect(host.querySelector('.agr-detail-inner .g .agr-root')).toBeTruthy();
  });

  it('find with searchDetail counts matches in detail grids', () => {
    make({ findSearchValue: 'C', findOptions: { searchDetail: true } });
    grid.getRowNode('o2')!.setExpanded(true);
    expect(grid.findGetTotalMatches()).toBe(1);
  });

  it('find with searchDetail steps into open detail grids in row order', () => {
    // 'b': twice in Bob (master row o2) and sku B (detail of o1, which sits between o1 and o2)
    make({ findSearchValue: 'b', findOptions: { searchDetail: true } });
    grid.getRowNode('o1')!.setExpanded(true);
    expect(grid.findGetTotalMatches()).toBe(3);
    const detail = grid.getDetailGridInfo('detail_o1')!.api as unknown as Grid<{ sku: string }>;
    grid.findNext();
    expect(grid.findGetActiveMatch()).toBeNull();
    expect(detail.findGetActiveMatch()!.node.data!.sku).toBe('B');
    grid.findNext();
    expect(grid.findGetActiveMatch()!.node.id).toBe('o2');
    expect(detail.findGetActiveMatch()).toBeNull();
    expect(grid.findGetActiveMatch()!.numInMatch).toBe(1);
    grid.findNext();
    expect(grid.findGetActiveMatch()!.numInMatch).toBe(2);
    grid.findNext();
    expect(detail.findGetActiveMatch()!.node.data!.sku).toBe('B');
    grid.findPrevious();
    expect(grid.findGetActiveMatch()!.numInMatch).toBe(2);
  });
});
