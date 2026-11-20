import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions, type RowNode, type Column } from '../src/index';

interface R { id: string; name: string; a: number | string; b: number; city?: string }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
});
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name', filter: 'text', sortable: true }, { field: 'a' }, { field: 'b', filter: 'number' }],
    rowData: [{ id: '1', name: 'Alice', a: 2, b: 3 }, { id: '2', name: 'Bob', a: 5, b: 7 }],
    getRowId: ({ data }) => data.id,
    ...o,
  }));

describe('toolbar', () => {
  it('renders buttons, separators, a quick filter box and right-aligned items; getToolbarItemInstance', () => {
    const action = vi.fn();
    make({
      toolbar: {
        items: [
          { key: 'go', label: 'Go', tooltip: 'Run', action },
          'separator',
          { key: 'qf', toolbarItem: 'agQuickFilterToolbarItem' },
          { key: 'right', label: 'Right', alignment: 'right' },
        ],
      },
    });
    const bar = host.querySelector<HTMLElement>('.agr-toolbar')!;
    expect(bar.hidden).toBe(false);
    const go = bar.querySelector<HTMLButtonElement>('[data-key="go"]')!;
    expect(go.title).toBe('Run');
    go.click();
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ key: 'go' }));
    expect(bar.querySelector('.agr-toolbar-separator')).toBeTruthy();
    expect(bar.querySelector('.agr-toolbar-right [data-key="right"]')).toBeTruthy();
    const qf = grid.getToolbarItemInstance<{ setValue(v: string): void }>('qf')!;
    qf.setValue('bob');
    expect(grid.getDisplayedRowCount()).toBe(1);
    expect(grid.getToolbarItemInstance('nope')).toBeUndefined();
  });
  it('a menu item opens a menu; custom components get params; the toolbar option can change', () => {
    class Mine {
      el = document.createElement('span');
      init(p: { toolbarItemParams: { text: string } }) {
        this.el.className = 'mine';
        this.el.textContent = p.toolbarItemParams.text;
      }
      getGui() { return this.el; }
    }
    make({ components: { mine: Mine as never }, toolbar: { items: [{ key: 'm', toolbarItem: 'agMenuToolbarItem', label: 'More', toolbarItemParams: { menuItems: [{ name: 'Say hi', action: () => {} }] } }, { key: 'c', toolbarItem: 'mine', toolbarItemParams: { text: 'hello' } }] } });
    host.querySelector<HTMLButtonElement>('[data-key="m"]')!.click();
    expect(document.querySelector('.agr-popup')!.textContent).toContain('Say hi');
    expect(host.querySelector('.mine')!.textContent).toBe('hello');
    expect(grid.getToolbarItemInstance('c')).toBeInstanceOf(Mine);
    grid.setGridOption('toolbar', { items: [] });
    expect(host.querySelector<HTMLElement>('.agr-toolbar')!.hidden).toBe(true);
  });
  it('the row group panel can live in the toolbar', () => {
    make({ toolbar: { items: ['agRowGroupPanelToolbarItem'] } });
    expect(host.querySelector('.agr-toolbar .agr-group-panel')).toBeTruthy();
  });
});

describe('formulas', () => {
  it('formulaFuncs: your functions in cell formulas, with args, values, row and column', () => {
    let seen: { row?: RowNode<R>; column?: Column<R> } = {};
    make({
      cellFormulas: true,
      columnDefs: [{ field: 'name' }, { field: 'a' }, { field: 'b' }],
      rowData: [{ id: '1', name: 'x', a: '=DOUBLE(C1) + TOTAL(C1:C2)', b: 3 }, { id: '2', name: 'y', a: 1, b: 7 }],
      formulaFuncs: {
        DOUBLE: { func: ({ values }) => [...values].reduce((s: number, v) => s + Number(v), 0) * 2 },
        total: { func: ({ args, row, column }) => {
          seen = { row: row as RowNode<R>, column: column as Column<R> };
          const [first] = [...args];
          return first.kind === 'range' ? [...first].reduce((s: number, v) => s + Number(v), 0) : 0;
        } },
      },
    });
    expect(grid.getCellValue(grid.getRowNode('1')!, 'a')).toBe(16);
    expect(seen.row?.id).toBe('1');
    expect(seen.column?.colId).toBe('a');
  });
  it('formulaDataSource keeps formulas outside the data; refreshFormulas', () => {
    const store = new Map<string, string>();
    const init = vi.fn();
    make({
      cellFormulas: true,
      columnDefs: [{ field: 'a', editable: true }, { field: 'b' }],
      formulaDataSource: {
        init,
        getFormula: ({ column, rowNode }) => store.get(`${rowNode.id}:${column.colId}`),
        setFormula: ({ column, rowNode, formula }) => {
          if (formula) store.set(`${rowNode.id}:${column.colId}`, formula);
          else store.delete(`${rowNode.id}:${column.colId}`);
        },
      },
    });
    const n = grid.getRowNode('1')!;
    n.setDataValue('a', '=B1*10');
    expect(store.get('1:a')).toBe('=B1*10');
    expect(n.data!.a).toBe(30);
    expect(grid.getCellValue(n, 'a')).toBe(30);
    expect(grid.getCellFormula(n, 'a')).toBe('=B1*10');
    expect(init).toHaveBeenCalled();
    n.data!.b = 4;
    expect(grid.refreshFormulas(n)).toBe(true);
    expect(grid.getCellValue(n, 'a')).toBe(40);
    expect(grid.refreshFormulas('missing')).toBe(false);
  });
  it('refreshFormulas is false when formulas are off', () => {
    make();
    expect(grid.refreshFormulas()).toBe(false);
  });
});

describe('getStructuredSchema', () => {
  it('describes what can be set: filters, sort, visibility, sizing; exclude; column descriptions', () => {
    make();
    const schema = grid.getStructuredSchema({ columns: { name: { description: 'Client name' } } }) as Record<string, any>;
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['filter', 'sort', 'columnVisibility', 'columnSizing']));
    const filters = schema.properties.filter.anyOf[0].properties.filterModel.properties;
    expect(Object.keys(filters)).toEqual(['name', 'b']);
    expect(schema.properties.sort.anyOf[0].properties.sortModel.items.properties.colId.enum).toEqual(['name', 'a', 'b']);
    expect(schema.$defs.allColumnIds.enum).toEqual(['name', 'a', 'b']);
    expect(schema.$defs.allColumnIds.description).toContain('name: Client name');
    const lean = grid.getStructuredSchema({ exclude: ['filter', 'sort'] }) as Record<string, any>;
    expect(lean.properties.filter).toBeUndefined();
    expect(lean.properties.sort).toBeUndefined();
  });
});

describe('deprecated options', () => {
  it('enableRangeSelection / enableFillHandle / fillHandleDirection / suppressMultiRangeSelection map to cellSelection', () => {
    make({ enableRangeSelection: true, enableFillHandle: true, fillHandleDirection: 'y', suppressMultiRangeSelection: true });
    expect(grid.getGridOption('cellSelection')).toMatchObject({ suppressMultiRanges: true, handle: { mode: 'fill', direction: 'y' } });
  });
  it('suppressContentVisibilityAuto: false turns content-visibility on', () => {
    make({ suppressContentVisibilityAuto: false });
    expect(grid.getGridOption('enableContentVisibilityAuto')).toBe(true);
  });
  it('debug logs events', () => {
    const spy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    make({ debug: true });
    grid.setSortModel([{ colId: 'name', sort: 'asc' }]);
    expect(spy.mock.calls.some((c) => String(c[0]).includes('sortChanged'))).toBe(true);
    spy.mockRestore();
  });
  it('suppressCopyRowsToClipboard copies the focused cell, not the selected rows', () => {
    make({ rowSelection: 'multiple', suppressCopyRowsToClipboard: true });
    grid.getRowNode('1')!.setSelected(true);
    grid.setFocusedCell(1, 'name');
    expect((grid as unknown as { copyText(h?: boolean): string }).copyText(false)).toBe('Bob');
  });
});

describe('deprecated column options', () => {
  it('showDisabledCheckboxes and headerCheckboxSelectionCurrentPageOnly (legacy rowSelection)', () => {
    make({
      rowSelection: 'multiple',
      isRowSelectable: (n) => n.data?.id !== '2',
      pagination: true,
      paginationPageSize: 1,
      columnDefs: [{ field: 'name', checkboxSelection: true, headerCheckboxSelection: true, headerCheckboxSelectionCurrentPageOnly: true }],
    });
    grid.paginationGoToPage(1);
    expect(host.querySelector('.agr-row[data-row-id="2"] .agr-row-checkbox')).toBeNull();
    grid.setGridOption('columnDefs', [{ field: 'name', checkboxSelection: true, showDisabledCheckboxes: true }]);
    expect(host.querySelector<HTMLInputElement>('.agr-row[data-row-id="2"] .agr-row-checkbox')!.disabled).toBe(true);
  });
});
