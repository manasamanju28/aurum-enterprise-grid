import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type IViewportDatasourceParams } from '@aurum-grid/core';
import { ViewportRowModelModule } from '../src/index';

let host: HTMLDivElement;
let grid: Grid<any>;
beforeEach(() => {
  ModuleRegistry.register(ViewportRowModelModule);
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});

/** A fake price server: 10,000 instruments; pushes prices only for the requested range. */
function priceServer() {
  let params: IViewportDatasourceParams | null = null;
  const ranges: Array<[number, number]> = [];
  const push = (first: number, last: number, bump = 0) => {
    const data: Record<number, unknown> = {};
    for (let i = first; i <= last; i++) data[i] = { code: `I${i}`, price: 100 + i + bump };
    params!.setRowData(data);
  };
  return {
    ranges,
    push,
    ds: {
      init(p: IViewportDatasourceParams) { params = p; setTimeout(() => p.setRowCount(10_000), 0); },
      setViewportRange(first: number, last: number) { ranges.push([first, last]); setTimeout(() => push(first, last), 0); },
      destroy: vi.fn(),
    },
  };
}

describe('viewport row model', () => {
  it('asks only for the visible range and shows pushed rows', async () => {
    const srv = priceServer();
    grid = createGrid(host, { rowModelType: 'viewport', viewportDatasource: srv.ds, columnDefs: [{ field: 'code' }, { field: 'price' }] });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(10_000));
    await vi.waitFor(() => expect(srv.ranges.length).toBeGreaterThan(0));
    const [first, last] = srv.ranges[0];
    expect(first).toBe(0);
    expect(last).toBeLessThan(60); // a screenful plus the buffer, not 10,000
    expect((last + 1) % 5).toBe(0); // rounded to the page size
    await vi.waitFor(() => expect(grid.getDisplayedRowAtIndex(0)!.data?.code).toBe('I0'));

    // a push for rows already on screen updates them in place
    srv.push(0, 4, 50);
    expect(grid.getCellValue(grid.getDisplayedRowAtIndex(2)!, 'price')).toBe(152);

    // scrolling far away asks for a new range
    grid.ensureIndexVisible(5000, 'top');
    await vi.waitFor(() => expect(srv.ranges.at(-1)![0]).toBeGreaterThan(4000));
    await vi.waitFor(() => expect(grid.getDisplayedRowAtIndex(5000)!.data?.code).toBe('I5000'));
  });

  it('needs @aurum-grid/enterprise and cleans up on destroy', async () => {
    const srv = priceServer();
    grid = createGrid(host, { rowModelType: 'viewport', viewportDatasource: srv.ds, columnDefs: [{ field: 'code' }] });
    grid.destroy();
    expect(srv.ds.destroy).toHaveBeenCalled();
    ModuleRegistry.unregisterAll();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    grid = createGrid(host, { rowModelType: 'viewport', viewportDatasource: priceServer().ds, columnDefs: [{ field: 'code' }] });
    expect(grid.getDisplayedRowCount()).toBe(0);
    expect(String(warn.mock.calls[0][0])).toContain('The viewport row model needs @aurum-grid/enterprise');
    warn.mockRestore();
  });
});
