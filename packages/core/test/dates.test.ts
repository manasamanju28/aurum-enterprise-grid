import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, dayKey, evaluateSimpleFilter, formatDefault, localIsoDate, type Grid } from '../src/index';

// These run in whatever time zone the machine uses; the CI matrix also runs them with TZ=Asia/Kolkata
// and TZ=America/Los_Angeles (see package.json "test:tz").
describe('calendar dates never shift by a day', () => {
  it('a local-midnight Date is shown as its own day', () => {
    const d = new Date(2024, 2, 5); // 5 March 2024, local midnight
    expect(localIsoDate(d)).toBe('2024-03-05');
    expect(formatDefault(d)).toBe('2024-03-05');
  });
  it('the date filter compares calendar days in local time', () => {
    const d = new Date(2024, 2, 5, 0, 30);
    expect(evaluateSimpleFilter({ filterType: 'date', type: 'equals', dateFrom: '2024-03-05' }, d)).toBe(true);
    expect(evaluateSimpleFilter({ filterType: 'date', type: 'equals', dateFrom: '2024-03-05' }, '2024-03-05')).toBe(true);
    expect(evaluateSimpleFilter({ filterType: 'date', type: 'lessThan', dateFrom: '2024-03-06' }, new Date(2024, 2, 5, 23, 59))).toBe(true);
    expect(evaluateSimpleFilter({ filterType: 'date', type: 'inRange', dateFrom: '2024-03-01', dateTo: '2024-03-31' }, '2024-03-31')).toBe(true);
    expect(evaluateSimpleFilter({ filterType: 'date', type: 'blank' }, null)).toBe(true);
    expect(Number.isNaN(dayKey('not a date'))).toBe(true);
  });
});

describe('editing a Date column', () => {
  let grid: Grid<{ id: string; due: Date | null }>;
  afterEach(() => grid.destroy());
  it('keeps Date values as Dates and rejects invalid text', () => {
    const el = document.createElement('div');
    document.body.append(el);
    grid = createGrid(el, { rowData: [{ id: '1', due: new Date(2024, 0, 1) }], getRowId: ({ data }) => data.id, columnDefs: [{ field: 'due', editable: true, type: 'dateColumn' }] });
    const node = grid.getRowNode('1')!;
    expect(grid.setCellValue(node, 'due', '2024-02-29')).toBe(true);
    expect(node.data!.due).toBeInstanceOf(Date);
    expect(localIsoDate(node.data!.due!)).toBe('2024-02-29');
    expect(grid.setCellValue(node, 'due', 'soon')).toBe(false);
    expect(grid.setCellValue(node, 'due', '2024-02-29')).toBe(false); // same day: no change
  });
});
