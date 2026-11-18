import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; a: string; b: string; c: string }
let host: HTMLDivElement;
let grid: Grid<R>;
const extra: Grid<R>[] = [];
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  extra.splice(0).forEach((g) => g.destroy());
  host.remove();
});
const rows = (): R[] => [{ id: '1', a: 'a1', b: 'b1', c: 'c1' }];
const make = (o: Partial<GridOptions<R>> = {}, el = host) => {
  const g = createGrid<R>(el, { columnDefs: [{ field: 'a' }, { field: 'b' }, { field: 'c' }], rowData: rows(), getRowId: ({ data }) => data.id, ...o });
  if (el === host) grid = g;
  else extra.push(g);
  return g;
};
const ids = (g: Grid<R> = grid) => g.getAllDisplayedColumns().map((c) => c.colId);
const hdr = (colId: string) => host.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${colId}"]`)!;
const dt = () => {
  const data: Record<string, string> = {};
  return { data, types: [] as string[], setData(k: string, v: string) { data[k] = v; this.types.push(k); }, getData: (k: string) => data[k] ?? '', dropEffect: 'move', effectAllowed: '' };
};
const fire = (el: Element, type: string, transfer: unknown, props: Record<string, unknown> = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: transfer });
  for (const [k, v] of Object.entries(props)) Object.defineProperty(e, k, { value: v });
  el.dispatchEvent(e);
  return e;
};

describe('column moving', () => {
  it('suppressMovableColumns: headers are not draggable', () => {
    make({ suppressMovableColumns: true });
    expect(hdr('a').getAttribute('draggable')).toBeNull();
  });
  it('columns move while dragging by default; only on drop with suppressMoveWhenColumnDragging', () => {
    make();
    const t = dt();
    fire(hdr('a'), 'dragstart', t);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-column-moving')).toBe(true);
    fire(hdr('c'), 'dragover', t, { clientX: 0 });
    expect(ids()).toEqual(['b', 'c', 'a']);
    fire(document.body, 'drop', t);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-column-moving')).toBe(false);
    grid.destroy();
    make({ suppressMoveWhenColumnDragging: true, suppressColumnMoveAnimation: true });
    const t2 = dt();
    fire(hdr('a'), 'dragstart', t2);
    expect(host.querySelector('.agr-root')!.classList.contains('agr-column-moving')).toBe(false);
    fire(hdr('c'), 'dragover', t2, { clientX: 0 });
    expect(ids()).toEqual(['a', 'b', 'c']);
    fire(hdr('c'), 'drop', t2);
    expect(ids()).toEqual(['b', 'c', 'a']);
  });
  it('maintainColumnOrder keeps the order after new column definitions', () => {
    make({ maintainColumnOrder: true });
    grid.moveColumns(['c'], 0);
    grid.setGridOption('columnDefs', [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'id' as never }]);
    expect(ids()).toEqual(['c', 'a', 'b', 'id']);
    grid.destroy();
    make();
    grid.moveColumns(['c'], 0);
    grid.setGridOption('columnDefs', [{ field: 'a' }, { field: 'b' }, { field: 'c' }, { field: 'id' as never }]);
    expect(ids()).toEqual(['a', 'b', 'c', 'id']); // AG Grid default: the new definitions' order
  });
});

describe('grouping from the UI changes visibility', () => {
  const menuGroup = (colId: string) => (grid as unknown as { uiGroupBy(id: string): void }).uiGroupBy(colId);
  const menuUngroup = (colId: string) => (grid as unknown as { uiUngroup(id: string): void }).uiUngroup(colId);
  it('hides on group and shows on un-group by default', () => {
    make();
    menuGroup('a');
    expect(grid.getColumn('a')!.visible).toBe(false);
    menuUngroup('a');
    expect(grid.getColumn('a')!.visible).toBe(true);
  });
  it('suppressGroupChangesColumnVisibility (true / one side / deprecated options)', () => {
    make({ suppressGroupChangesColumnVisibility: 'suppressHideOnGroup' });
    menuGroup('a');
    expect(grid.getColumn('a')!.visible).toBe(true);
    grid.destroy();
    make({ suppressMakeColumnVisibleAfterUnGroup: true });
    menuGroup('a');
    menuUngroup('a');
    expect(grid.getColumn('a')!.visible).toBe(false);
    grid.destroy();
    make({ suppressGroupChangesColumnVisibility: true });
    menuGroup('b');
    expect(grid.getColumn('b')!.visible).toBe(true);
  });
  it('the API does not change visibility', () => {
    make();
    grid.addRowGroupColumn('a');
    expect(grid.getColumn('a')!.visible).toBe(true);
  });
});

describe('resizing', () => {
  const resize = (colId: string, dx: number, shiftKey = false) => {
    const grip = hdr(colId).querySelector<HTMLElement>('.agr-resize-handle')!;
    grip.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, clientX: 100, shiftKey }), { pointerId: 1 }));
    grip.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + dx }));
    grip.dispatchEvent(new MouseEvent('pointerup', {}));
  };
  it("Shift or colResizeDefault 'shift' takes the width from the next column", () => {
    make({ defaultColDef: { resizable: true, width: 100 } });
    resize('a', 30, true);
    expect([grid.getColumn('a')!.actualWidth, grid.getColumn('b')!.actualWidth]).toEqual([130, 70]);
    grid.destroy();
    make({ colResizeDefault: 'shift', defaultColDef: { resizable: true, width: 100 } });
    resize('a', -20);
    expect([grid.getColumn('a')!.actualWidth, grid.getColumn('b')!.actualWidth]).toEqual([80, 120]);
  });
  it('suppressAutoSize: double-click on the edge does nothing', () => {
    make({ suppressAutoSize: true, defaultColDef: { resizable: true, width: 300 } });
    hdr('a').querySelector('.agr-resize-handle')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(grid.getColumn('a')!.actualWidth).toBe(300);
  });
  it('animateColumnResizing sets the animation class', () => {
    make({ animateColumnResizing: true });
    expect(host.querySelector('.agr-root')!.classList.contains('agr-animate-col-resize')).toBe(true);
  });
});

describe('pinning & header rows', () => {
  it('pinned columns wider than the viewport are un-pinned (processUnpinnedColumns can change it)', () => {
    make({ defaultColDef: { width: 300 } });
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    Object.defineProperty(vp, 'clientWidth', { value: 500, configurable: true });
    grid.setColumnsPinned(['a', 'b'], 'left');
    expect(grid.getColumn('a')!.pinned).toBeNull(); // 600 > 450: the first left column goes (AG Grid order)
    expect(grid.getColumn('b')!.pinned).toBe('left');
    grid.destroy();
    const proc = vi.fn(() => []);
    make({ defaultColDef: { width: 300 }, processUnpinnedColumns: proc });
    Object.defineProperty(host.querySelector<HTMLElement>('.agr-viewport')!, 'clientWidth', { value: 500, configurable: true });
    grid.setColumnsPinned(['a', 'b'], 'left');
    expect(proc).toHaveBeenCalledWith(expect.objectContaining({ viewportWidth: 500 }));
    expect(grid.getColumn('a')!.pinned).toBe('left');
  });
  it('hidden deep columns keep their header rows unless hidePaddedHeaderRows', () => {
    const defs = [{ field: 'a' as const }, { headerName: 'G', children: [{ headerName: 'H', children: [{ field: 'b' as const, hide: true }] }] }];
    make({ columnDefs: defs });
    expect(host.querySelectorAll('.agr-header-group-row').length).toBe(2);
    grid.destroy();
    make({ columnDefs: defs, hidePaddedHeaderRows: true });
    expect(host.querySelectorAll('.agr-header-group-row').length).toBe(0);
  });
});

describe('alignedGrids', () => {
  it('copies column changes and horizontal scroll', async () => {
    const other = document.createElement('div');
    document.body.append(other);
    const g2 = make({}, other);
    make({ alignedGrids: [g2] });
    grid.setColumnWidths([{ key: 'a', newWidth: 222 }]);
    grid.moveColumns(['c'], 0);
    grid.setColumnsVisible(['b'], false);
    await Promise.resolve();
    await Promise.resolve();
    expect(g2.getColumn('a')!.actualWidth).toBe(222);
    expect(ids(g2)).toEqual(['c', 'a']);
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    vp.scrollLeft = 40;
    vp.dispatchEvent(new Event('scroll'));
    expect(other.querySelector<HTMLElement>('.agr-viewport')!.scrollLeft).toBe(vp.scrollLeft);
    other.remove();
  });
});
