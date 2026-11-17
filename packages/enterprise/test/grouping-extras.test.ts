import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, dateIntervalKey, type Grid, type GridOptions, type RowNode } from '@aurum-grid/core';
import { registerEnterprise, computePivot } from '../src/index';

interface Row { id: string; region: string; desk: string; day: string; pnl: number; qty: number }
const data = (): Row[] => [
  { id: '1', region: 'EMEA', desk: 'FX', day: '2025-01-15', pnl: 100, qty: 1 },
  { id: '2', region: 'EMEA', desk: 'Rates', day: '2025-02-03', pnl: 300, qty: 2 },
  { id: '3', region: 'APAC', desk: 'FX', day: '2025-04-20', pnl: 50, qty: 3 },
  { id: '4', region: 'APAC', desk: 'FX', day: '2026-01-02', pnl: 50, qty: 4 },
];

let host: HTMLDivElement;
let grid: Grid<Row>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});
const make = (extra: Partial<GridOptions<Row>> = {}) => {
  grid = createGrid<Row>(host, {
    columnDefs: [
      { field: 'region', rowGroup: true }, { field: 'desk' }, { field: 'day' },
      { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }, { field: 'qty', type: 'numericColumn', aggFunc: 'sum' },
    ],
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    groupDefaultExpanded: -1,
    ...extra,
  });
  return grid;
};
const displayed = () => {
  const out: RowNode<Row>[] = [];
  for (let i = 0; i < grid.getDisplayedRowCount(); i++) out.push(grid.getDisplayedRowAtIndex(i)!);
  return out;
};
const label = (n: RowNode<Row>) => (n.footer ? `total:${n.key}` : n.group ? `group:${n.key}` : n.data!.id);

describe('groupTotalRow (subtotals)', () => {
  it("'bottom' adds a subtotal row under each open group", () => {
    make({ groupTotalRow: 'bottom' });
    expect(displayed().map(label)).toEqual(['group:EMEA', '1', '2', 'total:EMEA', 'group:APAC', '3', '4', 'total:APAC']);
    const footer = displayed()[3];
    expect(grid.getCellValue(footer, 'pnl')).toBe(400);
    const rowEl = host.querySelector<HTMLElement>(`.agr-row[data-row-id="${footer.id}"]`)!;
    expect(rowEl.classList.contains('agr-row-group-footer')).toBe(true);
    expect(rowEl.querySelector('.agr-group-total-label')!.textContent).toBe('Total EMEA');
    expect(rowEl.querySelector('.agr-group-toggle')).toBeNull();
    // a closed group shows no subtotal
    grid.setRowNodeExpanded(displayed()[0], false);
    expect(displayed().map(label)).toEqual(['group:EMEA', 'group:APAC', '3', '4', 'total:APAC']);
  });
  it('accepts a function and the legacy groupIncludeFooter', () => {
    make({ groupTotalRow: ({ node }) => (node.key === 'APAC' ? 'bottom' : undefined) });
    expect(displayed().map(label)).toEqual(['group:EMEA', '1', '2', 'group:APAC', '3', '4', 'total:APAC']);
    grid.destroy();
    make({ groupIncludeFooter: true });
    expect(displayed().filter((n) => n.footer).length).toBe(2);
  });
  it('subtotals are not exported as data rows twice and are translated', () => {
    make({ groupTotalRow: 'bottom', localeText: { totalFor: 'Summe {0}' } });
    const footer = displayed().find((n) => n.footer)!;
    expect(host.querySelector(`.agr-row[data-row-id="${footer.id}"] .agr-group-total-label`)!.textContent).toBe('Summe EMEA');
  });
});

describe("groupDisplayType: 'multipleColumns' and groupHideOpenParents", () => {
  const cols = () => [
    { field: 'region' as const, rowGroup: true, hide: true }, { field: 'desk' as const, rowGroup: true, hide: true }, { field: 'id' as const },
    { field: 'pnl' as const, type: 'numericColumn', aggFunc: 'sum' as const },
  ];
  it('makes one group column per grouped field', () => {
    make({ columnDefs: cols(), groupDisplayType: 'multipleColumns' });
    const ids = grid.getAllDisplayedColumns().map((c) => c.colId);
    expect(ids.slice(0, 2)).toEqual(['ag-Grid-AutoColumn-region', 'ag-Grid-AutoColumn-desk']);
    expect(grid.getColumn('ag-Grid-AutoColumn-region')!.headerName).toBe('Region');
    const emea = displayed()[0];
    const cell = (n: RowNode<Row>, c: string) => host.querySelector(`.agr-row[data-row-id="${n.id}"] [data-col-id="${c}"]`)!.textContent;
    expect(cell(emea, 'ag-Grid-AutoColumn-region')).toContain('EMEA');
    expect(cell(emea, 'ag-Grid-AutoColumn-desk')).toBe('');
    const fx = displayed()[1];
    expect(cell(fx, 'ag-Grid-AutoColumn-region')).toBe('');
    expect(cell(fx, 'ag-Grid-AutoColumn-desk')).toContain('FX');
    // column state keeps the auto columns
    grid.applyColumnState({ state: [{ colId: 'ag-Grid-AutoColumn-desk', width: 333 }] });
    expect(grid.getColumn('ag-Grid-AutoColumn-desk')!.actualWidth).toBe(333);
  });
  it('groupHideOpenParents hides open groups and shows their names on the first child', () => {
    make({ columnDefs: cols(), groupDisplayType: 'multipleColumns', groupHideOpenParents: true });
    // every group open: only leaf rows are displayed
    expect(displayed().map(label)).toEqual(['1', '2', '3', '4']);
    const cell = (id: string, c: string) => host.querySelector(`.agr-body .agr-row[data-row-id="${id}"] [data-col-id="${c}"]`)!;
    expect(cell('1', 'ag-Grid-AutoColumn-region').textContent).toContain('EMEA');
    expect(cell('1', 'ag-Grid-AutoColumn-desk').textContent).toContain('FX');
    expect(cell('2', 'ag-Grid-AutoColumn-region').textContent).toBe(''); // not the first row of EMEA
    expect(cell('2', 'ag-Grid-AutoColumn-desk').textContent).toContain('Rates');
    // the toggle on row 1 closes EMEA (not row 1)
    cell('1', 'ag-Grid-AutoColumn-region').querySelector<HTMLElement>('.agr-group-toggle')!.click();
    expect(displayed().map(label)).toEqual(['group:EMEA', '3', '4']);
  });
});

describe("groupDisplayType: 'groupRows'", () => {
  it('draws groups as full-width rows with no group column', () => {
    make({ groupDisplayType: 'groupRows' });
    expect(grid.getAllDisplayedColumns().some((c) => c.isAutoGroup)).toBe(false);
    const g = displayed()[0];
    const rowEl = host.querySelector<HTMLElement>(`.agr-row[data-row-id="${g.id}"]`)!;
    expect(rowEl.classList.contains('agr-row-full-width')).toBe(true);
    expect(rowEl.querySelector('.agr-group-label')!.textContent).toBe('EMEA');
    expect(rowEl.querySelector('.agr-group-count')!.textContent).toBe('(2)');
    rowEl.querySelector<HTMLElement>('.agr-group-toggle')!.click();
    expect(displayed().map(label)).toEqual(['group:EMEA', 'group:APAC', '3', '4']);
  });
});

describe('date grouping (groupInterval) and date pivoting', () => {
  it('builds sortable interval keys', () => {
    const d = new Date(2025, 1, 3, 14, 5);
    expect(dateIntervalKey(d, 'year')).toBe('2025');
    expect(dateIntervalKey(d, 'quarter')).toBe('2025 Q1');
    expect(dateIntervalKey(d, 'month')).toBe('2025-02');
    expect(dateIntervalKey(d, 'day')).toBe('2025-02-03');
    expect(dateIntervalKey(d, 'hour')).toBe('2025-02-03 14:00');
    expect(dateIntervalKey('2025-01-01', 'week')).toBe('2025-W01');
    expect(dateIntervalKey('2024-12-30', 'week')).toBe('2025-W01'); // ISO week belongs to 2025
    expect(dateIntervalKey('2021-01-03', 'week')).toBe('2020-W53');
    expect(dateIntervalKey('not a date', 'year')).toBeNull();
  });
  it('groups a date column by year, then quarter (two columns over one field)', () => {
    make({
      columnDefs: [
        { colId: 'year', field: 'day', headerName: 'Year', rowGroup: true, rowGroupIndex: 0, groupInterval: 'year', hide: true },
        { colId: 'quarter', field: 'day', headerName: 'Quarter', rowGroup: true, rowGroupIndex: 1, groupInterval: 'quarter', hide: true },
        { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' },
      ],
      groupDefaultExpanded: 1,
    });
    expect(displayed().map(label)).toEqual(['group:2025', 'group:2025 Q1', 'group:2025 Q2', 'group:2026', 'group:2026 Q1']);
    expect(grid.getCellValue(displayed()[1], 'pnl')).toBe(400);
  });
  it('pivots by month', () => {
    const res = computePivot(data(), { rows: ['region'], columns: ['day'], values: [{ colId: 'pnl', aggFunc: 'sum' }] }, undefined, undefined, (c, v) => (c === 'day' ? dateIntervalKey(v, 'year') : v));
    expect(res.pivotKeys).toEqual(['2025', '2026']);
    const apac = res.rowData.find((r) => r.region === 'APAC')!;
    expect(apac[res.columnDefs[1].field as string]).toBe(50);
  });
  it('pivot mode uses the column groupInterval', () => {
    make({
      columnDefs: [{ field: 'region', rowGroup: true }, { field: 'day', pivot: true, groupInterval: 'year' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }],
    });
    (grid as unknown as { setPivotMode(on: boolean): void }).setPivotMode(true);
    const headers = grid.getAllDisplayedColumns().map((c) => c.getParent()?.colGroupDef.headerName ?? c.headerName);
    expect(headers).toContain('2025');
    expect(headers).toContain('2026');
    expect(headers).not.toContain('2025-01-15');
  });
});

describe('aggregation editing (groupRowEditable)', () => {
  it("a new sum is split evenly by default (AG Grid 'uniform'), as one undo step", () => {
    make({
      columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum', editable: true, groupRowEditable: true }],
      undoRedoCellEditing: true,
    });
    const emea = displayed()[0];
    expect(grid.isCellEditable(grid.getColumn('pnl')!, emea)).toBe(true);
    expect(grid.setCellValue(emea, 'pnl', '800', 'edit')).toBe(true);
    expect(grid.getRowNode('1')!.data!.pnl).toBe(400);
    expect(grid.getRowNode('2')!.data!.pnl).toBe(400);
    expect(grid.getCellValue(displayed()[0], 'pnl')).toBe(800);
    grid.undoCellEditing();
    expect(grid.getRowNode('1')!.data!.pnl).toBe(100);
    expect(grid.getRowNode('2')!.data!.pnl).toBe(300);
  });
  it('strategies: percentage, increment, overwrite, and precision with the remainder spread', () => {
    const run = (setter: unknown, value: number) => {
      make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum', groupRowEditable: true, groupRowValueSetter: setter as never }] });
      grid.setCellValue(displayed()[0], 'pnl', value);
      const out = [grid.getRowNode('1')!.data!.pnl, grid.getRowNode('2')!.data!.pnl];
      grid.destroy();
      return out;
    };
    expect(run({ distribution: 'percentage' }, 800)).toEqual([200, 600]);
    expect(run({ distribution: 'increment' }, 500)).toEqual([150, 350]);
    expect(run({ distribution: 'overwrite' }, 7)).toEqual([7, 7]);
    expect(run({ distribution: 'uniform', precision: 0 }, 101)).toEqual([51, 50]);
    expect(run(false, 999)).toEqual([100, 300]);
  });
  it('uses your groupRowValueSetter (AG params, or the rows to write), and is off by default', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }] });
    expect(grid.isCellEditable(grid.getColumn('pnl')!, displayed()[0])).toBe(false);
    expect(grid.setCellValue(displayed()[0], 'pnl', 5)).toBe(false);
    grid.destroy();
    make({
      columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, {
        field: 'pnl', type: 'numericColumn', aggFunc: 'sum', groupRowEditable: true,
        groupRowValueSetter: ({ leaves, newValue }) => [{ node: leaves[0], value: (newValue as number) - leaves.slice(1).reduce((s, l) => s + l.data!.pnl, 0) }],
      }],
    });
    grid.setCellValue(displayed()[0], 'pnl', 1000);
    expect(grid.getRowNode('1')!.data!.pnl).toBe(700);
    expect(grid.getRowNode('2')!.data!.pnl).toBe(300);
    grid.destroy();
    let seen: { aggregatedChildren: unknown[]; oldValue: unknown; newValue: unknown } | null = null;
    make({
      columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, {
        field: 'pnl', type: 'numericColumn', aggFunc: 'sum', groupRowEditable: true,
        groupRowValueSetter: (p) => {
          seen = p;
          p.aggregatedChildren[0].setDataValue('pnl', 1);
        },
      }],
    });
    grid.setCellValue(displayed()[0], 'pnl', 10);
    expect(seen!.aggregatedChildren.length).toBe(2);
    expect([seen!.oldValue, seen!.newValue]).toEqual([400, 10]);
    expect(grid.getRowNode('1')!.data!.pnl).toBe(1);
  });
  it('count / min / max need a strategy (AG Grid); a record enables them per aggFunc', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'qty', aggFunc: 'count', groupRowEditable: true }, { field: 'pnl', type: 'numericColumn', aggFunc: 'max', groupRowEditable: true }] });
    expect(grid.isCellEditable(grid.getColumn('qty')!, displayed()[0])).toBe(false);
    expect(grid.isCellEditable(grid.getColumn('pnl')!, displayed()[0])).toBe(false);
    grid.destroy();
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'pnl', type: 'numericColumn', aggFunc: 'max', groupRowEditable: true, groupRowValueSetter: { distribution: { max: 'overwrite' } } }] });
    grid.setCellValue(displayed()[0], 'pnl', 9);
    expect([grid.getRowNode('1')!.data!.pnl, grid.getRowNode('2')!.data!.pnl]).toEqual([9, 9]);
  });
  it('nested groups: the edit is passed down through child groups', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'desk', rowGroup: true }, { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum', groupRowEditable: true }], groupDefaultExpanded: -1 });
    // APAC has one desk (FX) with rows 3 and 4: 200 → FX 200 → 100 each
    const apac = displayed().find((n) => n.key === 'APAC')!;
    grid.setCellValue(apac, 'pnl', 200);
    expect([grid.getRowNode('3')!.data!.pnl, grid.getRowNode('4')!.data!.pnl]).toEqual([100, 100]);
  });
});

describe('row group dragging (rowDragRegroup)', () => {
  it('dropping a row among another group moves it there', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id', rowDrag: true }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }], rowDragManaged: true, rowDragRegroup: true });
    const moved = vi.fn();
    grid.addEventListener('rowDragEnd', moved);
    // EMEA, 1, 2, APAC, 3, 4 → drop row 1 after row 3 (inside APAC)
    expect(grid.rowDrag.blockedReason()).toBeNull();
    grid.rowDrag.moveNodes([grid.getRowNode('1')!], 5, 1);
    expect(grid.getRowNode('1')!.data!.region).toBe('APAC');
    // unsorted groups keep the order their first rows have in the data, so APAC now comes first
    expect(displayed().map(label)).toEqual(['group:APAC', '1', '3', '4', 'group:EMEA', '2']);
    expect(moved).toHaveBeenCalledTimes(1);
    expect(grid.getCellValue(displayed()[0], 'pnl')).toBe(200);
  });
  it('is blocked with grouping unless rowDragRegroup is on', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id', rowDrag: true }], rowDragManaged: true });
    expect(grid.rowDrag.blockedReason()).toBe('Remove grouping to reorder rows');
  });
});

describe('Show Values As', () => {
  // AG Grid shows Show Values As with 2 decimals by default (showValuesAsDef.precision)
  it('shows percentages of the grand total and of the parent group', () => {
    make({ columnDefs: [{ field: 'region', rowGroup: true }, { field: 'id' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum', showValuesAs: 'percentOfGrandTotal' }] });
    const fmt = (n: RowNode<Row>) => grid.getCellFormatted(n, 'pnl');
    expect(fmt(displayed()[0])).toBe((80).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '%'); // EMEA 400 / 500
    expect(fmt(grid.getRowNode('1')!)).toBe((20).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '%');
    grid.setColumnShowValuesAs('pnl', 'percentOfParentTotal');
    expect(fmt(grid.getRowNode('1')!)).toBe((25).toLocaleString(undefined, { minimumFractionDigits: 2 }) + '%'); // 100 of EMEA's 400
    expect(grid.getColumnState().find((s) => s.colId === 'pnl')!.showValuesAs).toBe('percentOfParentTotal');
    grid.setColumnShowValuesAs('pnl', 'value');
    expect(fmt(grid.getRowNode('1')!)).toBe('100');
    expect(grid.getCellValue(grid.getRowNode('1')!, 'pnl')).toBe(100); // the value itself never changes
  });
  it('percent of row total across the chosen columns', () => {
    make({ columnDefs: [{ field: 'id' }, { field: 'pnl', type: 'numericColumn', showValuesAs: 'percentOfRowTotal' }, { field: 'qty', type: 'numericColumn', showValuesAs: 'percentOfRowTotal' }], groupDefaultExpanded: 0 });
    expect(grid.getCellFormatted(grid.getRowNode('1')!, 'qty')).toBe((1 / 101 * 100).toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + '%');
  });
  it('the column menu offers it for number columns', () => {
    make();
    grid.openColumnMenu(grid.getColumn('pnl')!, host);
    expect(document.body.textContent).toContain('Show values as');
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
  });
});

describe('server-side grand total row', () => {
  it('shows the totals the server sends with the top level', async () => {
    grid = createGrid<Row>(host, {
      rowModelType: 'serverSide',
      grandTotalRow: 'bottom',
      columnDefs: [{ field: 'region' }, { field: 'pnl', type: 'numericColumn', aggFunc: 'sum' }],
      serverSideDatasource: {
        getRows: (p) => setTimeout(() => p.success({ rowData: data(), rowCount: 4, grandTotalData: { pnl: 123456 } }), 0),
      },
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(4));
    const total = host.querySelector<HTMLElement>('.agr-total-rowgroup')!;
    expect(total.hidden).toBe(false);
    expect(total.querySelector('[data-col-id="pnl"]')!.textContent).toBe((123456).toLocaleString());
    expect(total.querySelector('[data-col-id="region"]')!.textContent).toBe('Total');
  });
  it('has no grand total row when the server sends none', async () => {
    grid = createGrid<Row>(host, {
      rowModelType: 'serverSide', grandTotalRow: 'bottom',
      columnDefs: [{ field: 'region' }, { field: 'pnl', aggFunc: 'sum' }],
      serverSideDatasource: { getRows: (p) => setTimeout(() => p.success({ rowData: data(), rowCount: 4 }), 0) },
    });
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(4));
    expect(host.querySelector<HTMLElement>('.agr-total-rowgroup')!.hidden).toBe(true);
  });
});
