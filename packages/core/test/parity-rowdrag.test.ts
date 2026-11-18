import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string }
let host: HTMLDivElement;
let grid: Grid<R>;
const H = 30;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const rows = (): R[] => ['a', 'b', 'c', 'd', 'e'].map((x) => ({ id: x, name: x.toUpperCase() }));
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name', rowDrag: true }],
    rowData: rows(),
    rowHeight: H,
    getRowId: ({ data }) => data.id,
    rowDragManaged: true,
    ...o,
  }));
const order = () => grid.getRowData().map((r) => r.id).join('');
const handleOf = (id: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-id="${id}"] .agr-row-drag-handle`)!;
const ev = (type: string, x: number, y: number) => new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
/** Press on el at row `fromRow`, move to y, optionally release. */
const drag = (el: HTMLElement, fromRow: number, toY: number, release = true, x = 5) => {
  el.dispatchEvent(ev('pointerdown', x, fromRow * H + 5));
  document.dispatchEvent(ev('pointermove', x, fromRow * H + 15));
  document.dispatchEvent(ev('pointermove', x, toY));
  if (release) document.dispatchEvent(ev('pointerup', x, toY));
};

describe('managed row dragging (AG Grid defaults)', () => {
  it('rows move while dragging; Escape puts them back', () => {
    make();
    drag(handleOf('a'), 0, 3 * H + 20, false);
    expect(order()).toBe('bcdae');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(order()).toBe('abcde');
  });
  it('rowDragEnd fires once on release after a live move', () => {
    const end = vi.fn();
    make({ onRowDragEnd: end });
    drag(handleOf('a'), 0, 2 * H + 20);
    expect(order()).toBe('bcade');
    expect(end).toHaveBeenCalledTimes(1);
  });
  it('suppressMoveWhenRowDragging moves only on release', () => {
    make({ suppressMoveWhenRowDragging: true });
    drag(handleOf('a'), 0, 3 * H + 20, false);
    expect(order()).toBe('abcde');
    document.dispatchEvent(ev('pointerup', 5, 3 * H + 20));
    expect(order()).toBe('bcdae');
  });
  it('rowDragMultiRow: only then do the selected rows move together', () => {
    make({ rowSelection: { mode: 'multiRow' }, suppressMoveWhenRowDragging: true });
    grid.getRowNode('a')!.setSelected(true);
    grid.getRowNode('b')!.setSelected(true);
    drag(handleOf('a'), 0, 4 * H + 20);
    expect(order()).toBe('bcdea');
    grid.destroy();
    make({ rowSelection: { mode: 'multiRow' }, suppressMoveWhenRowDragging: true, rowDragMultiRow: true });
    grid.getRowNode('a')!.setSelected(true);
    grid.getRowNode('b')!.setSelected(true);
    drag(handleOf('a'), 0, 4 * H + 20);
    expect(order()).toBe('cdeab');
  });
  it('suppressRowDrag hides the handles', () => {
    make({ suppressRowDrag: true });
    expect(host.querySelector('.agr-row-drag-handle')).toBeNull();
    grid.setGridOption('suppressRowDrag', false);
    grid.refreshCells({ force: true });
    expect(host.querySelector('.agr-row-drag-handle')).toBeTruthy();
  });
  it('rowDragEntireRow drags from any cell', () => {
    make({ rowDragEntireRow: true, suppressMoveWhenRowDragging: true, columnDefs: [{ field: 'name' }, { field: 'id' }] });
    const cell = host.querySelector<HTMLElement>('.agr-row[data-row-id="a"] .agr-cell[data-col-id="id"]')!;
    drag(cell, 0, 2 * H + 20);
    expect(order()).toBe('bcade');
  });
});

describe('isRowValidDropPosition', () => {
  it('false refuses the drop', () => {
    make({ suppressMoveWhenRowDragging: true, isRowValidDropPosition: (p) => p.target?.id !== 'd' });
    drag(handleOf('a'), 0, 3 * H + 5);
    expect(order()).toBe('abcde');
    drag(handleOf('a'), 0, 2 * H + 5);
    expect(order()).toBe('bacde');
  });
  it('a result can choose the position', () => {
    const seen: string[] = [];
    make({
      suppressMoveWhenRowDragging: true,
      isRowValidDropPosition: (p) => {
        seen.push(`${p.pointerPos}:${p.overNode?.id}`);
        return { position: 'below', target: grid.getRowNode('e') };
      },
    });
    drag(handleOf('a'), 0, 1 * H + 5);
    expect(order()).toBe('bcdea');
    expect(seen.some((x) => x === 'above:b')).toBe(true);
  });
});

describe('drag image component', () => {
  it('is used instead of the built-in ghost, with setLabel / setIcon', () => {
    const setLabel = vi.fn();
    const setIcon = vi.fn();
    class Img {
      el = document.createElement('div');
      init(p: { dragSource: { dragItemName: string }; mine: number }) {
        this.el.className = 'my-image';
        this.el.textContent = `${p.dragSource.dragItemName}/${p.mine}`;
      }
      getGui() { return this.el; }
      setLabel = setLabel;
      setIcon = setIcon;
    }
    make({ suppressMoveWhenRowDragging: true, dragAndDropImageComponent: Img as never, dragAndDropImageComponentParams: { mine: 7 } });
    drag(handleOf('a'), 0, 3 * H + 20, false);
    expect(host.querySelector('.my-image')!.textContent).toBe('A/7');
    expect(setLabel).toHaveBeenCalledWith('A');
    expect(setIcon).toHaveBeenCalledWith('move', false);
    document.dispatchEvent(ev('pointerup', 5, 3 * H + 20));
    expect(host.querySelector('.my-image')).toBeNull();
  });
});

describe('row drop zones', () => {
  const zoneEl = () => {
    const el = document.createElement('div');
    document.body.append(el);
    el.getBoundingClientRect = () => ({ left: 1000, right: 1100, top: 0, bottom: 500, width: 100, height: 500, x: 1000, y: 0, toJSON() {} });
    return el;
  };
  it('addRowDropZone: enter, dragging, drop; the grid does not move the row', () => {
    make({ suppressMoveWhenRowDragging: true });
    const el = zoneEl();
    const calls: string[] = [];
    const params = {
      getContainer: () => el,
      onDragEnter: () => calls.push('enter'),
      onDragLeave: () => calls.push('leave'),
      onDragging: () => calls.push('drag'),
      onDragStop: (e: { node: { id: string } }) => calls.push(`stop:${e.node.id}`),
    };
    grid.addRowDropZone(params);
    drag(handleOf('b'), 1, 100, false, 1050);
    document.dispatchEvent(ev('pointerup', 1050, 100));
    expect(calls).toEqual(['enter', 'drag', 'drag', 'stop:b']);
    expect(order()).toBe('abcde');
    calls.length = 0;
    grid.removeRowDropZone(params);
    drag(handleOf('b'), 1, 100, true, 1050);
    expect(calls).toEqual([]);
    el.remove();
  });
  it('getRowDropZoneParams makes another grid the drop zone, with its own events', () => {
    make({ suppressMoveWhenRowDragging: true });
    const otherHost = document.createElement('div');
    document.body.append(otherHost);
    const other = createGrid<R>(otherHost, { columnDefs: [{ field: 'name' }], rowData: [], rowHeight: H });
    other.eRoot.getBoundingClientRect = () => ({ left: 1000, right: 1400, top: 0, bottom: 500, width: 400, height: 500, x: 1000, y: 0, toJSON() {} });
    const otherEnd = vi.fn();
    other.addEventListener('rowDragEnd', otherEnd);
    const dropped: string[] = [];
    grid.addRowDropZone(other.getRowDropZoneParams({ onDragStop: (e) => dropped.push(e.node.id) }));
    drag(handleOf('c'), 2, 50, true, 1200);
    expect(dropped).toEqual(['c']);
    expect(otherEnd).toHaveBeenCalledTimes(1);
    other.destroy();
    otherHost.remove();
  });
});

describe('row drop position indicator', () => {
  it('set / get, shown as a row class', () => {
    make();
    const b = grid.getRowNode('b')!;
    grid.setRowDropPositionIndicator({ row: b, dropIndicatorPosition: 'inside' });
    expect(grid.getRowDropPositionIndicator()).toEqual({ row: b, dropIndicatorPosition: 'inside' });
    expect(host.querySelector('.agr-row[data-row-id="b"]')!.classList.contains('agr-row-drop-inside')).toBe(true);
    grid.setRowDropPositionIndicator({ row: b, dropIndicatorPosition: false });
    expect(grid.getRowDropPositionIndicator()).toEqual({ row: null, dropIndicatorPosition: 'none' });
    expect(host.querySelector('.agr-row[data-row-id="b"]')!.classList.contains('agr-row-drop-inside')).toBe(false);
  });
});
