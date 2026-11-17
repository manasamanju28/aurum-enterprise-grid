import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, filterKindFor, inferDataType, resolveDataType, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number; ok: boolean; day: string; when: Date; at: string; big: bigint; obj: { code: string } }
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
const rows = (): R[] => [
  { id: '1', name: 'Apple', qty: 3, ok: true, day: '2025-02-03', when: new Date(2025, 1, 3), at: '2025-02-03T10:20:30', big: 5n, obj: { code: 'A' } },
  { id: '2', name: 'Pear', qty: 4, ok: false, day: '2025-03-04', when: new Date(2025, 2, 4), at: '2025-03-04T01:02:03', big: 6n, obj: { code: 'B' } },
];
const fields = ['name', 'qty', 'ok', 'day', 'when', 'at', 'big', 'obj'] as const;
const make = (extra: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: fields.map((f) => ({ field: f })), rowData: rows(), getRowId: ({ data }) => data.id, ...extra }));
const typeOf = (id: string) => grid.getColumn(id)!.dataType?.name ?? null;

describe('cell data types (AG Grid)', () => {
  it('infers the type of each column from the data', () => {
    make();
    expect(fields.map(typeOf)).toEqual(['text', 'number', 'boolean', 'dateString', 'date', 'dateTimeString', 'bigint', 'object']);
  });

  it('types set the filter, alignment and editor', () => {
    make();
    expect(filterKindFor(grid.getColumn('qty')!)).toBe('number');
    expect(grid.getColumn('qty')!.isNumeric).toBe(true);
    expect(filterKindFor(grid.getColumn('day')!)).toBe('date');
    expect(filterKindFor(grid.getColumn('ok')!)).toBe('boolean');
    grid.setGridOption('defaultColDef', { editable: true });
    grid.startEditingCell({ rowIndex: 0, colKey: 'day' });
    expect(host.querySelector<HTMLInputElement>('.agr-cell-editor')!.type).toBe('date');
  });

  it('date types format as ISO; dateString edits stay strings', () => {
    make({ defaultColDef: { editable: true } });
    const n = grid.getRowNode('1')!;
    expect(grid.getCellFormatted(n, 'when')).toBe('2025-02-03');
    expect(grid.getCellFormatted(n, 'at')).toBe('2025-02-03T10:20:30');
    grid.setCellValue(n, 'day', '2025-12-31');
    expect(n.data!.day).toBe('2025-12-31');
    expect(grid.setCellValue(n, 'day', 'not a date')).toBe(false);
    grid.setCellValue(n, 'ok', 'false');
    expect(n.data!.ok).toBe(false);
  });

  it('cellDataType false turns it off; an explicit type wins over inference', () => {
    make({ columnDefs: [{ field: 'qty', cellDataType: false }, { field: 'day', cellDataType: 'text' }] });
    expect(typeOf('qty')).toBeNull();
    expect(grid.getColumn('qty')!.isNumeric).toBe(false);
    expect(typeOf('day')).toBe('text');
    expect(filterKindFor(grid.getColumn('day')!)).toBe('text');
  });

  it('no inference with a valueGetter, and none until data arrives', () => {
    make({ rowData: [], columnDefs: [{ field: 'qty' }, { colId: 'v', valueGetter: (p) => p.data?.qty }] });
    expect(typeOf('qty')).toBeNull();
    grid.setGridOption('rowData', rows());
    expect(typeOf('qty')).toBe('number');
    expect(typeOf('v')).toBeNull();
  });

  it('dataTypeDefinitions: a custom type with matcher, formatter, parser and column types', () => {
    make({
      columnTypes: { pctCol: { headerClass: 'pct-head' } },
      dataTypeDefinitions: {
        percentage: {
          baseDataType: 'number', extendsDataType: 'number',
          valueFormatter: (p) => (p.value == null ? '' : `${Math.round(Number(p.value) * 100)}%`),
          valueParser: (p) => Number(String(p.newValue).replace('%', '')) / 100,
          dataTypeMatcher: (v) => typeof v === 'number' && v >= 0 && v <= 1,
          columnTypes: 'pctCol',
        },
      },
      rowData: [{ id: '1', rate: 0.25 }, { id: '2', rate: 0.5 }] as unknown as R[],
      columnDefs: [{ field: 'rate' as never, editable: true }],
    } as Partial<GridOptions<R>>);
    expect(typeOf('rate')).toBe('percentage');
    const n = grid.getRowNode('1')!;
    expect(grid.getCellFormatted(n, 'rate')).toBe('25%');
    grid.setCellValue(n, 'rate', '75%');
    expect((n.data as unknown as { rate: number }).rate).toBe(0.75);
    expect(grid.setCellValue(n, 'rate', '250%')).toBe(false); // the matcher refuses 2.5
    expect(grid.getColumn('rate')!.colDef.headerClass).toBe('pct-head');
    expect(grid.getColumn('rate')!.isNumeric).toBe(true);
  });

  it('overriding a pre-defined type; suppressDefaultProperties', () => {
    make({
      dataTypeDefinitions: { number: { baseDataType: 'number', valueFormatter: (p) => `#${p.value}` }, date: { baseDataType: 'date', suppressDefaultProperties: true } },
    });
    expect(grid.getCellFormatted(grid.getRowNode('1')!, 'qty')).toBe('#3');
    expect(filterKindFor(grid.getColumn('when')!)).toBe('text');
  });

  it('helpers: inferDataType and resolveDataType chains', () => {
    expect(inferDataType('2025-01-02', undefined)).toBe('dateString');
    expect(inferDataType(new Date(2025, 0, 2, 5, 0, 0), undefined)).toBe('dateTime');
    expect(inferDataType(Symbol('x') as unknown, undefined)).toBe('object');
    const r = resolveDataType('b', { a: { baseDataType: 'number', extendsDataType: 'number', columnTypes: ['x'] }, b: { baseDataType: 'number', extendsDataType: 'a', columnTypes: ['y'], appendColumnTypes: true } });
    expect(r).toMatchObject({ base: 'number', columnTypes: ['x', 'y'] });
    expect(resolveDataType('missing', {})).toBeNull();
  });

  it('boolean columns show a checkbox that edits the cell', () => {
    make({ columnDefs: [{ field: 'ok', editable: true }] });
    const box = host.querySelector<HTMLInputElement>('.agr-row[data-row-index="0"] .agr-cell-checkbox')!;
    expect(box.checked).toBe(true);
    expect(box.disabled).toBe(false);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(grid.getRowNode('1')!.data!.ok).toBe(false);
  });
});
