import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; qty: number; price: number; when?: string }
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
  { id: 'a', name: 'Apple', qty: 2, price: 3, when: '2025-01-15' },
  { id: 'b', name: 'Banana', qty: 4, price: 5, when: '2025-02-10' },
  { id: 'c', name: 'Cherry', qty: 6, price: 7, when: '2025-02-20' },
];
const make = (extra: Partial<GridOptions<R>>) =>
  (grid = createGrid<R>(host, { rowData: rows(), getRowId: ({ data }) => data.id, ...extra } as GridOptions<R>));

describe('ColDef parity (batch 12)', () => {
  it('lockPosition left / right keep columns at the edges', () => {
    make({ columnDefs: [{ field: 'name', lockPosition: 'right' }, { field: 'qty' }, { field: 'price', lockPosition: 'left' }, { field: 'when' }] });
    expect(grid.getColumns().map((c) => c.colId)).toEqual(['price', 'qty', 'when', 'name']);
    grid.moveColumns(['when'], 0);
    expect(grid.getColumns()[0].colId).toBe('price');
    expect(grid.getColumns().at(-1)!.colId).toBe('name');
  });

  it('calculatedExpression with [colId] references; read-only; dialog API', () => {
    make({ columnDefs: [{ field: 'name' }, { field: 'qty' }, { field: 'price' }, { colId: 'total', headerName: 'Total', calculatedExpression: '[qty] * [price]', calculatedColumnReadOnly: true }] });
    expect(grid.getCellValue({ rowNode: grid.getRowNode('a')!, colKey: 'total' })).toBe(6);
    expect(grid.isCellEditable(grid.getColumn('total')!, grid.getRowNode('a')!)).toBe(false);
    grid.openCalculatedColumnDialog('total');
    expect(document.querySelector('.agr-calc-formula')).not.toBeNull();
    expect(document.querySelector<HTMLInputElement>('.agr-calc-formula')!.readOnly).toBe(true);
  });

  it('allowFormula turns on formulas for one column', () => {
    make({ columnDefs: [{ field: 'name', allowFormula: true, editable: true }, { field: 'qty', editable: true }] });
    grid.setCellValue(grid.getRowNode('a')!, 'name', '=1+2');
    grid.setCellValue(grid.getRowNode('a')!, 'qty', '=1+2');
    expect(grid.getCellValue({ rowNode: grid.getRowNode('a')!, colKey: 'name' })).toBe(3);
    expect(grid.getCellValue({ rowNode: grid.getRowNode('a')!, colKey: 'qty' })).not.toBe(3);
  });

  it('floating filter button, hidden by suppressFloatingFilterButton', () => {
    make({ columnDefs: [{ field: 'name', filter: 'text', floatingFilter: true }, { field: 'qty', filter: 'number', floatingFilter: true, suppressFloatingFilterButton: true }] });
    const btns = host.querySelectorAll('.agr-floating-filter-btn');
    expect(btns.length).toBe(1);
  });

  it('dateComponent replaces the date inputs in the filter', () => {
    let made = 0;
    class MyDate {
      el = document.createElement('input');
      d: Date | null = null;
      constructor() { made++; }
      getGui() { return this.el; }
      getDate() { return this.d; }
      setDate(d: Date | null) { this.d = d; }
    }
    make({ columnDefs: [{ field: 'when', filter: 'date', floatingFilter: true, dateComponent: MyDate as never }] });
    expect(made).toBeGreaterThan(0); // the floating filter uses it
    expect(host.querySelector('.agr-date-component')).not.toBeNull();
  });

  it('colDef.loadingCellRenderer draws loading rows per cell', async () => {
    const Loading = () => {
      const s = document.createElement('span');
      s.className = 'my-loading';
      return s;
    };
    make({
      rowModelType: 'infinite',
      rowData: undefined,
      columnDefs: [{ field: 'name', loadingCellRenderer: Loading }, { field: 'qty' }],
      datasource: { getRows: () => { /* never resolves: rows stay loading */ } },
    } as Partial<GridOptions<R>>);
    await new Promise((r) => setTimeout(r, 50));
    expect(host.querySelector('.agr-loading-cell .my-loading')).not.toBeNull();
    expect(host.querySelector('.agr-loading-cell .agr-skeleton')).not.toBeNull();
  });

  it('dndSource: native drag handle carrying the row as JSON', () => {
    make({ columnDefs: [{ field: 'name', dndSource: true }, { field: 'qty' }] });
    const grip = host.querySelector<HTMLElement>('.agr-dnd-source')!;
    expect(grip.draggable).toBe(true);
    const store: Record<string, string> = {};
    const e = new Event('dragstart', { bubbles: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', { value: { setData: (k: string, v: string) => (store[k] = v) } });
    grip.dispatchEvent(e);
    expect(JSON.parse(store['application/json']).id).toBe(grid.getDisplayedRowAtIndex(0)!.data!.id);
  });

  it('dndSourceOnRowDrag is called instead', () => {
    const fn = vi.fn();
    make({ columnDefs: [{ field: 'name', dndSource: true, dndSourceOnRowDrag: fn }] });
    const e = new Event('dragstart', { bubbles: true }) as DragEvent;
    Object.defineProperty(e, 'dataTransfer', { value: { setData: () => undefined } });
    host.querySelector('.agr-dnd-source')!.dispatchEvent(e);
    expect(fn).toHaveBeenCalledWith(expect.objectContaining({ rowNode: expect.anything() }));
  });

  it('colDef.rowSpan grows the cell down', () => {
    make({ columnDefs: [{ field: 'name', rowSpan: (p) => (p.data?.id === 'a' ? 2 : 1) }, { field: 'qty' }] });
    const cell = host.querySelector<HTMLElement>('.agr-row[data-row-index="0"] [data-col-id="name"]')!;
    expect(cell.getAttribute('aria-rowspan')).toBe('2');
    expect(cell.classList.contains('agr-cell-row-span')).toBe(true);
  });

  it('headerTooltipValueGetter (deprecated) sets the header tooltip', () => {
    make({ columnDefs: [{ field: 'name', headerTooltipValueGetter: () => 'From getter' }] });
    expect(host.querySelector('.agr-header-cell[data-col-id="name"]')!.getAttribute('title')).toBe('From getter');
  });

  it('header tooltipComponent shows on hover', async () => {
    const Tip = (p: { value: string; location: string }) => {
      const d = document.createElement('div');
      d.className = 'my-tip';
      d.textContent = `${p.location}:${p.value}`;
      return d;
    };
    make({ tooltipShowDelay: 0, columnDefs: [{ field: 'name', headerTooltip: 'Fruit', tooltipComponent: Tip as never }] });
    host.querySelector('.agr-header-cell[data-col-id="name"]')!.dispatchEvent(new MouseEvent('mouseenter'));
    await new Promise((r) => setTimeout(r, 10));
    expect(document.querySelector('.my-tip')!.textContent).toBe('header:Fruit');
  });

  it('colGroupDef.headerNameEditable renames a group', () => {
    const ev = vi.fn();
    make({ onColumnHeaderNameChanged: ev, columnDefs: [{ headerName: 'Fruit', groupId: 'g', headerNameEditable: true, children: [{ field: 'name' }, { field: 'qty' }] }] } as Partial<GridOptions<R>>);
    host.querySelector('.agr-header-group-cell[data-group-id="g"] .agr-header-label')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = host.querySelector<HTMLInputElement>('.agr-header-edit')!;
    input.value = 'Produce';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(host.querySelector('.agr-header-group-cell[data-group-id="g"] .agr-header-label')!.textContent).toBe('Produce');
    expect(ev).toHaveBeenCalled();
  });

  it('groupHierarchy: generated part columns and part keys', () => {
    make({ columnDefs: [{ field: 'when', groupHierarchy: ['year', 'month', 'formattedMonth'] }] });
    const cols = (grid as unknown as { hierarchyColumnsFor(c: unknown): Array<{ colId: string; colDef: { valueGetter: (p: unknown) => unknown } }> }).hierarchyColumnsFor(grid.getColumn('when'));
    expect(cols.map((c) => c.colId)).toEqual(['ag-Grid-HierarchyColumn-when-year', 'ag-Grid-HierarchyColumn-when-month', 'ag-Grid-HierarchyColumn-when-formattedMonth']);
    const n = grid.getRowNode('b')!;
    expect(cols.map((c) => c.colDef.valueGetter({ data: n.data, node: n }))).toEqual(['2025', '02', '02 February']);
  });
});
