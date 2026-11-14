import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, type Grid } from '../src/index';

interface R { id: string; country: string; city: string; n: number }
const data: R[] = [
  { id: '1', country: 'UK', city: 'London', n: 1 },
  { id: '2', country: 'UK', city: 'Leeds', n: 2 },
  { id: '3', country: 'UK', city: 'York', n: 3 },
  { id: '4', country: 'FR', city: 'Paris', n: 4 },
  { id: '5', country: 'DE', city: 'Berlin', n: 5 },
  { id: '6', country: 'DE', city: 'Bonn', n: 6 },
];
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  host.style.height = '400px';
  host.style.width = '600px';
  document.body.append(host);
});
afterEach(() => {
  grid.destroy();
  host.remove();
});
const cell = (r: number, c: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-index="${r}"] .agr-cell[data-col-id="${c}"]`)!;

describe('row spanning', () => {
  it('merges consecutive equal values into one tall cell', () => {
    grid = createGrid<R>(host, { rowData: data, enableCellSpan: true, columnDefs: [{ field: 'country', spanRows: true }, { field: 'city' }] });
    const uk = cell(0, 'country');
    expect(uk.classList).toContain('agr-cell-span');
    expect(uk.getAttribute('aria-rowspan')).toBe('3');
    const rowH = parseFloat(host.querySelector<HTMLElement>('.agr-row[data-row-index="0"]')!.style.height);
    expect(parseFloat(uk.style.height)).toBeCloseTo(rowH * 3, 0);
    expect(cell(1, 'country').classList).toContain('agr-cell-span-covered');
    expect(cell(2, 'country').getAttribute('aria-hidden')).toBe('true');
    expect(cell(3, 'country').classList).not.toContain('agr-cell-span'); // FR is alone
    expect(cell(4, 'country').getAttribute('aria-rowspan')).toBe('2');
    expect(cell(0, 'city').classList).not.toContain('agr-cell-span'); // no spanRows on city
  });

  it('follows sorting and a custom rule, and is off without enableCellSpan', () => {
    grid = createGrid<R>(host, {
      rowData: data, enableCellSpan: true,
      columnDefs: [{ field: 'country' }, { field: 'n', spanRows: ({ valueA, valueB }) => Math.ceil((valueA as number) / 3) === Math.ceil((valueB as number) / 3) }],
    });
    expect(cell(0, 'n').getAttribute('aria-rowspan')).toBe('3');
    expect(cell(3, 'n').getAttribute('aria-rowspan')).toBe('3');
    grid.setSortModel([{ colId: 'n', sort: 'desc' }]);
    expect(cell(0, 'n').getAttribute('aria-rowspan')).toBe('3'); // 6, 5, 4
    grid.updateGridOptions({ enableCellSpan: false });
    grid.refreshCells({ force: true });
    expect(cell(0, 'n').hasAttribute('aria-rowspan')).toBe(false);
  });
});

describe('right-to-left', () => {
  it('mirrors the layout and swaps the arrow keys', () => {
    grid = createGrid<R>(host, { rowData: data, enableRtl: true, columnDefs: [{ field: 'country', pinned: 'left' }, { field: 'city' }, { field: 'n' }] });
    const root = host.querySelector<HTMLElement>('.agr-root')!;
    expect(root.getAttribute('dir')).toBe('rtl');
    expect(root.classList).toContain('agr-rtl');
    expect(grid.isRtl()).toBe(true);
    const c0 = cell(0, 'country');
    expect(c0.style.right).toBe('0px');
    expect(c0.style.left).toBe('');
    expect(cell(0, 'city').style.right).toBe(`${c0.offsetWidth || parseFloat(c0.style.width)}px`);
    grid.setFocusedCell(0, 'country');
    const vp = host.querySelector<HTMLElement>('.agr-viewport')!;
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    expect(grid.getFocusedCell()!.colId).toBe('city'); // left is "next" in RTL
    vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(grid.getFocusedCell()!.colId).toBe('country');
  });

  it('can be switched at runtime', () => {
    grid = createGrid<R>(host, { rowData: data, columnDefs: [{ field: 'country' }, { field: 'city' }] });
    expect(cell(0, 'city').style.left).not.toBe('');
    grid.updateGridOptions({ enableRtl: true });
    expect(cell(0, 'city').style.right).not.toBe('');
    expect(cell(0, 'city').style.left).toBe('');
  });
});
