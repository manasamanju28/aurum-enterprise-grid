import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  createGrid, Grid, ModuleRegistry, THEMES, auditThemeContrast, evaluateFormula, FormulaError,
  evaluateColumnFilter, describeFilter, csvEscape, type GridOptions,
} from '../src/index';
// These tests cover the full grid, so the Enterprise row features are switched on for them.
// Community behaviour without them is covered in community.test.ts.
import { RowGroupingModule, MasterDetailModule, SetFilterModule, BulkUpdateModule } from '@aurum-grid/enterprise';

interface Trade {
  id: string;
  desk: string;
  ccy: string;
  qty: number;
  price: number;
  date: string;
  active?: boolean;
}

const rows = (): Trade[] => [
  { id: 'T1', desk: 'FX', ccy: 'GBP', qty: 100, price: 2, date: '2026-01-05', active: true },
  { id: 'T2', desk: 'Rates', ccy: 'USD', qty: 50, price: 10, date: '2026-02-01', active: false },
  { id: 'T3', desk: 'FX', ccy: 'EUR', qty: 300, price: 1, date: '2026-03-15', active: true },
  { id: 'T4', desk: 'Credit', ccy: 'USD', qty: 10, price: 99, date: '2026-01-20', active: true },
  { id: 'T5', desk: 'Rates', ccy: 'GBP', qty: 75, price: 4, date: '2026-04-11', active: false },
];

if (typeof (globalThis as any).PointerEvent === 'undefined') {
  (globalThis as any).PointerEvent = class extends MouseEvent {
    pointerId: number;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 1;
    }
  };
}

let host: HTMLDivElement;
let grid: Grid<Trade>;

function make(opts: Partial<GridOptions<Trade>> = {}): Grid<Trade> {
  grid = createGrid<Trade>(host, {
    columnDefs: [
      { field: 'id', checkboxSelection: true, rowDrag: true },
      { field: 'desk', filter: 'set' },
      { field: 'ccy' },
      { field: 'qty', type: 'numericColumn', editable: true, aggFunc: 'sum', validator: (v) => (typeof v === 'number' && v < 0 ? 'Must be positive' : null) },
      { field: 'price', type: 'numericColumn', editable: true },
      { colId: 'notional', headerName: 'Notional', formula: '=qty*price', type: 'numericColumn', aggFunc: 'sum' },
      { field: 'date', filter: 'date' },
    ],
    rowData: rows(),
    getRowId: ({ data }) => data.id,
    rowSelection: 'multiple',
    rowDragManaged: true,
    ...opts,
  });
  return grid;
}

const ids = (g: Grid<Trade>) => {
  const out: string[] = [];
  for (let i = 0; i < g.getDisplayedRowCount(); i++) out.push(g.getDisplayedRowAtIndex(i)!.id);
  return out;
};

beforeEach(() => {
  ModuleRegistry.register(RowGroupingModule, MasterDetailModule, SetFilterModule, BulkUpdateModule);
  host = document.createElement('div');
  host.style.height = '500px';
  document.body.append(host);
});
afterEach(() => {
  if (grid && !grid.isDestroyed()) grid.destroy();
  host.remove();
  ModuleRegistry.unregisterAll();
});

describe('formula engine', () => {
  it('evaluates arithmetic and functions safely', () => {
    const r = (ref: string) => ({ a: 4, b: 2.5 } as Record<string, number>)[ref];
    expect(evaluateFormula('=a*b+1', r)).toBe(11);
    expect(evaluateFormula('ROUND(a/3, 2)', r)).toBe(1.33);
    expect(evaluateFormula('IF(a>3, "big", "small")', r)).toBe('big');
    expect(evaluateFormula('a/0', r)).toBeNull();
  });
  it('rejects unknown functions and prototype access', () => {
    expect(() => evaluateFormula('alert(1)', () => 0)).toThrow(FormulaError);
    expect(() => evaluateFormula('__proto__', () => 0)).toThrow(FormulaError);
    expect(() => evaluateFormula('a.constructor', () => 0)).toThrow(FormulaError);
  });
});

describe('filters', () => {
  it('evaluates text, number, date, set and combined filters', () => {
    expect(evaluateColumnFilter({ filterType: 'text', type: 'contains', filter: 'ab' }, 'xAbc')).toBe(true);
    expect(evaluateColumnFilter({ filterType: 'number', type: 'inRange', filter: 1, filterTo: 5 }, 3)).toBe(true);
    expect(evaluateColumnFilter({ filterType: 'number', type: 'greaterThan', filter: 5 }, 3)).toBe(false);
    expect(evaluateColumnFilter({ filterType: 'date', type: 'lessThan', dateFrom: '2026-02-01' }, '2026-01-31')).toBe(true);
    expect(evaluateColumnFilter({ filterType: 'set', values: ['FX'] }, 'Rates')).toBe(false);
    expect(
      evaluateColumnFilter({ filterType: 'combined', operator: 'OR', conditions: [
        { filterType: 'text', type: 'equals', filter: 'a' }, { filterType: 'text', type: 'equals', filter: 'b' },
      ] }, 'b'),
    ).toBe(true);
    expect(describeFilter('Qty', { filterType: 'number', type: 'greaterThan', filter: 5 })).toBe('Qty > 5');
  });
});

describe('themes', () => {
  it.each(Object.keys(THEMES))('%s meets WCAG AA for drawn token pairs', (name) => {
    expect(auditThemeContrast(THEMES[name])).toEqual([]);
  });
  it('applies theme as CSS custom properties on the root', () => {
    make({ theme: 'dark' });
    expect(grid.eRoot.style.getPropertyValue('--agr-header-bg')).toBe(THEMES.dark.headerBg);
    grid.setTheme('high-contrast');
    expect(grid.eRoot.style.getPropertyValue('--agr-header-fg')).toBe('#ffff00');
    expect(grid.eRoot.dataset.agrTheme).toBe('high-contrast');
  });
});

describe('grid basics', () => {
  it('renders rows and ARIA grid semantics', () => {
    make();
    expect(grid.getDisplayedRowCount()).toBe(5);
    expect(grid.eViewport.getAttribute('role')).toBe('grid');
    expect(grid.eViewport.getAttribute('aria-multiselectable')).toBe('true');
    expect(host.querySelectorAll('.agr-row').length).toBe(5);
    expect(host.querySelectorAll('[role="columnheader"]').length).toBe(7);
    const qtyCell = host.querySelector('.agr-row[data-row-id="T1"] .agr-cell[data-col-id="notional"]');
    expect(qtyCell?.textContent).toBe('200');
  });

  it('sorts, multi-sorts and reports sort model', () => {
    make();
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    expect(ids(grid)).toEqual(['T3', 'T1', 'T5', 'T2', 'T4']);
    grid.setSortModel([{ colId: 'desk', sort: 'asc' }, { colId: 'qty', sort: 'asc' }]);
    expect(ids(grid)).toEqual(['T4', 'T1', 'T3', 'T2', 'T5']);
    expect(host.querySelector('[data-col-id="desk"].agr-header-cell')?.getAttribute('aria-sort')).toBe('ascending');
    grid.setSortModel([]);
    expect(ids(grid)).toEqual(['T1', 'T2', 'T3', 'T4', 'T5']);
  });

  it('header click cycles sort', () => {
    make();
    const header = host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="price"]')!;
    header.click();
    expect(grid.getSortModel()).toEqual([{ colId: 'price', sort: 'asc' }]);
    host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="price"]')!.click();
    expect(grid.getSortModel()).toEqual([{ colId: 'price', sort: 'desc' }]);
    host.querySelector<HTMLElement>('.agr-header-cell[data-col-id="price"]')!.click();
    expect(grid.getSortModel()).toEqual([]);
  });

  it('quick filter, column filters, external filter and filter hooks combine', () => {
    let ext = false;
    make({ isExternalFilterPresent: () => ext, doesExternalFilterPass: (n) => n.data!.ccy !== 'EUR' });
    grid.setQuickFilter('fx');
    expect(ids(grid)).toEqual(['T1', 'T3']);
    ext = true;
    grid.onFilterChanged();
    expect(ids(grid)).toEqual(['T1']);
    grid.setQuickFilter('');
    ext = false;
    grid.setFilterModel({ qty: { filterType: 'number', type: 'greaterThan', filter: 60 } });
    expect(ids(grid)).toEqual(['T1', 'T3', 'T5']);
    grid.addFilterHook('only-gbp', (n) => n.data!.ccy === 'GBP');
    expect(ids(grid)).toEqual(['T1', 'T5']);
    grid.addFilterHook('only-gbp', null);
    grid.setFilterModel({ desk: { filterType: 'set', values: ['Rates'] } });
    expect(ids(grid)).toEqual(['T2', 'T5']);
    expect(grid.isAnyFilterPresent()).toBe(true);
  });

  it('shows an empty state with a clear-filters action', () => {
    make();
    grid.setQuickFilter('zzz-no-match');
    const overlay = host.querySelector<HTMLElement>('.agr-overlay')!;
    expect(overlay.hidden).toBe(false);
    expect(overlay.textContent).toContain('No rows match');
    overlay.querySelector<HTMLButtonElement>('button')!.click();
    expect(grid.getDisplayedRowCount()).toBe(5);
  });

  it('groups rows with aggregation and expand/collapse', () => {
    make({ groupDefaultExpanded: 0 });
    grid.setRowGroupColumns(['desk']);
    expect(grid.getDisplayedRowCount()).toBe(3);
    const fx = grid.getDisplayedRowAtIndex(0)!;
    expect(fx.group).toBe(true);
    expect(fx.key).toBe('FX');
    expect(fx.aggData!.qty).toBe(400);
    expect(fx.aggData!.notional).toBe(500);
    grid.setRowNodeExpanded(fx, true);
    expect(grid.getDisplayedRowCount()).toBe(5);
    expect(grid.eViewport.getAttribute('role')).toBe('treegrid');
    grid.collapseAll();
    expect(grid.getDisplayedRowCount()).toBe(3);
    grid.expandAll();
    expect(grid.getDisplayedRowCount()).toBe(8);
  });

  it('builds tree data from paths and keeps ancestors of matches', () => {
    interface P { path: string[]; name: string; salary: number }
    const data: P[] = [
      { path: ['CEO'], name: 'Ada', salary: 300 },
      { path: ['CEO', 'CTO'], name: 'Bo', salary: 200 },
      { path: ['CEO', 'CTO', 'Eng1'], name: 'Cy', salary: 100 },
      { path: ['CEO', 'CFO'], name: 'Di', salary: 180 },
    ];
    const g = createGrid<P>(host, {
      treeData: true, getDataPath: (d) => d.path, groupDefaultExpanded: -1,
      columnDefs: [{ field: 'name' }, { field: 'salary', aggFunc: 'sum' }], rowData: data,
    });
    expect(g.getDisplayedRowCount()).toBe(4);
    const root = g.getDisplayedRowAtIndex(0)!;
    expect(root.childCount).toBe(3);
    expect(root.aggData!.salary).toBe(480);
    g.setQuickFilter('cy');
    expect(g.getDisplayedRowCount()).toBe(3); // CEO > CTO > Eng1
    g.destroy();
  });

  it('selection: click, ctrl, shift-range, select all, single mode', () => {
    make();
    grid.setGridOption('enableClickSelection', true); // this grid has checkboxes; opt in to click selection too
    const row = (id: string) => host.querySelector<HTMLElement>(`.agr-row[data-row-id="${id}"] .agr-cell[data-col-id="ccy"]`)!;
    row('T1').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T1']);
    row('T3').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T1', 'T2', 'T3']);
    row('T2').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T1', 'T3']);
    grid.selectAll();
    expect(grid.getSelectedNodes().length).toBe(5);
    grid.deselectAll();
    grid.setGridOption('rowSelection', 'single');
    grid.setNodesSelected({ nodes: [grid.getRowNode('T1')!, grid.getRowNode('T2')!], newValue: true });
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T1']);
  });

  it('edits with validation, undo/redo and events', () => {
    make();
    const changed = vi.fn();
    const rejected = vi.fn();
    grid.addEventListener('cellValueChanged', changed);
    grid.addEventListener('cellEditRejected', rejected);
    const n = grid.getRowNode('T1')!;
    expect(grid.setCellValue(n, 'qty', '1,250', 'edit')).toBe(true);
    expect(n.data!.qty).toBe(1250);
    expect(grid.getCellValue(n, 'notional')).toBe(2500);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(grid.setCellValue(n, 'qty', -5, 'edit')).toBe(false);
    expect(rejected).toHaveBeenCalled();
    expect(n.data!.qty).toBe(1250);
    expect(grid.setCellValue(n, 'qty', 'abc', 'edit')).toBe(false);
    grid.undoCellEditing();
    expect(n.data!.qty).toBe(100);
    grid.redoCellEditing();
    expect(n.data!.qty).toBe(1250);
    expect(grid.getAuditLog().map((a) => a.action)).toEqual(['edit', 'undo', 'redo']);
  });

  it('cell editor commits on Enter and cancels on Escape', () => {
    make();
    grid.startEditingCell({ rowIndex: 0, colKey: 'price' });
    let input = host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    expect(input).toBeTruthy();
    input.value = '7.5';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getRowNode('T1')!.data!.price).toBe(7.5);
    // as in AG Grid the focus stays on the edited cell (enterNavigatesVerticallyAfterEdit moves it down)
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 0, colId: 'price' });
    grid.startEditingCell({ rowIndex: 1, colKey: 'price' });
    input = host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    input.value = '999';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(grid.getRowNode('T2')!.data!.price).toBe(10);
  });

  it('keeps an invalid editor open and shows the message', () => {
    make();
    grid.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    const input = host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    input.value = '-3';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(grid.getEditingCells().length).toBe(1);
    expect(host.querySelector('.agr-cell-error')?.textContent).toBe('Must be positive');
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('batch editing holds pending edits until commit', () => {
    make({ batchEditing: true });
    const n = grid.getRowNode('T2')!;
    grid.setCellValue(n, 'price', 20, 'edit');
    expect(n.data!.price).toBe(10);
    expect(grid.getCellValue(n, 'price')).toBe(20);
    expect(grid.getPendingEdits()).toEqual([{ rowId: 'T2', colId: 'price', value: 20 }]);
    expect(host.querySelector('.agr-row[data-row-id="T2"] .agr-cell-pending')).toBeTruthy();
    expect(grid.commitPendingEdits()).toBe(1);
    expect(n.data!.price).toBe(20);
    grid.setCellValue(n, 'price', 30, 'edit');
    expect(grid.cancelPendingEdits()).toBe(1);
    expect(grid.getCellValue(n, 'price')).toBe(20);
  });

  it('applies sync and async transactions', async () => {
    make();
    const res = grid.applyTransaction({
      add: [{ id: 'T6', desk: 'FX', ccy: 'JPY', qty: 1, price: 1, date: '2026-05-01' }],
      update: [{ ...rows()[0], qty: 999 }],
      remove: [{ id: 'T2' }],
    });
    expect(res.add.length).toBe(1);
    expect(res.update.length).toBe(1);
    expect(res.remove.length).toBe(1);
    expect(ids(grid)).toEqual(['T1', 'T3', 'T4', 'T5', 'T6']);
    expect(grid.getRowNode('T1')!.data!.qty).toBe(999);
    const done = new Promise((r) => grid.applyTransactionAsync({ remove: [{ id: 'T6' }] }, r));
    grid.applyTransactionAsync({ remove: [{ id: 'T5' }] });
    await done;
    expect(ids(grid)).toEqual(['T1', 'T3', 'T4']);
  });

  it('gets and restores column state and grid state', () => {
    make();
    grid.setColumnWidths([{ key: 'ccy', newWidth: 222 }]);
    grid.setColumnsPinned(['id'], 'left');
    grid.setColumnsVisible(['date'], false);
    grid.moveColumns(['price'], 0);
    grid.setSortModel([{ colId: 'qty', sort: 'asc' }]);
    grid.setFilterModel({ ccy: { filterType: 'text', type: 'equals', filter: 'GBP' } });
    grid.setNodesSelected({ nodes: [grid.getRowNode('T5')!], newValue: true });
    const state = JSON.parse(JSON.stringify(grid.getState()));
    grid.resetColumnState();
    grid.setFilterModel(null);
    grid.deselectAll();
    expect(grid.getColumn('ccy')!.actualWidth).not.toBe(222);
    grid.setState(state);
    expect(grid.getColumn('ccy')!.actualWidth).toBe(222);
    expect(grid.getColumn('id')!.pinned).toBe('left');
    expect(grid.getColumn('date')!.visible).toBe(false);
    expect(grid.getColumns()[0].colId).toBe('price');
    expect(ids(grid)).toEqual(['T5', 'T1']);
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T5']);
  });

  it('paginates', () => {
    make({ pagination: true, paginationPageSize: 2 });
    expect(grid.paginationGetTotalPages()).toBe(3);
    expect(ids(grid)).toEqual(['T1', 'T2']);
    grid.paginationGoToNextPage();
    expect(ids(grid)).toEqual(['T3', 'T4']);
    grid.paginationGoToLastPage();
    expect(ids(grid)).toEqual(['T5']);
    expect(host.querySelector('.agr-paging-page')!.getAttribute('title')).toBe('Page 3 of 3');
    expect(host.querySelector<HTMLInputElement>('.agr-paging-input')!.value).toBe('3');
  });

  it('exports CSV (with injection guard), JSON and XML', () => {
    make();
    grid.applyTransaction({ update: [{ ...rows()[0], ccy: '=HYPERLINK("x")' }] });
    const csv = grid.getDataAsCsv({ columnKeys: ['id', 'ccy', 'qty'] });
    // AG Grid quotes every value (suppressQuotes turns it off)
    expect(csv.split('\r\n')[0]).toBe('"Id","Ccy","Qty"');
    expect(csv).toContain(`"T1","'=HYPERLINK(""x"")","100"`);
    expect(grid.getDataAsCsv({ columnKeys: ['id', 'qty'], suppressQuotes: true }).split('\r\n')[1]).toBe('T1,100');
    expect(csvEscape('-12.5')).toBe('-12.5');
    const json = JSON.parse(grid.getDataAsJson());
    expect(json[1]).toMatchObject({ id: 'T2', qty: 50, notional: 500 });
    const xml = grid.getDataAsXml();
    expect(xml).toContain('<ccy>=HYPERLINK(&quot;x&quot;)</ccy>');
  });

  it('pastes TSV into editable cells as a single undo step', () => {
    make();
    grid.setFocusedCell(0, 'qty');
    expect(grid.pasteFromText('11\t12\n21\t22')).toBe(4);
    expect(grid.getRowNode('T1')!.data!.price).toBe(12);
    expect(grid.getRowNode('T2')!.data!.qty).toBe(21);
    grid.undoCellEditing();
    expect(grid.getRowNode('T1')!.data!.qty).toBe(100);
    expect(grid.getRowNode('T2')!.data!.price).toBe(10);
  });

  it('keyboard navigation moves the focused cell and sets aria-activedescendant', () => {
    make();
    grid.setFocusedCell(0, 'id');
    const key = (k: string, extra: KeyboardEventInit = {}) => grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra }));
    key('ArrowDown');
    key('ArrowRight');
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 1, colId: 'desk' });
    expect(grid.eViewport.getAttribute('aria-activedescendant')).toContain('-r1-desk');
    key('End', { ctrlKey: true });
    expect(grid.getFocusedCell()).toEqual({ rowIndex: 4, colId: 'date' });
    key(' ');
    expect(grid.getSelectedRows().map((r) => r.id)).toEqual(['T5']);
  });
});

describe('row dragging', () => {
  it('moves rows with managed drag and keeps data order in sync', () => {
    make();
    const n = grid.getRowNode('T1')!;
    grid.rowDrag.moveNodes([n], 3, 0);
    expect(ids(grid)).toEqual(['T2', 'T3', 'T1', 'T4', 'T5']);
    expect(grid.getRowData().map((r) => r.id)).toEqual(['T2', 'T3', 'T1', 'T4', 'T5']);
  });

  it('blocks reordering while sorted/filtered/grouped and explains why', () => {
    make();
    expect(grid.rowDrag.blockedReason()).toBeNull();
    grid.setSortModel([{ colId: 'qty', sort: 'asc' }]);
    expect(grid.rowDrag.blockedReason()).toMatch(/sorting/);
    grid.setSortModel([]);
    grid.setQuickFilter('fx');
    expect(grid.rowDrag.blockedReason()).toMatch(/filters/);
  });

  it('supports keyboard reordering with Alt+Shift+Arrow', () => {
    make();
    const onEnd = vi.fn();
    grid.addEventListener('rowDragEnd', onEnd);
    grid.setFocusedCell(1, 'ccy');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', altKey: true, shiftKey: true, bubbles: true }));
    expect(ids(grid)).toEqual(['T2', 'T1', 'T3', 'T4', 'T5']);
    expect(grid.getFocusedCell()!.rowIndex).toBe(0);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('pointer drag shows an opaque ghost with identifying text and a labelled drop indicator, then cleans up', () => {
    make();
    const handle = host.querySelector<HTMLElement>('.agr-row[data-row-id="T1"] .agr-row-drag-handle')!;
    expect(handle).toBeTruthy();
    handle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10, pointerId: 1 }));
    document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 12, clientY: 80, pointerId: 1 }));
    const ghost = host.querySelector<HTMLElement>('.agr-drag-ghost')!;
    expect(ghost).toBeTruthy();
    expect(ghost.textContent).toContain('T1');
    expect(ghost.textContent).toContain('Desk');
    expect(ghost.style.opacity).not.toBe('0.5');
    expect(host.querySelector('.agr-drop-indicator .agr-drop-label')!.textContent).toMatch(/Drop|position/);
    expect(host.querySelector('.agr-row[data-row-id="T1"]')!.classList.contains('agr-row-drag-source')).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(host.querySelector('.agr-drag-ghost')).toBeNull();
    expect(host.querySelector('.agr-drop-indicator')).toBeNull();
    expect(ids(grid)).toEqual(['T1', 'T2', 'T3', 'T4', 'T5']);
  });
});

describe('bulk update', () => {
  it('updates the selected rows in one undo step and reports rejections', () => {
    make();
    const seen: string[] = [];
    grid.addEventListener('cellValueChanged', (e) => seen.push(`${e.node!.id}:${String(e.newValue)}`));
    grid.setNodesSelected({ nodes: ['T1', 'T2', 'T3'].map((id) => grid.getRowNode(id)!), newValue: true });
    const r = grid.bulkUpdate({ colId: 'qty', value: ({ oldValue }) => (oldValue as number) - 60 });
    // T1 100→40, T2 50→-10 (validator: must be positive), T3 300→240
    expect(r).toMatchObject({ updated: 2, unchanged: 0, skipped: 0 });
    expect(r.rejected).toEqual([{ rowId: 'T2', message: 'Must be positive' }]);
    expect(grid.getRowNode('T1')!.data!.qty).toBe(40);
    expect(grid.getRowNode('T3')!.data!.qty).toBe(240);
    expect(seen.sort()).toEqual(['T1:40', 'T3:240']);
    expect(grid.getCurrentUndoSize()).toBe(1);
    grid.undoCellEditing();
    expect(grid.getRowNode('T1')!.data!.qty).toBe(100);
    expect(grid.getRowNode('T3')!.data!.qty).toBe(300);
  });

  it('skips cells that are not editable and keeps changes pending with batchEditing', () => {
    make({ batchEditing: true });
    const nodes = ['T1', 'T2'].map((id) => grid.getRowNode(id)!);
    expect(grid.bulkUpdate({ colId: 'desk', value: 'Ops', nodes })).toMatchObject({ updated: 0, skipped: 2 });
    const r = grid.bulkUpdate({ colId: 'price', value: '7', nodes });
    expect(r.updated).toBe(2);
    expect(grid.getRowNode('T1')!.data!.price).toBe(2); // not written yet
    expect(grid.getPendingEdits().map((p) => p.value)).toEqual([7, 7]);
    grid.commitPendingEdits();
    expect(grid.getRowNode('T2')!.data!.price).toBe(7);
  });
});

describe('infinite row model', () => {
  it('loads blocks lazily and reports failures', async () => {
    const all = Array.from({ length: 250 }, (_, i) => ({ id: `R${i}`, desk: 'FX', ccy: 'GBP', qty: i, price: 1, date: '2026-01-01' }));
    let fail = false;
    const getRows = vi.fn((p: any) => {
      setTimeout(() => (fail ? p.failCallback(new Error('boom')) : p.successCallback(all.slice(p.startRow, p.endRow), all.length)), 0);
    });
    make({ rowData: undefined, rowModelType: 'infinite', cacheBlockSize: 100, datasource: { getRows } });
    expect(host.querySelector('.agr-row-loading')).toBeTruthy();
    await vi.waitFor(() => expect(grid.getDisplayedRowCount()).toBe(250));
    expect(grid.getDisplayedRowAtIndex(5)!.data!.id).toBe('R5');
    fail = true;
    grid.purgeInfiniteCache();
    await vi.waitFor(() => expect(host.querySelector('.agr-overlay')!.textContent).toContain('boom'));
  });
});

describe('modules & lifecycle', () => {
  it('installs registered modules and disposes them on destroy', () => {
    const dispose = vi.fn();
    ModuleRegistry.register({ name: 'test', install: (g) => {
      g.hooks.statusBarItems.add(() => [{ label: 'X', value: '1' }]);
      return dispose;
    } });
    make({ statusBar: true });
    expect(host.querySelector('.agr-status-bar')!.textContent).toContain('X: 1');
    grid.destroy();
    expect(dispose).toHaveBeenCalled();
  });

  it('cleans up DOM, listeners, renderers and timers on destroy', () => {
    const destroyed = vi.fn();
    make({
      columnDefs: [{ field: 'id', cellRenderer: () => ({ element: document.createElement('b'), destroy: destroyed }) }],
      enableCellChangeFlash: true,
    });
    grid.addEventListener('modelUpdated', () => {});
    grid.applyTransaction({ update: [{ ...rows()[0], qty: 5 }] });
    grid.destroy();
    expect(host.children.length).toBe(0);
    expect(grid.listenerCount()).toBe(0);
    expect(destroyed).toHaveBeenCalled();
    expect(() => grid.destroy()).not.toThrow();
  });

  it('dependency check on module registration', () => {
    expect(() => ModuleRegistry.register({ name: 'b', dependsOn: ['a'], install: () => {} })).toThrow(/requires "a"/);
  });
});

describe('performance', () => {
  it('sorts and filters 100k rows quickly and renders only a window', () => {
    const big: Trade[] = Array.from({ length: 100_000 }, (_, i) => ({
      id: `B${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], ccy: 'GBP', qty: (i * 7919) % 100_000, price: i % 97, date: '2026-01-01',
    }));
    const t0 = performance.now();
    make({ rowData: big });
    grid.setSortModel([{ colId: 'qty', sort: 'desc' }]);
    grid.setFilterModel({ desk: { filterType: 'set', values: ['FX'] } });
    const ms = performance.now() - t0;
    expect(grid.getDisplayedRowCount()).toBe(33_334);
    expect(host.querySelectorAll('.agr-row').length).toBeLessThan(80);
    expect(ms).toBeLessThan(4000);
  });
});
