import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createGrid, evaluateColumnFilter, isFilterModelActive, describeFilter, NAMED_DATE_RANGES, aggregate, defaultCompare, formatDefault,
  type Grid, type GridOptions,
} from '../src/index';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
};

describe('named date ranges', () => {
  it('evaluate against today, every time the filter runs', () => {
    const m = { filterType: 'date' as const, type: 'inRange' as const, namedRange: 'last7Days' };
    expect(isFilterModelActive(m)).toBe(true);
    expect(evaluateColumnFilter(m, daysAgo(0))).toBe(true);
    expect(evaluateColumnFilter(m, daysAgo(6))).toBe(true);
    expect(evaluateColumnFilter(m, daysAgo(7))).toBe(false);
    expect(evaluateColumnFilter(m, null)).toBe(false);
    expect(evaluateColumnFilter({ ...m, namedRange: 'today' }, new Date())).toBe(true);
    expect(evaluateColumnFilter({ ...m, namedRange: 'yesterday' }, daysAgo(1))).toBe(true);
    expect(evaluateColumnFilter({ ...m, namedRange: 'thisYear' }, `${new Date().getFullYear()}-01-01`)).toBe(true);
    expect(evaluateColumnFilter({ ...m, namedRange: 'lastYear' }, `${new Date().getFullYear()}-01-01`)).toBe(false);
    expect(describeFilter('Date', m)).toBe('Date is Last 7 days');
  });
  it('every built-in range has from <= to and the expected lengths', () => {
    for (const r of NAMED_DATE_RANGES) {
      const { from, to } = r.range();
      expect(from.getTime(), r.key).toBeLessThanOrEqual(to.getTime());
    }
    const wk = NAMED_DATE_RANGES.find((r) => r.key === 'thisWeek')!.range();
    expect(wk.from.getDay()).toBe(1); // Monday
    expect(Math.round((wk.to.getTime() - wk.from.getTime()) / 864e5)).toBe(6);
  });
  it('a custom range from filterParams works in the grid', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const grid = createGrid(host, {
      columnDefs: [{ field: 'd', filter: 'date', filterParams: { dateRanges: ['today', { key: 'fy', label: 'Fiscal year', range: () => ({ from: new Date(2020, 3, 1), to: new Date(2021, 2, 31) }) }] } }],
      rowData: [{ d: '2020-05-01' }, { d: '2021-05-01' }, { d: daysAgo(0) }],
    });
    grid.setColumnFilterModel('d', { filterType: 'date', type: 'inRange', namedRange: 'fy' });
    expect(grid.getDisplayedRowCount()).toBe(1);
    grid.setColumnFilterModel('d', { filterType: 'date', type: 'inRange', namedRange: 'today' });
    expect(grid.getDisplayedRowAtIndex(0)!.data.d).toBe(daysAgo(0));
    // the popup offers exactly the configured ranges
    grid.openFilterPopup('d');
    const opts = [...document.querySelectorAll<HTMLOptionElement>('.agr-filter-named-range option')].map((o) => o.value);
    expect(opts).toEqual(['', 'today', 'fy']);
    const sel = document.querySelector<HTMLSelectElement>('.agr-filter-named-range')!;
    expect(sel.value).toBe('today');
    sel.value = 'fy';
    sel.dispatchEvent(new Event('change'));
    expect(grid.getColumnFilterModel('d')).toEqual({ filterType: 'date', type: 'inRange', namedRange: 'fy' });
    grid.destroy();
    host.remove();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
});

describe('multi filter', () => {
  let host: HTMLDivElement;
  let grid: Grid<{ name: string; qty: number }>;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
  });
  afterEach(() => {
    grid?.destroy();
    host.remove();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
  const make = (extra: Partial<GridOptions<{ name: string; qty: number }>> = {}) => {
    grid = createGrid(host, {
      columnDefs: [{ field: 'name', filter: 'multi' }, { field: 'qty', type: 'numericColumn', filter: 'multi' }],
      rowData: [{ name: 'Apple', qty: 1 }, { name: 'Apricot', qty: 2 }, { name: 'Banana', qty: 3 }, { name: 'Cherry', qty: 4 }],
      ...extra,
    });
    return grid;
  };
  it('a row must pass every part that is set', () => {
    make();
    grid.setColumnFilterModel('name', { filterType: 'multi', filterModels: [{ filterType: 'text', type: 'startsWith', filter: 'a' }, { filterType: 'set', values: ['Apricot', 'Banana'] }] });
    expect(grid.getDisplayedRowCount()).toBe(1);
    expect(grid.getDisplayedRowAtIndex(0)!.data!.name).toBe('Apricot');
    expect(describeFilter('Name', grid.getColumnFilterModel('name')!)).toBe('Name starts with "a" AND Name in (Apricot, Banana)');
    grid.setColumnFilterModel('name', { filterType: 'multi', filterModels: [null, null] });
    expect(grid.getColumnFilterModel('name')).toBeUndefined();
    expect(grid.getDisplayedRowCount()).toBe(4);
  });
  it('the popup shows a rules part and a value list, and builds the multi model', async () => {
    make();
    grid.openFilterPopup('qty');
    const panel = document.querySelector<HTMLElement>('.agr-multi-filter')!;
    expect(panel.querySelectorAll('.agr-multi-part').length).toBe(2);
    // value list part
    const boxes = [...panel.querySelectorAll<HTMLInputElement>('.agr-multi-part:nth-of-type(3) .agr-set-list input, .agr-set-list input')];
    const four = boxes.find((b) => b.parentElement!.textContent === '4')!;
    four.checked = false;
    four.dispatchEvent(new Event('change'));
    const m = grid.getColumnFilterModel('qty');
    expect(m?.filterType).toBe('multi');
    expect(grid.getDisplayedRowCount()).toBe(3);
    // rules part: qty > 1
    const op = panel.querySelector<HTMLSelectElement>('.agr-filter-cond select')!;
    op.value = 'greaterThan';
    op.dispatchEvent(new Event('change'));
    const val = panel.querySelector<HTMLInputElement>('.agr-filter-cond input')!;
    val.value = '1';
    val.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 250));
    expect(grid.getDisplayedRowCount()).toBe(2); // 2 and 3
    const model = grid.getColumnFilterModel('qty') as { filterModels: unknown[] };
    expect(model.filterModels[0]).toEqual({ filterType: 'number', type: 'greaterThan', filter: 1, filterTo: undefined });
  });
});

describe('absolute sort and BigInt', () => {
  it('sortAbsolute orders by magnitude', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const grid = createGrid(host, { columnDefs: [{ field: 'v', sortAbsolute: true, type: 'numericColumn' }], rowData: [{ v: -50 }, { v: 10 }, { v: 40 }, { v: -5 }] });
    grid.setSortModel([{ colId: 'v', sort: 'asc' }]);
    const out: number[] = [];
    grid.forEachNodeAfterFilterAndSort((n) => out.push(n.data.v));
    expect(out).toEqual([-5, 10, 40, -50]);
    grid.destroy();
    host.remove();
  });
  it('BigInt values compare, aggregate, format and export exactly', () => {
    const big = 9007199254740993n; // 2^53 + 1: not representable as a Number
    expect(defaultCompare(big, 9007199254740992n)).toBe(1);
    expect(defaultCompare(1n, 2)).toBe(-1);
    expect(defaultCompare(3, 2n)).toBe(1);
    expect(aggregate('sum', [big, 1n, null])).toBe(9007199254740994n);
    expect(aggregate('max', [1n, big])).toBe(big);
    expect(aggregate('avg', [2n, 4n])).toBe(3n);
    expect(formatDefault(12345678901234567890n)).toBe((12345678901234567890n).toLocaleString());
    const host = document.createElement('div');
    document.body.append(host);
    const grid = createGrid(host, { columnDefs: [{ field: 'v', type: 'numericColumn', editable: true }], rowData: [{ v: big }, { v: 1n }] });
    grid.setSortModel([{ colId: 'v', sort: 'asc' }]);
    expect(grid.getDisplayedRowAtIndex(0)!.data.v).toBe(1n);
    expect(JSON.parse(grid.getDataAsJson())).toEqual([{ v: '1' }, { v: '9007199254740993' }]);
    // editing keeps BigInt
    grid.setCellValue(grid.getDisplayedRowAtIndex(0)!, 'v', '18014398509481985');
    expect(grid.getDisplayedRowAtIndex(0)!.data.v).toBe(18014398509481985n);
    const err = vi.fn();
    grid.addEventListener('cellEditRejected', err);
    grid.setCellValue(grid.getDisplayedRowAtIndex(0)!, 'v', '1.5');
    expect(err).toHaveBeenCalled();
    grid.destroy();
    host.remove();
  });
});

describe('column selection', () => {
  it('selects columns, copies them, and clears with Escape', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const grid = createGrid(host, {
      columnSelection: true,
      columnDefs: [{ field: 'a' }, { field: 'b' }, { field: 'c' }],
      rowData: [{ a: 1, b: 2, c: 3 }, { a: 4, b: 5, c: 6 }],
    });
    const changed = vi.fn();
    grid.addEventListener('columnSelectionChanged', changed);
    grid.setFocusedCell(0, 'b');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true }));
    expect(grid.getSelectedColumns().map((c) => c.colId)).toEqual(['b']);
    expect(host.querySelector('.agr-header-cell[data-col-id="b"]')!.classList.contains('agr-header-col-selected')).toBe(true);
    expect(host.querySelector('.agr-body [data-col-id="b"]')!.classList.contains('agr-cell-col-selected')).toBe(true);
    // Alt+Shift+click adds another column
    host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="c"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true, altKey: true, shiftKey: true }));
    expect(grid.getSelectedColumns().map((c) => c.colId)).toEqual(['b', 'c']);
    expect(grid.getSortModel()).toEqual([]); // Alt+click selects instead of sorting
    const dt = { data: '', setData(_t: string, v: string) { this.data = v; }, getData: () => '' };
    const ev = new Event('copy', { bubbles: true }) as ClipboardEvent;
    Object.defineProperty(ev, 'clipboardData', { value: dt });
    grid.eViewport.dispatchEvent(ev);
    expect(dt.data).toBe('2\t3\n5\t6');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(grid.getSelectedColumns()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(3);
    grid.destroy();
    host.remove();
  });
  it('does nothing without columnSelection', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const grid = createGrid(host, { columnDefs: [{ field: 'a' }], rowData: [{ a: 1 }] });
    grid.setFocusedCell(0, 'a');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true }));
    expect(grid.getSelectedColumns()).toEqual([]);
    grid.destroy();
    host.remove();
  });
});
