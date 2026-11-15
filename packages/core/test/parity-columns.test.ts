import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ColumnGroup, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number; price: number; region: string }
let host: HTMLDivElement;
let grid: Grid<R>;
const data = (): R[] => [
  { id: 'a', name: 'Apple', qty: 1, price: -10, region: 'N' },
  { id: 'b', name: 'Banana', qty: 2, price: 20, region: 'S' },
  { id: 'c', name: 'Cherry', qty: 3, price: 5, region: 'N' },
];
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  vi.restoreAllMocks();
});
const make = (extra: Partial<GridOptions<R>> = {}) => {
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'qty' }, { field: 'price' }],
    rowData: data(),
    getRowId: ({ data: d }) => d.id,
    ...extra,
  });
  return grid;
};
const ids = () => grid.getAllDisplayedColumns().map((c) => c.colId);
const cellText = (id: string, col: string) =>
  host.querySelector<HTMLElement>(`.agr-body .agr-row[data-row-id="${id}"] [data-col-id="${col}"]`)?.textContent;

describe('column groups (columnGroupShow, open / closed, group API)', () => {
  const groupDefs = (): GridOptions<R>['columnDefs'] => [
    { field: 'name' },
    {
      groupId: 'nums', headerName: 'Numbers',
      children: [{ field: 'qty' }, { field: 'price', columnGroupShow: 'open' }, { field: 'region', columnGroupShow: 'closed' }],
    },
  ];

  it('hides open-only children while closed and closed-only children while open', () => {
    make({ columnDefs: groupDefs() });
    expect(ids()).toEqual(['name', 'qty', 'region']);
    grid.setColumnGroupOpened('nums', true);
    expect(ids()).toEqual(['name', 'qty', 'price']);
  });

  it('openByDefault, the expand button, and columnGroupOpened', () => {
    const onColumnGroupOpened = vi.fn();
    make({ columnDefs: [{ field: 'name' }, { ...(groupDefs()![1] as object), openByDefault: true } as never], onColumnGroupOpened } as never);
    expect(ids()).toEqual(['name', 'qty', 'price']);
    const btn = host.querySelector<HTMLButtonElement>('[data-group-id="nums"] .agr-header-expand')!;
    expect(btn).toBeTruthy();
    btn.click();
    expect(ids()).toEqual(['name', 'qty', 'region']);
    expect(onColumnGroupOpened).toHaveBeenCalledTimes(1);
    expect(onColumnGroupOpened.mock.calls[0][0].columnGroup).toBeInstanceOf(ColumnGroup);
  });

  it('group state, display names and the displayed tree', () => {
    make({ columnDefs: groupDefs() });
    expect(grid.getColumnGroupState()).toEqual([{ groupId: 'nums', open: false }]);
    grid.setColumnGroupState([{ groupId: 'nums', open: true }]);
    expect(grid.getColumnGroup('nums')!.isExpanded()).toBe(true);
    grid.resetColumnGroupState();
    expect(grid.getColumnGroup('nums')!.isExpanded()).toBe(false);
    const g = grid.getProvidedColumnGroup('nums')!;
    expect(grid.getDisplayNameForColumnGroup(g, 'header')).toBe('Numbers');
    expect(g.getLeafColumns().map((c) => c.colId)).toEqual(['qty', 'price', 'region']);
    expect(g.isExpandable()).toBe(true);
    const tree = grid.getAllDisplayedColumnGroups();
    expect(tree.length).toBe(2);
    expect(tree[1]).toBe(g);
    expect(grid.getColumn('qty')!.getParent()).toBe(g);
  });

  it('headerValueGetter (string and function), headerTooltip and headerGroupComponent', () => {
    make({
      columnDefs: [
        { field: 'name', headerValueGetter: "'N-' + location" , headerTooltip: true },
        { groupId: 'g', headerName: 'G', headerValueGetter: () => 'Group!', headerGroupComponent: (p: { displayName: string }) => {
          const el = document.createElement('b');
          el.className = 'my-group';
          el.textContent = `[${p.displayName}]`;
          return el;
        }, children: [{ field: 'qty' }] },
      ],
    });
    expect(host.querySelector('.my-group')!.textContent).toBe('[Group!]');
    expect(grid.getColumn('name')!.getDisplayName('header')).toBe('N-header');
  });
});

describe('column types, initial state and AG expression strings', () => {
  it('columnTypes merge (string and array type)', () => {
    make({
      columnTypes: { money: { valueFormatter: "'$' + x" }, wide: { width: 300 } },
      columnDefs: [{ field: 'name' }, { field: 'price', type: ['money', 'wide'] }],
    });
    expect(cellText('b', 'price')).toBe('$20');
    expect(grid.getColumn('price')!.getActualWidth()).toBe(300);
  });

  it('sort as { direction, type: "absolute" } and initialSort', () => {
    make({ columnDefs: [{ field: 'name' }, { field: 'price', sort: { direction: 'asc', type: 'absolute' } }] });
    expect(grid.getColumn('price')!.getSortDef()).toEqual({ direction: 'asc', type: 'absolute' });
    grid.destroy();
    make({ columnDefs: [{ field: 'name', initialSort: 'desc' }] });
    expect(grid.getColumn('name')!.getSort()).toBe('desc');
  });

  it('valueGetter / valueParser / valueSetter expression strings', () => {
    make({
      columnDefs: [
        { field: 'name' },
        { colId: 'total', valueGetter: 'data.qty * data.price' },
        { field: 'qty', editable: true, valueParser: 'Number(newValue) * 10' },
      ],
    });
    expect(grid.getCellValue({ rowNode: grid.getRowNode('b')!, colKey: 'total' })).toBe(40);
    grid.setCellValue(grid.getRowNode('b')!, 'qty', '3', 'edit');
    expect(grid.getRowNode('b')!.data!.qty).toBe(30);
  });

  it('Column API: owner-backed methods', () => {
    make();
    const col = grid.getColumn('qty')!;
    expect(col.isFilterAllowed()).toBe(false);
    expect(col.getColSpan(grid.getRowNode('a')!)).toBe(1);
    expect(col.getUserProvidedColDef()).toEqual({ field: 'qty' });
  });
});
