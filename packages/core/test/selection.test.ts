/** Row selection with checkboxes: ticks must survive ordinary clicks. */
import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface Row { id: string; desk: string; pnl: number }
const rows: Row[] = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, desk: ['FX', 'Rates'][i % 2], pnl: i * 10 }));
let grid: Grid<Row> | null = null;
let host: HTMLElement;

function make(extra: Partial<GridOptions<Row>> = {}, checkboxes = true) {
  host = document.createElement('div');
  host.style.height = '400px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: rows,
    getRowId: ({ data }) => data.id,
    rowSelection: 'multiple',
    columnDefs: [{ field: 'id', checkboxSelection: checkboxes }, { field: 'desk' }, { field: 'pnl' }],
    ...extra,
  });
  return grid;
}
const cell = (row: number, col: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-index="${row}"] .agr-cell[data-col-id="${col}"]`)!;
const box = (row: number) => host.querySelector<HTMLInputElement>(`.agr-row[data-row-index="${row}"] .agr-row-checkbox`)!;
const tick = (row: number, init: MouseEventInit = {}) => {
  // A click on a checkbox toggles it (browser activation behaviour), then the grid reads it.
  box(row).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
};
const click = (el: HTMLElement, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
const selected = () => grid!.getSelectedNodes().map((n) => n.id).sort();

afterEach(() => {
  grid?.destroy();
  grid = null;
  host?.remove();
});

describe('checkbox selection', () => {
  it('clicking a cell keeps the ticked rows (reported bug: ticks were cleared)', () => {
    make();
    tick(0); tick(2); tick(4);
    expect(selected()).toEqual(['r0', 'r2', 'r4']);
    click(cell(2, 'desk'));
    click(cell(7, 'pnl'));
    expect(selected()).toEqual(['r0', 'r2', 'r4']);
  });

  it('Shift+tick adds a range to the rows already ticked', () => {
    make();
    tick(0);
    tick(4);
    tick(7, { shiftKey: true });
    expect(selected()).toEqual(['r0', 'r4', 'r5', 'r6', 'r7']);
  });

  it('unticking removes only that row', () => {
    make();
    tick(1); tick(3); tick(1);
    expect(selected()).toEqual(['r3']);
  });

  it('enableClickSelection: true brings back click-to-select alongside checkboxes', () => {
    make({ enableClickSelection: true });
    tick(0); tick(2);
    click(cell(5, 'desk'));
    expect(selected()).toEqual(['r5']);
  });

  it('grids without checkboxes still select by clicking, as before', () => {
    make({}, false);
    click(cell(1, 'desk'));
    click(cell(3, 'desk'), { ctrlKey: true });
    expect(selected()).toEqual(['r1', 'r3']);
    click(cell(6, 'desk'));
    expect(selected()).toEqual(['r6']);
  });

  it('suppressRowClickSelection still wins', () => {
    make({ suppressRowClickSelection: true, enableClickSelection: true });
    click(cell(1, 'desk'));
    expect(selected()).toEqual([]);
  });
});

describe("autoSizeStrategy: 'fitGridWidth'", () => {
  const widths = () => grid!.getAllDisplayedColumns().map((c) => c.actualWidth);
  it('stretches columns to fill the grid, keeping their proportions and fixed columns', () => {
    host = document.createElement('div');
    document.body.append(host);
    const g = (grid = createGrid<Row>(host, {
      rowData: rows,
      autoSizeStrategy: { type: 'fitGridWidth' },
      columnDefs: [{ field: 'id', width: 100 }, { field: 'desk', width: 200 }, { field: 'pnl', width: 60, suppressSizeToFit: true }],
    }));
    (g as unknown as { viewportWidth: () => number }).viewportWidth = () => 962;
    g.setGridOption('columnDefs', g.getColumnDefs());
    const [a, b, c] = widths();
    expect(c).toBe(60);
    expect(a + b + c).toBeGreaterThanOrEqual(955);
    expect(Math.round(b / a)).toBe(2);
  });
  it('never squeezes below the minimum width; the grid scrolls instead', () => {
    host = document.createElement('div');
    document.body.append(host);
    const g = (grid = createGrid<Row>(host, { rowData: rows, autoSizeStrategy: { type: 'fitGridWidth', defaultMinWidth: 90 }, columnDefs: [{ field: 'id', width: 200 }, { field: 'desk', width: 200 }, { field: 'pnl', width: 200 }] }));
    (g as unknown as { viewportWidth: () => number }).viewportWidth = () => 150;
    g.setGridOption('columnDefs', g.getColumnDefs());
    expect(widths()).toEqual([90, 90, 90]);
  });
});
