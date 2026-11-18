import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, type Grid, type GridOptions } from '../src/index';

interface R { id: string; name: string; city: string; n: number; secret?: string }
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
const data: R[] = [
  { id: '1', name: 'Alice', city: 'London', n: 5, secret: 'zebra' },
  { id: '2', name: 'Bob', city: 'Paris', n: 12, secret: 'yak' },
  { id: '3', name: 'Carol', city: 'London Bridge', n: 30, secret: 'xerus' },
];
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'name' }, { field: 'city' }, { field: 'n', filter: 'number' }, { field: 'secret', hide: true }],
    rowData: data.map((r) => ({ ...r })),
    getRowId: ({ data: d }) => d.id,
    ...o,
  }));
const shown = () => {
  const out: string[] = [];
  grid.forEachNodeAfterFilterAndSort((n) => out.push(n.data!.id));
  return out;
};

describe('quick filter (AG Grid semantics)', () => {
  it('matches case-insensitively, every space-separated part', () => {
    make({ quickFilterText: 'lon bri' });
    expect(shown()).toEqual(['3']);
  });
  it('ignores hidden columns unless includeHiddenColumnsInQuickFilter', () => {
    make({ quickFilterText: 'zebra' });
    expect(shown()).toEqual([]);
    grid.setGridOption('includeHiddenColumnsInQuickFilter', true);
    expect(shown()).toEqual(['1']);
  });
  it('quickFilterParser splits the upper-cased text', () => {
    const parser = vi.fn((q: string) => q.split(','));
    make({ quickFilterText: 'london,carol', quickFilterParser: parser });
    expect(parser).toHaveBeenCalledWith('LONDON,CAROL');
    expect(shown()).toEqual(['3']);
  });
  it('quickFilterMatcher decides, given parts and the row text joined by newlines', () => {
    const seen: string[] = [];
    make({
      quickFilterText: 'paris alice',
      quickFilterMatcher: (parts, text) => {
        seen.push(text);
        return parts.some((p) => text.includes(p));
      },
    });
    expect(shown()).toEqual(['1', '2']);
    expect(seen[0]).toBe('ALICE\nLONDON\n5');
  });
  it('cacheQuickFilter keeps the text; without it value getters run again', () => {
    let suffix = 'a';
    const getter = vi.fn(({ data: d }: { data?: R }) => `${d?.name}-${suffix}`);
    make({ columnDefs: [{ colId: 'x', valueGetter: getter as never }], quickFilterText: 'alice-a' });
    expect(shown()).toEqual(['1']);
    suffix = 'b';
    grid.setGridOption('quickFilterText', 'alice-b');
    expect(shown()).toEqual(['1']);
    grid.destroy();
    suffix = 'a';
    make({ columnDefs: [{ colId: 'x', valueGetter: getter as never }], quickFilterText: 'alice-a', cacheQuickFilter: true });
    expect(shown()).toEqual(['1']);
    suffix = 'b';
    grid.setGridOption('quickFilterText', 'alice-b');
    expect(shown()).toEqual([]);
  });
});

describe('alwaysPassFilter', () => {
  it('rows it returns true for pass every filter', () => {
    make({ quickFilterText: 'paris', alwaysPassFilter: (n) => n.data?.id === '3' });
    expect(shown()).toEqual(['2', '3']);
    grid.setFilterModel({ n: { filterType: 'number', type: 'lessThan', filter: 1 } });
    expect(shown()).toEqual(['3']);
  });
});

describe('AG Grid component names', () => {
  it('provided filter and editor names map to the built-in ones', () => {
    make({
      columnDefs: [
        { field: 'name', filter: 'agTextColumnFilter', cellEditor: 'agSelectCellEditor', editable: true },
        { field: 'n', filter: 'agNumberColumnFilter', cellEditor: 'agNumberCellEditor', floatingFilter: true, floatingFilterComponent: 'agNumberColumnFloatingFilter' as never },
      ],
    });
    expect(grid.getColumn('name')!.colDef.filter).toBe('text');
    expect(grid.getColumn('name')!.colDef.cellEditor).toBe('select');
    expect(grid.getColumn('n')!.colDef.filter).toBe('number');
    expect(grid.getColumn('n')!.colDef.floatingFilterComponent).toBeUndefined();
    grid.setFilterModel({ n: { filterType: 'number', type: 'greaterThan', filter: 10 } });
    expect(shown()).toEqual(['2', '3']);
  });
  it('names registered in gridOptions.components resolve for editors and filters', () => {
    class MyEditor {
      el = document.createElement('input');
      getGui() { return this.el; }
      getValue() { return 'x'; }
    }
    make({ components: { myEditor: MyEditor as never }, columnDefs: [{ field: 'name', editable: true, cellEditor: 'myEditor' as never }] });
    expect(grid.getColumn('name')!.colDef.cellEditor).toBe(MyEditor);
  });
  it('agReadOnlyFloatingFilter shows the filter as text', () => {
    make({ columnDefs: [{ field: 'n', filter: 'agNumberColumnFilter', floatingFilter: true, floatingFilterComponent: 'agReadOnlyFloatingFilter' as never }] });
    grid.setFilterModel({ n: { filterType: 'number', type: 'greaterThan', filter: 10 } });
    const input = host.querySelector<HTMLInputElement>('.agr-floating-readonly')!;
    expect(input.readOnly).toBe(true);
    expect(input.value).toContain('10');
  });
  it('an unknown filter name falls back to the default filter', () => {
    make({ columnDefs: [{ field: 'n', filter: 'noSuchFilter' as never }] });
    grid.setFilterModel({ n: { filterType: 'number', type: 'greaterThan', filter: 10 } });
    expect(shown()).toEqual(['2', '3']);
  });
});

describe('filter buttons (filterParams.buttons) and doFilterAction', () => {
  const popupButton = (a: string) => document.querySelector<HTMLButtonElement>(`.agr-filter-buttons button[data-action="${a}"]`)!;
  it('with Apply, changes wait for the button', () => {
    make({ columnDefs: [{ field: 'name' }, { field: 'n', filter: 'number', filterParams: { buttons: ['apply', 'reset', 'cancel'], closeOnApply: true } }] });
    grid.openFilterPopup('n');
    expect(popupButton('apply').textContent).toBe('Apply');
    // stage a change through the API the panel uses
    (grid as unknown as { pendingFilters: Map<string, unknown> }).pendingFilters.set('n', { filterType: 'number', type: 'greaterThan', filter: 10 });
    expect(shown()).toEqual(['1', '2', '3']);
    popupButton('apply').click();
    expect(shown()).toEqual(['2', '3']);
    expect(document.querySelector('.agr-filter-popup')).toBeNull();
  });
  it('doFilterAction apply / cancel / reset / clear', () => {
    make({ columnDefs: [{ field: 'n', filter: 'number', filterParams: { buttons: ['apply'] } }, { field: 'city' }] });
    const pending = (grid as unknown as { pendingFilters: Map<string, unknown> }).pendingFilters;
    pending.set('n', { filterType: 'number', type: 'greaterThan', filter: 10 });
    grid.doFilterAction({ colId: 'n', action: 'cancel' });
    expect(shown()).toEqual(['1', '2', '3']);
    pending.set('n', { filterType: 'number', type: 'greaterThan', filter: 10 });
    grid.doFilterAction({ action: 'apply' });
    expect(shown()).toEqual(['2', '3']);
    grid.doFilterAction({ colId: 'n', action: 'clear' });
    expect(shown()).toEqual(['2', '3']);
    grid.doFilterAction({ colId: ['n'], action: 'reset' });
    expect(shown()).toEqual(['1', '2', '3']);
    grid.setFilterModel({ city: { filterType: 'text', type: 'contains', filter: 'paris' } });
    grid.doFilterAction({ colId: 'city', action: 'clear' });
    expect(shown()).toEqual(['1', '2', '3']);
  });
  it('readOnly disables the inputs and hides the buttons', () => {
    make({ columnDefs: [{ field: 'n', filter: 'number', filterParams: { readOnly: true, buttons: ['apply'] } }] });
    grid.openFilterPopup('n');
    const inputs = [...document.querySelectorAll<HTMLInputElement>('.agr-filter-popup input')];
    expect(inputs.length).toBeGreaterThan(0);
    expect(inputs.every((i) => i.disabled)).toBe(true);
    expect(document.querySelector('.agr-filter-buttons')).toBeNull();
  });
});

describe('filter handlers (colDef.filter = { component, handler | doesFilterPass })', () => {
  it('doesFilterPass gets the model; the component gets onModelChange', () => {
    let change: ((m: unknown) => void) | undefined;
    const component = (p: { onModelChange: (m: unknown) => void; model: unknown }) => {
      change = p.onModelChange;
      return document.createElement('div');
    };
    make({
      enableFilterHandlers: true,
      columnDefs: [{ field: 'n', filter: { component, doesFilterPass: ({ model, node }) => node.data!.n >= (model as number) } }],
    });
    grid.openFilterPopup('n');
    change!(12);
    expect(shown()).toEqual(['2', '3']);
    expect(grid.getFilterModel()).toEqual({ n: 12 });
    grid.setFilterModel({ n: 30 });
    expect(shown()).toEqual(['3']);
    grid.setFilterModel(null);
    expect(shown()).toEqual(['1', '2', '3']);
  });
  it('named handlers from gridOptions.filterHandlers, and getColumnFilterHandler', () => {
    const init = vi.fn();
    make({
      enableFilterHandlers: true,
      filterHandlers: {
        startsWith: () => ({ init, doesFilterPass: ({ model, handlerParams, node }) => String(handlerParams.getValue(node)).startsWith(String(model)), getModelAsString: (m) => `starts ${m}` }),
      },
      columnDefs: [{ field: 'city', filter: { component: () => document.createElement('div'), handler: 'startsWith' } }, { field: 'n', filter: 'number' }],
    });
    grid.setFilterModel({ city: 'Lon' });
    expect(shown()).toEqual(['1', '3']);
    expect(init).toHaveBeenCalled();
    expect(grid.getColumnFilterHandler('city')!.getModelAsString!('X')).toBe('starts X');
    const builtIn = grid.getColumnFilterHandler('n')!;
    const node = grid.getRowNode('2')!;
    expect(builtIn.doesFilterPass({ node, data: node.data, model: { filterType: 'number', type: 'greaterThan', filter: 10 }, handlerParams: {} as never })).toBe(true);
    expect(builtIn.doesFilterPass({ node, data: node.data, model: { filterType: 'number', type: 'greaterThan', filter: 20 }, handlerParams: {} as never })).toBe(false);
  });
});
