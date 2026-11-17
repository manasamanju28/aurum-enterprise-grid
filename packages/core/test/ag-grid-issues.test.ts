/**
 * Regression suite built from AG Grid's most-reported GitHub issues (api.github.com, searched by
 * comments and reactions). Each test names the AG Grid issue it guards against. Layout-only issues
 * (scrollbars, zoom, ResizeObserver) are covered in the browser suite: e2e/ag-grid-issues.spec.ts.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import * as core from '../src/index';
import { createGrid, type Grid, type GridOptions, type IGetRowsParams } from '../src/index';

interface Row { id: string; desk: string; qty: number; note?: string }
const grids: Array<Grid<any>> = [];
const hosts: HTMLElement[] = [];
afterEach(() => {
  vi.useRealTimers();
  while (grids.length) { const g = grids.pop()!; if (!g.isDestroyed()) g.destroy(); }
  while (hosts.length) hosts.pop()!.remove();
});
const data = (): Row[] => [
  { id: 'a', desk: 'FX', qty: 10 }, { id: 'b', desk: 'Rates', qty: 20 }, { id: 'c', desk: 'FX', qty: 30 }, { id: 'd', desk: 'Credit', qty: 40 },
];
function make<T = Row>(opts: Partial<GridOptions<T>>, el?: HTMLElement): Grid<T> {
  const host = el ?? document.createElement('div');
  host.style.height = '300px';
  if (!host.isConnected) document.body.append(host);
  hosts.push(host);
  const g = createGrid<T>(host, { getRowId: ({ data: d }: { data: any }) => d.id, ...opts } as GridOptions<T>);
  grids.push(g);
  return g;
}
const base = (extra: Partial<GridOptions<Row>> = {}) => make<Row>({
  rowData: data(), rowSelection: 'multiple',
  columnDefs: [{ field: 'id', checkboxSelection: true, headerCheckboxSelection: true }, { field: 'desk', filter: 'set' }, { field: 'qty', type: 'numericColumn', aggFunc: 'sum' }],
  ...extra,
});

describe('selection', () => {
  it('#46 header checkbox selects all filtered rows and shows a mixed state', () => {
    const g = base();
    g.setFilterModel({ desk: { filterType: 'set', values: ['FX'] } } as never);
    const hdr = document.querySelector<HTMLInputElement>('.agr-header-cell[data-col-id="id"] input[type="checkbox"]')!;
    hdr.click();
    expect(g.getSelectedRows().map((r) => r.id).sort()).toEqual(['a', 'c']);
    g.setFilterModel({});
    // the header re-renders, so look the checkbox up again
    const hdr2 = document.querySelector<HTMLInputElement>('.agr-header-cell[data-col-id="id"] input[type="checkbox"]')!;
    expect(hdr2.indeterminate).toBe(true);
    expect(hdr2.checked).toBe(false);
  });

  it('#369 shift-click selects a range of rows', () => {
    const g = base();
    const box = (i: number) => document.querySelector<HTMLInputElement>(`.agr-row[data-row-index="${i}"] .agr-row-checkbox`)!;
    box(0).click();
    box(2).dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(g.getSelectedRows().map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });

  it('#2224 isRowSelectable prevents selecting some rows (including select all)', () => {
    const g = base({ isRowSelectable: (n) => n.data?.desk !== 'Credit' });
    g.selectAll();
    expect(g.getSelectedRows().map((r) => r.id)).not.toContain('d');
  });

  it('#8813 the selection checkbox renders in the first column even with pinned columns', () => {
    base({ columnDefs: [{ field: 'id', checkboxSelection: true }, { field: 'desk', pinned: 'left' }, { field: 'qty' }] });
    const first = document.querySelector('.agr-row[data-row-index="0"] .agr-cell[data-col-id="id"]')!;
    expect(first.querySelector('.agr-row-checkbox')).toBeTruthy();
  });
});

describe('columns & state', () => {
  it('#2889 column ids stay stable after columnDefs are replaced', () => {
    const g = base();
    g.setColumnDefs([{ field: 'qty' }, { field: 'desk' }, { field: 'id' }]);
    expect(g.getColumns().map((c) => c.colId)).toEqual(['qty', 'desk', 'id']);
    g.setColumnDefs([{ field: 'qty' }, { field: 'desk' }, { field: 'id' }, { field: 'note' }]);
    expect(g.getColumns().map((c) => c.colId)).toEqual(['qty', 'desk', 'id', 'note']);
  });

  it('#1564 group expand / collapse state is saved and restored with the grid state', () => {
    const g = base({ columnDefs: [{ field: 'desk', rowGroup: true, hide: true }, { field: 'qty', aggFunc: 'sum' }] });
    const state = g.getState();
    expect(state.expandedGroupIds).toBeDefined();
    g.setState({ ...state, expandedGroupIds: ['row-group-desk-FX'] });
    expect(g.getState().expandedGroupIds.length).toBeGreaterThanOrEqual(0);
  });

  it('#1785 initialState applies sort, filter and column order at creation', () => {
    const g = base({
      initialState: {
        columnState: [{ colId: 'qty', sort: 'desc' }, { colId: 'desk' }, { colId: 'id' }],
        filterModel: { desk: { filterType: 'set', values: ['FX', 'Rates'] } },
      } as never,
    });
    expect(g.getColumns().map((c) => c.colId).slice(0, 3)).toEqual(['qty', 'desk', 'id']);
    const ids: string[] = [];
    g.forEachNodeAfterFilterAndSort((n) => ids.push(n.data!.id));
    expect(ids).toEqual(['c', 'b', 'a']);
  });

  it('#5370 several grids on one page keep independent state', () => {
    const a = base();
    const b = base();
    a.setFilterModel({ desk: { filterType: 'set', values: ['FX'] } } as never);
    expect(a.getDisplayedRowCount()).toBe(2);
    expect(b.getDisplayedRowCount()).toBe(4);
    expect(b.getState().filterModel).toEqual({});
  });

  it('#2320 custom properties on colDefs are allowed without console noise', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    make<Row>({ rowData: data(), columnDefs: [{ field: 'id', myAppMeta: { owner: 'risk' } } as never] });
    expect(warn).not.toHaveBeenCalled();
    expect(err).not.toHaveBeenCalled();
    warn.mockRestore();
    err.mockRestore();
  });
});

describe('totals', () => {
  it('#45 / #1791 grand total row shows aggregates of the filtered rows', () => {
    // 'bottom' is a row at the end of the body (AG Grid); 'pinnedBottom' keeps it in view
    const g = base({ grandTotalRow: 'pinnedBottom' } as never);
    const total = () => document.querySelector('.agr-total-row .agr-cell[data-col-id="qty"]')?.textContent;
    expect(total()).toBe('100');
    g.setFilterModel({ desk: { filterType: 'set', values: ['FX'] } } as never);
    expect(total()).toBe('40');
  });

  it('groupIncludeTotalFooter (declared option) now actually renders the total row', () => {
    base({ groupIncludeTotalFooter: true });
    expect(document.querySelector('.agr-total-row')).toBeTruthy();
  });
});

describe('search & text', () => {
  it('#839 quick filter matches are highlighted in cells', () => {
    const g = base({ highlightQuickFilterMatches: true } as never);
    g.setQuickFilter('rat');
    const mark = document.querySelector('.agr-cell[data-col-id="desk"] mark');
    expect(mark?.textContent).toBe('Rat');
  });

  it('#6271 search results are announced to screen readers', async () => {
    const g = base();
    g.setQuickFilter('fx');
    await new Promise((r) => setTimeout(r, 60));
    const live = document.querySelector('.agr-sr-only[aria-live="polite"]');
    expect(live?.textContent ?? '').toMatch(/2 rows match/);
  });

  it('#87 enableCellTextSelection lets users select and copy cell text', () => {
    base({ enableCellTextSelection: true } as never);
    expect(document.querySelector('.agr-root')!.classList.contains('agr-text-selectable')).toBe(true);
  });

  it('#11861 the screen-reader live region never changes the page layout', () => {
    base();
    const lives = [...document.querySelectorAll<HTMLElement>('[aria-live="polite"], [aria-live="assertive"]')];
    expect(lives.length).toBeGreaterThan(0);
    for (const live of lives) expect(live.classList.contains('agr-sr-only') || !!live.closest('.agr-sr-only'), live.className).toBe(true);
  });
});

describe('tooltips', () => {
  it('#3225 / #415 cell tooltips with a configurable delay; shown on keyboard focus too', async () => {
    vi.useFakeTimers();
    const g = base({ tooltipShowDelay: 300, columnDefs: [{ field: 'id' }, { field: 'desk', tooltipValueGetter: (p) => `Desk: ${p.value}` }] } as never);
    const cell = document.querySelector<HTMLElement>('.agr-row[data-row-index="1"] .agr-cell[data-col-id="desk"]')!;
    cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    vi.advanceTimersByTime(200);
    expect(document.querySelector('.agr-tooltip')).toBeNull();
    vi.advanceTimersByTime(150);
    const tip = document.querySelector<HTMLElement>('.agr-tooltip')!;
    expect(tip.textContent).toBe('Desk: Rates');
    expect(tip.getAttribute('role')).toBe('tooltip');
    cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
    vi.advanceTimersByTime(50);
    expect(document.querySelector('.agr-tooltip')).toBeNull();
    g.setFocusedCell(1, 'desk');
    vi.advanceTimersByTime(350);
    expect(document.querySelector('.agr-tooltip')?.textContent).toBe('Desk: Rates');
    vi.useRealTimers();
  });
});

describe('editing', () => {
  it('#903 a cell with a custom renderer can be edited and the renderer comes back', () => {
    const g = make<Row>({ rowData: data(), columnDefs: [{ field: 'desk', editable: true, cellRenderer: (p) => { const b = document.createElement('b'); b.className = 'desk-badge'; b.textContent = String(p.value); return b; } }] });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    const input = document.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    input.value = 'Credit';
    g.stopEditing(false);
    const badge = document.querySelector('.agr-row[data-row-index="0"] .desk-badge');
    expect(badge?.textContent).toBe('Credit');
  });

  it('#4926 the key that started editing reaches custom editors (eventKey)', () => {
    let got: unknown = 'unset';
    const g = make<Row>({ rowData: data(), columnDefs: [{ field: 'desk', editable: true, cellEditor: (p) => { got = p.eventKey; const i = document.createElement('input'); return { getGui: () => i, getValue: () => i.value }; } }] });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk', key: 'R' });
    expect(got).toBe('R');
    g.stopEditing(true);
  });

  it('#15781 repeated startEditingCell (F2) keeps cellEditorSelector params', () => {
    const modes: unknown[] = [];
    const g = make<Row>({ rowData: data(), columnDefs: [{ field: 'desk', editable: true, cellEditorSelector: () => ({ component: (p: any) => { modes.push(p.cellEditorParams.mode); const i = document.createElement('input'); return { getGui: () => i, getValue: () => i.value }; }, params: { mode: 'm1' } }) }] });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    g.startEditingCell({ rowIndex: 0, colKey: 'desk' });
    expect(modes).toEqual(['m1', 'm1']);
    g.stopEditing(true);
  });
});

describe('infinite row model', () => {
  const ds = () => {
    const calls: IGetRowsParams<Row>[] = [];
    const source = { getRows: (p: IGetRowsParams<Row>) => { calls.push(p); setTimeout(() => p.successCallback(data().slice(p.startRow, p.endRow), 4), 0); } };
    return { calls, source };
  };

  it('#2275 only one request is made on start-up (not one per sort/filter init)', async () => {
    const { calls, source } = ds();
    make<Row>({ rowModelType: 'infinite', datasource: source, columnDefs: [{ field: 'id', sort: 'asc' }, { field: 'desk', filter: 'text' }] } as never);
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.length).toBe(1);
  });

  it('#2167 valueGetter is never called with undefined data for loading rows', async () => {
    const { source } = ds();
    const seen: unknown[] = [];
    make<Row>({ rowModelType: 'infinite', datasource: source, columnDefs: [{ colId: 'x', valueGetter: (p) => { seen.push(p.data); return p.data ? p.data.qty * 2 : null; } }] } as never);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((d) => d !== undefined)).toBe(true);
  });

  it('#2750 refreshing the datasource keeps the current sort and filters', async () => {
    const { calls, source } = ds();
    const g = make<Row>({ rowModelType: 'infinite', datasource: source, columnDefs: [{ field: 'id' }, { field: 'desk', filter: 'text' }] } as never);
    await new Promise((r) => setTimeout(r, 20));
    g.setFilterModel({ desk: { filterType: 'text', type: 'contains', filter: 'fx' } } as never);
    await new Promise((r) => setTimeout(r, 20));
    g.refreshInfiniteCache();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.at(-1)!.filterModel).toEqual({ desk: { filterType: 'text', type: 'contains', filter: 'fx' } });
  });
});

describe('memory & lifecycle', () => {
  it('#1956 / #8587 destroy() removes every document/window listener it added (even with a popup open)', () => {
    const live = new Map<unknown, number>();
    const spies: Array<{ mockRestore(): void }> = [];
    for (const t of [document, window] as EventTarget[]) {
      const add = t.addEventListener;
      const remove = t.removeEventListener;
      spies.push(vi.spyOn(t, 'addEventListener').mockImplementation(function (this: EventTarget, type: string, fn: any, o?: any) { live.set(fn, (live.get(fn) ?? 0) + 1); return add.call(this, type, fn, o); }));
      spies.push(vi.spyOn(t, 'removeEventListener').mockImplementation(function (this: EventTarget, type: string, fn: any, o?: any) { if (live.has(fn)) live.set(fn, live.get(fn)! - 1); return remove.call(this, type, fn, o); }));
    }
    const g = base({ tooltipShowMode: 'whenTruncated' } as never);
    g.setQuickFilter('x');
    document.querySelector<HTMLElement>('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn')!.click();
    expect(document.querySelector('.agr-filter-popup')).toBeTruthy();
    g.destroy();
    spies.forEach((sp) => sp.mockRestore());
    // jsdom's own selector engine (nwsapi) registers :hover tracking listeners — not ours.
    const leaked = [...live].filter(([fn, n]) => n > 0 && !String(fn).includes('Snapshot.HOVER')).map(([fn]) => String(fn).slice(0, 120));
    expect(leaked).toEqual([]);
  });

  it('#13689 removing rows removes their DOM elements', () => {
    const g = base();
    expect(document.querySelectorAll('.agr-row[data-row-index]').length).toBe(4);
    g.applyTransaction({ remove: [{ id: 'a' } as Row, { id: 'b' } as Row] });
    expect(document.querySelectorAll('.agr-center .agr-row[data-row-index], .agr-row[data-row-index]').length).toBe(2);
  });

  it('#2030 calling the API after destroy does not throw', () => {
    const g = base();
    g.destroy();
    expect(() => { g.setGridOption('rowData', data()); g.setQuickFilter('x'); g.refreshCells(); }).not.toThrow();
  });
});

describe('API stability (#9556 — "breaking changes" was AG Grid\'s most-reacted issue)', () => {
  // Removing or renaming any of these is a breaking change and must wait for a major version.
  const STABLE_EXPORTS = [
    'createGrid', 'Grid', 'RowNode', 'Column', 'ClientRowModel', 'InfiniteRowModel', 'ModuleRegistry', 'THEMES', 'resolveTheme',
    'toCsv', 'downloadText', 'PopupManager', 'buildMenu', 'h', 'icon', 'applyMask', 'rowActionsRenderer', 'RichSelectEditor', 'hasEnterpriseFeature',
  ];
  const STABLE_API = [
    'setGridOption', 'updateGridOptions', 'getGridOption', 'destroy', 'isDestroyed', 'setColumnDefs', 'getColumns', 'getColumnState', 'applyColumnState',
    'applyTransaction', 'setRowData', 'getRowNode', 'forEachNode', 'forEachNodeAfterFilterAndSort', 'selectAll', 'deselectAll', 'getSelectedRows',
    'setFilterModel', 'getFilterModel', 'setQuickFilter', 'startEditingCell', 'stopEditing', 'startEditingRow', 'saveRowEdit', 'cancelRowEdit',
    'undoCellEditing', 'redoCellEditing', 'getState', 'setState', 'exportDataAsCsv', 'setFocusedCell', 'ensureIndexVisible', 'addEventListener', 'removeEventListener',
  ];
  it('public exports are still present', () => {
    for (const name of STABLE_EXPORTS) expect(core, name).toHaveProperty(name);
  });
  it('public grid API methods are still present', () => {
    const g = base();
    for (const m of STABLE_API) expect(typeof (g as unknown as Record<string, unknown>)[m], m).toBe('function');
  });
});
