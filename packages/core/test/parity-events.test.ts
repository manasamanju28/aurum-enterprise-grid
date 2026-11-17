import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  vi.useRealTimers();
});
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name', filter: true }, { field: 'qty', filter: 'agNumberColumnFilter' as never }],
    rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  }));

describe('AG Grid events', () => {
  it('column lifecycle, firstDataRendered, componentStateChanged, columnsReset', async () => {
    const seen: string[] = [];
    const on = (t: string) => () => seen.push(t);
    make({
      onNewColumnsLoaded: on('newColumnsLoaded'), onGridColumnsChanged: on('gridColumnsChanged'),
      onColumnEverythingChanged: on('columnEverythingChanged'), onFirstDataRendered: on('firstDataRendered'),
      onComponentStateChanged: on('componentStateChanged'), onColumnsReset: on('columnsReset'),
    });
    await Promise.resolve();
    expect(seen).toEqual(expect.arrayContaining(['newColumnsLoaded', 'gridColumnsChanged', 'columnEverythingChanged', 'firstDataRendered']));
    grid.setGridOption('rowHeight', 30);
    expect(seen).toContain('componentStateChanged');
    grid.resetColumnState();
    expect(seen).toContain('columnsReset');
  });

  it('menus, filter UI, header focus, async transactions, issues', () => {
    vi.useFakeTimers();
    const seen: string[] = [];
    make();
    for (const t of ['columnMenuVisibleChanged', 'filterOpened', 'filterUiChanged', 'filterModified', 'headerFocused', 'asyncTransactionsFlushed', 'issueRaised', 'pinnedRowsChanged', 'bodyScrollEnd'] as const) {
      grid.addEventListener(t, () => seen.push(t));
    }
    grid.showColumnMenu('name');
    grid.hidePopupMenu();
    grid.openFilterPopup('name');
    const input = document.querySelector<HTMLInputElement>('.agr-filter-popup input')!;
    input.value = 'x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    grid.setFocusedCell(-1, 'qty');
    grid.applyTransactionAsync({ add: [{ id: 'c', name: 'Cherry', qty: 3 }] });
    vi.advanceTimersByTime(100);
    grid.setColumnDefs([{ field: 'name', type: 'nope' }]);
    expect(seen).toEqual(expect.arrayContaining(['columnMenuVisibleChanged', 'filterOpened', 'filterUiChanged', 'filterModified', 'headerFocused', 'asyncTransactionsFlushed', 'issueRaised']));
    expect(seen.filter((s) => s === 'columnMenuVisibleChanged').length).toBe(2);
  });
});
