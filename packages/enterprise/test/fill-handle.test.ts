import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import { RangeSelectionModule, fillSeries } from '../src/index';

describe('fillSeries', () => {
  it('continues number series, repeats single values and text', () => {
    expect(fillSeries([1, 3], 3)).toEqual([5, 7, 9]);
    expect(fillSeries([0.1, 0.2], 2)).toEqual([0.3, 0.4]);
    expect(fillSeries([10, 8], 2)).toEqual([6, 4]);
    expect(fillSeries([7], 3)).toEqual([7, 7, 7]);
    expect(fillSeries(['a', 'b'], 3)).toEqual(['a', 'b', 'a']);
    expect(fillSeries([1, 3], 3, 'copy')).toEqual([1, 3, 1]);
  });
});

interface R { id: string; qty: number; name: string; locked: number }
let host: HTMLDivElement;
let grid: Grid<R>;
const rows = (): R[] => Array.from({ length: 8 }, (_, i) => ({ id: `r${i}`, qty: i === 0 ? 1 : i === 1 ? 2 : 0, name: i === 0 ? 'x' : '', locked: 0 }));
beforeEach(() => {
  ModuleRegistry.register(RangeSelectionModule);
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
  grid = createGrid<R>(host, {
    rowData: rows(), getRowId: ({ data }) => data.id, enableFillHandle: true, undoRedoCellEditing: true,
    columnDefs: [
      { field: 'qty', editable: true, validator: (v) => (typeof v === 'number' && v > 5 ? 'Max 5' : null) },
      { field: 'name', editable: true },
      { field: 'locked' },
    ],
  });
});
afterEach(() => {
  grid.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});
const cellEl = (r: number, c: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-index="${r}"] .agr-cell[data-col-id="${c}"]`)!;
const qty = (r: number) => grid.getRowNode(`r${r}`)!.data!.qty;

describe('fill handle', () => {
  it('shows a handle on the corner of the range and fills a series by dragging, as one undo step', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'qty', columnEnd: 'qty' });
    const corner = cellEl(1, 'qty');
    expect(corner.classList).toContain('agr-fill-corner');
    corner.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 0, clientY: 0 }));
    cellEl(5, 'qty').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(cellEl(4, 'qty').classList).toContain('agr-fill-preview');
    expect(cellEl(6, 'qty').classList).not.toContain('agr-fill-preview');
    document.dispatchEvent(new MouseEvent('pointerup'));
    // 1, 2 → 3, 4, 5, then 6 is rejected by the validator
    expect([2, 3, 4, 5].map(qty)).toEqual([3, 4, 5, 0]);
    expect(grid.getCellRanges()[0]).toMatchObject({ startRow: 0, endRow: 5 });
    grid.undoCellEditing();
    expect([2, 3, 4].map(qty)).toEqual([0, 0, 0]);
  });

  it('fills right and skips columns that are not editable', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 0, columnStart: 'qty', columnEnd: 'qty' });
    expect(grid.fillRange('right', 2, 'copy')).toBe(1); // name gets 1; locked is not editable
    expect(grid.getRowNode('r0')!.data!.name).toBe(1);
    expect(grid.getRowNode('r0')!.data!.locked).toBe(0);
  });

  it('Ctrl+D copies the top row of the range down', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 3, columnStart: 'qty', columnEnd: 'name' });
    grid.setFocusedCell(0, 'qty');
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
    expect([1, 2, 3].map(qty)).toEqual([1, 1, 1]);
    expect(grid.getRowNode('r3')!.data!.name).toBe('x');
  });

  it('does nothing without enableFillHandle', () => {
    grid.updateGridOptions({ enableFillHandle: false });
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'qty', columnEnd: 'qty' });
    expect(cellEl(1, 'qty').classList).not.toContain('agr-fill-corner');
  });
});

describe('paste into a cell range', () => {
  it('one copied value fills the whole range, as one undo step', () => {
    grid.addCellRange({ rowStartIndex: 2, rowEndIndex: 4, columnStart: 'qty', columnEnd: 'name' });
    expect(grid.pasteFromText('3')).toBe(6); // qty and name on 3 rows
    expect([qty(2), qty(3), qty(4)]).toEqual([3, 3, 3]);
    grid.undoCellEditing();
    expect([qty(2), qty(3), qty(4)]).toEqual([0, 0, 0]);
  });
  it('a block that fits the range a whole number of times is repeated', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 3, columnStart: 'qty', columnEnd: 'qty' });
    grid.pasteFromText('4\n5\n');
    expect([qty(0), qty(1), qty(2), qty(3)]).toEqual([4, 5, 4, 5]);
  });
  it('otherwise pastes at the top-left of the range; locked and invalid cells are skipped', () => {
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 2, columnStart: 'qty', columnEnd: 'locked' });
    const n = grid.pasteFromText('2\ta\t9\n9\tb\t9');
    expect(n).toBe(3); // qty 2, name a, name b; qty 9 rejected (max 5); locked not editable
    expect(qty(0)).toBe(2);
    expect(qty(1)).toBe(2);
    expect(grid.getRowNode('r1')!.data!.name).toBe('b');
    expect(grid.getRowNode('r0')!.data!.locked).toBe(0);
  });
  it('copies the range as TSV that keeps multi-line cells together', () => {
    grid.getRowNode('r0')!.setDataValue('name', 'two\nlines');
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'qty', columnEnd: 'name' });
    const hook = [...grid.hooks.copyText][0];
    expect(hook()).toBe('1\t"two\nlines"\n2\t');
  });
});
