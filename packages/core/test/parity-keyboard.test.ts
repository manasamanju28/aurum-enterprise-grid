import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; a: string; b: string; c: string }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const rows = (): R[] => [{ id: '1', a: 'a1', b: 'b1', c: 'c1' }, { id: '2', a: 'a2', b: 'b2', c: 'c2' }];
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'a' }, { field: 'b' }, { field: 'c' }], rowData: rows(), getRowId: ({ data }) => data.id, ...extra }));
const vp = () => host.querySelector<HTMLElement>('.agr-viewport')!;
const key = (k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  vp().dispatchEvent(e);
  return e;
};
const at = () => grid.getFocusedCell();

describe('Tab navigation (AG Grid)', () => {
  it('Tab moves across the row then to the next row; leaves the grid at the end', () => {
    make();
    grid.setFocusedCell(0, 'b');
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'c' });
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: 1, colId: 'a' });
    grid.setFocusedCell(1, 'c');
    expect(key('Tab').defaultPrevented).toBe(false); // focus leaves the grid
  });

  it('Shift+Tab goes back, from the first cell into the header', () => {
    make();
    grid.setFocusedCell(0, 'a');
    key('Tab', { shiftKey: true });
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'c' });
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'a' });
  });

  it('suppressNavigable columns are skipped', () => {
    make({ columnDefs: [{ field: 'a' }, { field: 'b', suppressNavigable: true }, { field: 'c' }] });
    grid.setFocusedCell(0, 'a');
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'c' });
  });

  it('tabToNextCell: a position, true (stay), false (browser)', () => {
    const fn = vi.fn((p: { nextCellPosition: { rowIndex: number; column: { colId: string } } | null }) => (p.nextCellPosition ? { rowIndex: 1, column: p.nextCellPosition.column } : false));
    make({ tabToNextCell: fn as never });
    grid.setFocusedCell(0, 'a');
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: 1, colId: 'b' });
    expect(fn.mock.calls[0][0]).toMatchObject({ backwards: false, editing: false });
    grid.destroy();
    make({ tabToNextCell: () => true });
    grid.setFocusedCell(0, 'a');
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'a' });
    grid.destroy();
    make({ tabToNextCell: () => false });
    grid.setFocusedCell(0, 'a');
    expect(key('Tab').defaultPrevented).toBe(false);
  });

  it('api.tabToNextCell / tabToPreviousCell', () => {
    make();
    grid.setFocusedCell(0, 'a');
    expect(grid.tabToNextCell()).toBe(true);
    expect(at()).toMatchObject({ colId: 'b' });
    expect(grid.tabToPreviousCell()).toBe(true);
    expect(at()).toMatchObject({ colId: 'a' });
  });

  it('tabToNextCell while editing picks the next editor', () => {
    make({ defaultColDef: { editable: true }, tabToNextCell: (p) => ({ rowIndex: 1, column: p.previousCellPosition!.column }) });
    grid.startEditingCell({ rowIndex: 0, colKey: 'b' });
    host.querySelector<HTMLInputElement>('.agr-cell-editor')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(grid.getEditingCells()[0]).toMatchObject({ rowIndex: 1, colId: 'b' });
  });

  it('tabToNextHeader', () => {
    make({ tabToNextHeader: (p) => (p.nextHeaderPosition ? { headerRowIndex: 0, column: grid.getColumn('c')! } : true) });
    grid.setFocusedCell(-1, 'a');
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'c' });
  });

  it('tabToNextGridContainer: called between containers; true stays, a container name moves, undefined is the default', () => {
    const seen: unknown[] = [];
    let answer: unknown;
    make({ tabToNextGridContainer: (p) => (seen.push({ prev: p.previousContainer, next: p.nextContainer }), answer as never) });
    grid.setFocusedCell(1, 'c');
    answer = true;
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(at()).toMatchObject({ rowIndex: 1, colId: 'c' });
    expect(seen.at(-1)).toEqual({ prev: 'body', next: null });
    answer = 'header';
    key('Tab');
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'a' });
    answer = undefined;
    grid.setFocusedCell(-1, 'c');
    key('Tab'); // header → body: default target
    expect(seen.at(-1)).toEqual({ prev: 'header', next: 'body' });
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'a' });
    answer = false;
    grid.setFocusedCell(0, 'a');
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
  });
});

describe('arrow navigation callbacks', () => {
  it('navigateToNextCell: redirect, or null to stay', () => {
    make({ navigateToNextCell: (p) => (p.key === 'ArrowRight' ? null : p.nextCellPosition && { ...p.nextCellPosition, rowIndex: 1 }) });
    grid.setFocusedCell(0, 'a');
    key('ArrowRight');
    expect(at()).toMatchObject({ rowIndex: 0, colId: 'a' });
    key('ArrowDown');
    expect(at()).toMatchObject({ rowIndex: 1, colId: 'a' });
  });

  it('navigateToNextHeader', () => {
    make({ navigateToNextHeader: (p) => (p.key === 'ArrowRight' ? { headerRowIndex: p.headerRowCount - 1, column: grid.getColumn('c')! } : null) });
    grid.setFocusedCell(-1, 'a');
    key('ArrowRight');
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'c' });
    key('ArrowLeft');
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'c' });
  });
});

describe('focus options', () => {
  it('suppressCellFocus: body cells never focus', () => {
    make({ suppressCellFocus: true });
    grid.setFocusedCell(0, 'a');
    expect(at()).toBeNull();
    grid.setFocusedCell(-1, 'a');
    key('ArrowDown');
    expect(at()).toMatchObject({ rowIndex: -1 });
  });

  it('suppressHeaderFocus: ArrowUp stays in the body; Shift+Tab leaves', () => {
    make({ suppressHeaderFocus: true });
    grid.setFocusedCell(0, 'a');
    key('ArrowUp');
    expect(at()).toMatchObject({ rowIndex: 0 });
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(false);
    grid.setFocusedCell(-1, 'a');
    expect(at()).toMatchObject({ rowIndex: 0 });
  });

  it('setFocusedHeader focuses a header (and a floating filter)', () => {
    make({ columnDefs: [{ field: 'a', filter: 'text', floatingFilter: true }, { field: 'b' }] });
    grid.setFocusedHeader('a');
    expect(at()).toMatchObject({ rowIndex: -1, colId: 'a' });
    grid.setFocusedHeader('a', true);
    expect(document.activeElement?.closest('.agr-floating-row')).not.toBeNull();
  });

  it('tabIndex and focusGridInnerElement', () => {
    const inner = vi.fn(() => true);
    make({ tabIndex: 3, focusGridInnerElement: inner });
    expect(vp().getAttribute('tabindex')).toBe('3');
    vp().dispatchEvent(new FocusEvent('focus', { relatedTarget: null }));
    expect(inner).toHaveBeenCalledWith(expect.objectContaining({ backwards: false }));
    expect(at()).toBeNull(); // you handled it
  });

  it('focus comes back to the grid after a refresh (unless suppressFocusAfterRefresh)', () => {
    make({ columnDefs: [{ field: 'a', cellRenderer: () => { const b = document.createElement('button'); b.textContent = 'x'; return b; } }] });
    grid.setFocusedCell(0, 'a');
    host.querySelector<HTMLButtonElement>('.agr-cell button')!.focus();
    grid.redrawRows();
    expect(document.activeElement).toBe(vp());
    grid.destroy();
    make({ suppressFocusAfterRefresh: true, columnDefs: [{ field: 'a', cellRenderer: () => { const b = document.createElement('button'); b.textContent = 'x'; return b; } }] });
    grid.setFocusedCell(0, 'a');
    host.querySelector<HTMLButtonElement>('.agr-cell button')!.focus();
    grid.redrawRows();
    expect(document.activeElement).not.toBe(vp());
  });
});
