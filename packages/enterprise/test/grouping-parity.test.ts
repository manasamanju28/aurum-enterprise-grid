import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions, type RowNode } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; region: string | null; desk: string; pnl: number; name?: string; parent?: string | null; kids?: R[] }
const data: R[] = [
  { id: '1', region: 'EMEA', desk: 'FX', pnl: 100 },
  { id: '2', region: 'EMEA', desk: 'Rates', pnl: -40 },
  { id: '3', region: 'APAC', desk: 'FX', pnl: 70 },
  { id: '4', region: 'Americas', desk: 'FX', pnl: 30 },
  { id: '5', region: null, desk: 'Rates', pnl: 5 },
];
let host: HTMLDivElement;
let grid: Grid<R>;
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
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk' }, { field: 'pnl', aggFunc: 'sum', filter: 'number' }],
    rowData: data.map((r) => ({ ...r })),
    getRowId: ({ data: d }) => d.id,
    ...o,
  }));
const rowsShown = () => {
  const out: string[] = [];
  for (let i = 0; i < grid.getDisplayedRowCount(); i++) {
    const n = grid.getDisplayedRowAtIndex(i)!;
    out.push(n.group && n.data === undefined ? `G:${n.key}` : n.footer ? `T:${n.key}` : n.data!.id);
  }
  return out;
};

describe('group order', () => {
  it('initialGroupOrderComparator orders the groups when nothing is sorted', () => {
    make({ initialGroupOrderComparator: ({ nodeA, nodeB }) => String(nodeA.key).localeCompare(String(nodeB.key)) });
    expect(rowsShown()).toEqual(['G:(Blanks)', 'G:Americas', 'G:APAC', 'G:EMEA']);
  });
  it('groupMaintainOrder: sorting another column only sorts inside the groups', () => {
    make({ groupDefaultExpanded: -1, groupMaintainOrder: true });
    grid.setSortModel([{ colId: 'pnl', sort: 'desc' }]);
    expect(rowsShown().filter((x) => x.startsWith('G:'))).toEqual(['G:EMEA', 'G:APAC', 'G:Americas', 'G:(Blanks)']);
    expect(rowsShown().slice(0, 3)).toEqual(['G:EMEA', '1', '2']);
    grid.destroy();
    make({ groupDefaultExpanded: -1 });
    grid.setSortModel([{ colId: 'pnl', sort: 'desc' }]);
    expect(rowsShown().filter((x) => x.startsWith('G:'))[0]).toBe('G:APAC');
  });
});

describe('group shapes', () => {
  it('groupAllowUnbalanced: rows with no group value sit beside the groups', () => {
    make({ groupAllowUnbalanced: true });
    expect(rowsShown()).toEqual(['G:EMEA', 'G:APAC', 'G:Americas', '5']);
  });
  it('groupHideParentOfSingleChild shows the only child in place of its group', () => {
    make({ groupHideParentOfSingleChild: true });
    expect(rowsShown()).toEqual(['G:EMEA', '3', '4', '5']);
    grid.destroy();
    make({ groupRemoveLowestSingleChildren: true });
    expect(rowsShown()).toEqual(['G:EMEA', '3', '4', '5']);
  });
  it('showOpenedGroup: data rows show their group in the group column', () => {
    make({ groupDefaultExpanded: -1, showOpenedGroup: true });
    expect(grid.getCellValue(grid.getRowNode('3')!, 'ag-Grid-AutoColumn')).toBe('APAC');
    grid.destroy();
    make({ groupDefaultExpanded: -1 });
    expect(grid.getCellValue(grid.getRowNode('3')!, 'ag-Grid-AutoColumn') ?? null).toBeNull();
  });
});

describe('groupAggFiltering', () => {
  it('a group whose total passes keeps all its rows', () => {
    make({ groupDefaultExpanded: -1, groupAggFiltering: true });
    grid.setFilterModel({ pnl: { filterType: 'number', type: 'greaterThan', filter: 50 } });
    // EMEA (sum 60) passes as a group, so -40 stays; APAC row 3 passes; Americas (30) and (Blanks) (5) don't
    expect(rowsShown()).toEqual(['G:EMEA', '1', '2', 'G:APAC', '3']);
    grid.destroy();
    make({ groupDefaultExpanded: -1 });
    grid.setFilterModel({ pnl: { filterType: 'number', type: 'greaterThan', filter: 50 } });
    expect(rowsShown()).toEqual(['G:EMEA', '1', 'G:APAC', '3']);
  });
  it('a callback decides which groups are tested', () => {
    make({ groupDefaultExpanded: -1, groupAggFiltering: ({ node }) => node.key !== 'EMEA' });
    grid.setFilterModel({ pnl: { filterType: 'number', type: 'greaterThan', filter: 50 } });
    expect(rowsShown()).toEqual(['G:EMEA', '1', 'G:APAC', '3']);
  });
});

describe('totals', () => {
  it('an open group with a total row below shows its totals there; groupSuppressBlankHeader keeps both', () => {
    make({ groupDefaultExpanded: -1, groupTotalRow: 'bottom' });
    const cell = () => host.querySelector('.agr-row[data-row-id="group:EMEA"] .agr-cell[data-col-id="pnl"]')!.textContent;
    expect(cell()).toBe('');
    grid.setGridOption('groupSuppressBlankHeader', true);
    expect(cell()).toBe('60');
  });
  it('the grand total row hides with no rows unless alwaysShowGrandTotalRow', () => {
    make({ grandTotalRow: 'bottom', rowData: [] });
    expect(rowsShown()).toEqual([]);
    grid.setGridOption('alwaysShowGrandTotalRow', true);
    expect(grid.getDisplayedRowCount()).toBe(1);
  });
});

describe('group columns', () => {
  it('groupLockGroupColumns: locked group columns cannot be un-grouped from the UI', () => {
    make({ groupLockGroupColumns: 1, rowGroupPanelShow: 'always', columnDefs: [{ field: 'region', rowGroup: true }, { field: 'desk', rowGroup: true }, { field: 'pnl' }] });
    expect(host.querySelector('.agr-group-panel .agr-chip[data-col-id="region"] .agr-chip-remove')).toBeNull();
    expect(host.querySelector('.agr-group-panel .agr-chip[data-col-id="desk"] .agr-chip-remove')).toBeTruthy();
    grid.uiUngroup('region');
    expect(grid.getRowGroupColumns().map((c) => c.colId)).toEqual(['region', 'desk']);
    grid.uiUngroup('desk');
    expect(grid.getRowGroupColumns().map((c) => c.colId)).toEqual(['region']);
  });
  it('groupHideColumnsUntilExpanded shows a level column once a group above opens', () => {
    make({ groupDisplayType: 'multipleColumns', groupHideColumnsUntilExpanded: true, columnDefs: [{ field: 'region', rowGroup: true, hide: true }, { field: 'desk', rowGroup: true, hide: true }, { field: 'pnl' }] });
    const ids = () => grid.getAllDisplayedColumns().map((c) => c.colId);
    expect(ids()).not.toContain('ag-Grid-AutoColumn-desk');
    grid.setRowNodeExpanded(grid.getDisplayedRowAtIndex(0)!, true);
    expect(ids()).toContain('ag-Grid-AutoColumn-desk');
  });
  it('groupRowRenderer and groupRowRendererParams', () => {
    make({ groupDisplayType: 'groupRows', groupRowRenderer: (p: Record<string, unknown>) => {
      const el = document.createElement('b');
      el.className = 'my-group';
      el.textContent = `${p.value}!${p.extra}`;
      return el;
    }, groupRowRendererParams: { extra: 'x' } });
    expect(host.querySelector('.my-group')!.textContent).toBe('EMEA!x');
    grid.destroy();
    make({ groupDisplayType: 'groupRows', groupRowRendererParams: { suppressCount: true } });
    expect(host.querySelector('.agr-group-row-inner .agr-group-count')).toBeNull();
    expect(host.querySelector('.agr-group-row-inner .agr-group-label')!.textContent).toBe('EMEA');
  });
});

describe('tree data from parent ids and nested rows', () => {
  const flat: R[] = [
    { id: 'a', name: 'Root', region: null, desk: '', pnl: 1, parent: null },
    { id: 'b', name: 'Child', region: null, desk: '', pnl: 2, parent: 'a' },
    { id: 'c', name: 'Grandchild', region: null, desk: '', pnl: 3, parent: 'b' },
    { id: 'd', name: 'Other', region: null, desk: '', pnl: 4, parent: null },
  ];
  it('treeDataParentIdField builds the tree', () => {
    make({ treeData: true, treeDataParentIdField: 'parent', groupDefaultExpanded: -1, rowData: flat.map((r) => ({ ...r })), columnDefs: [{ field: 'name' }] });
    const shown: string[] = [];
    for (let i = 0; i < grid.getDisplayedRowCount(); i++) {
      const n = grid.getDisplayedRowAtIndex(i)!;
      shown.push(`${n.data!.id}@${n.level}`);
    }
    expect(shown).toEqual(['a@0', 'b@1', 'c@2', 'd@0']);
    expect(grid.getRowNode('b')!.parent!.id).toBe('a');
  });
  it('treeDataChildrenField reads nested rows', () => {
    const nested: R[] = [{ id: 'a', name: 'Root', region: null, desk: '', pnl: 1, kids: [{ id: 'b', name: 'Child', region: null, desk: '', pnl: 2, kids: [{ id: 'c', name: 'Leaf', region: null, desk: '', pnl: 3 }] }] }, { id: 'd', name: 'Other', region: null, desk: '', pnl: 4 }];
    make({ treeData: true, treeDataChildrenField: 'kids', groupDefaultExpanded: -1, rowData: nested, columnDefs: [{ field: 'name' }] });
    expect(grid.getDisplayedRowCount()).toBe(4);
    expect(grid.getRowNode('c')!.level).toBe(2);
    expect(grid.getRowNode('c')!.parent!.id).toBe('b');
  });
  it('treeDataDisplayType custom adds no tree column', () => {
    make({ treeData: true, treeDataParentIdField: 'parent', treeDataDisplayType: 'custom', rowData: flat.map((r) => ({ ...r })), columnDefs: [{ field: 'name', cellRenderer: 'agGroupCellRenderer' }] });
    expect(grid.getAllDisplayedColumns().map((c) => c.colId)).toEqual(['name']);
  });
  it('managed dragging moves rows to a new parent (parent id written to the data)', () => {
    vi.useFakeTimers();
    const H = 30;
    make({ treeData: true, treeDataParentIdField: 'parent', groupDefaultExpanded: -1, rowDragManaged: true, rowHeight: H, rowDragInsertDelay: 100, rowData: flat.map((r) => ({ ...r })), columnDefs: [{ field: 'name', rowDrag: true }] });
    const handle = host.querySelector<HTMLElement>('.agr-row[data-row-id="d"] .agr-row-drag-handle')!;
    const ev = (t: string, y: number) => new MouseEvent(t, { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: y });
    handle.dispatchEvent(ev('pointerdown', 3 * H + 5));
    document.dispatchEvent(ev('pointermove', 3 * H + 20));
    document.dispatchEvent(ev('pointermove', 0 * H + 15));
    vi.advanceTimersByTime(150);
    document.dispatchEvent(ev('pointerup', 0 * H + 15));
    expect(grid.getRowNode('d')!.data!.parent).toBe('a');
    expect(grid.getRowNode('d')!.parent!.id).toBe('a');
    vi.useRealTimers();
  });
  it('managed dragging with getDataPath + setDataPath rewrites the moved rows\' paths (and those under them)', () => {
    vi.useFakeTimers();
    const H = 30;
    interface F { id: string; path: string[] }
    const files: F[] = [
      { id: '1', path: ['docs'] }, { id: '2', path: ['docs', 'a.txt'] },
      { id: '3', path: ['src'] }, { id: '4', path: ['src', 'lib'] }, { id: '5', path: ['src', 'lib', 'x.ts'] },
    ];
    make({
      treeData: true, getDataPath: (d: F) => d.path, setDataPath: (d: F, p: string[]) => (d.path = p), groupDefaultExpanded: -1, rowDragManaged: true, rowHeight: H, rowDragInsertDelay: 100,
      rowData: files.map((f) => ({ ...f, path: [...f.path] })) as never, getRowId: ({ data }: { data: F }) => data.id, columnDefs: [{ field: 'id', rowDrag: true }],
    } as never);
    const shown = () => Array.from({ length: grid.getDisplayedRowCount() }, (_, i) => (grid.getDisplayedRowAtIndex(i)!.data as unknown as F | undefined)?.path.join('/'));
    expect(shown()).toEqual(['docs', 'docs/a.txt', 'src', 'src/lib', 'src/lib/x.ts']);
    // drag "lib" (row 3) and hold it over "docs" (row 0): it moves inside docs, with x.ts under it
    const handle = host.querySelector<HTMLElement>('.agr-row[data-row-id="4"] .agr-row-drag-handle')!;
    const ev = (t: string, y: number) => new MouseEvent(t, { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: y });
    handle.dispatchEvent(ev('pointerdown', 3 * H + 5));
    document.dispatchEvent(ev('pointermove', 3 * H + 20));
    document.dispatchEvent(ev('pointermove', 0 * H + 15));
    vi.advanceTimersByTime(150);
    document.dispatchEvent(ev('pointerup', 0 * H + 15));
    expect((grid.getRowNode('5')!.data as unknown as F).path).toEqual(['docs', 'lib', 'x.ts']);
    expect(grid.getRowNode('4')!.parent!.id).toBe('1');
    expect(shown()).toEqual(['docs', 'docs/a.txt', 'docs/lib', 'docs/lib/x.ts', 'src']);
    vi.useRealTimers();
  });
  it('without setDataPath, dragging writes a "/"-joined path string back by itself', () => {
    vi.useFakeTimers();
    const H = 30;
    interface F { id: string; file: string }
    const files: F[] = [{ id: '1', file: 'docs' }, { id: '2', file: 'docs/a.txt' }, { id: '3', file: 'src' }, { id: '4', file: 'src/lib' }, { id: '5', file: 'src/lib/x.ts' }];
    make({
      treeData: true, getDataPath: (d: F) => d.file.split('/'), groupDefaultExpanded: -1, rowDragManaged: true, rowHeight: H, rowDragInsertDelay: 100,
      rowData: files.map((f) => ({ ...f })) as never, getRowId: ({ data }: { data: F }) => data.id, columnDefs: [{ field: 'id', rowDrag: true }],
    } as never);
    const rd = (grid as unknown as { rowDrag: { blockedReason(): string | null; treeDrag(): string | null } }).rowDrag;
    expect(rd.treeDrag()).toBe('path');
    expect(rd.blockedReason()).toBeNull();
    const handle = host.querySelector<HTMLElement>('.agr-row[data-row-id="4"] .agr-row-drag-handle')!;
    const ev = (t: string, y: number) => new MouseEvent(t, { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: y });
    handle.dispatchEvent(ev('pointerdown', 3 * H + 5));
    document.dispatchEvent(ev('pointermove', 3 * H + 20));
    document.dispatchEvent(ev('pointermove', 0 * H + 15));
    vi.advanceTimersByTime(150);
    document.dispatchEvent(ev('pointerup', 0 * H + 15));
    expect((grid.getRowNode('5')!.data as unknown as F).file).toBe('docs/lib/x.ts');
    expect(grid.getRowNode('4')!.parent!.id).toBe('1');
    vi.useRealTimers();
  });
  it('a path built from several fields can\'t be written back: dragging stays off with a reason', () => {
    make({ treeData: true, getDataPath: (d: { a: string; b: string }) => [d.a, d.b], rowDragManaged: true, rowData: [{ id: '1', a: 'x', b: 'y' }] as never, columnDefs: [{ field: 'id', rowDrag: true }] } as never);
    const rd = (grid as unknown as { rowDrag: { blockedReason(): string | null } }).rowDrag;
    expect(rd.blockedReason()).toBeTruthy();
  });
});

describe('pinned rows and selection options', () => {
  it('isRowPinned pins rows at the start', () => {
    make({ isRowPinned: (n: RowNode<R>) => (n.data?.id === '3' ? 'top' : null) });
    expect(grid.getPinnedTopRowCount()).toBe(1);
    expect(grid.getPinnedTopRow(0)!.data!.id).toBe('3');
  });
  it('groupSelectsChildren: false selects only the group row (legacy rowSelection)', () => {
    make({ groupDefaultExpanded: -1, rowSelection: 'multiple', groupSelectsChildren: false });
    const g = grid.getDisplayedRowAtIndex(0)!;
    grid.setNodesSelected({ nodes: [g], newValue: true });
    expect(grid.getSelectedNodes().map((n) => n.id)).toEqual([g.id]);
  });
});

describe('sticky rows', () => {
  it('an open group sticks at the top while its rows scroll; suppressGroupRowsSticky turns it off', () => {
    const many: R[] = Array.from({ length: 60 }, (_, i) => ({ id: String(i), region: i < 50 ? 'EMEA' : 'APAC', desk: 'FX', pnl: i }));
    make({ rowData: many, groupDefaultExpanded: -1, rowHeight: 30 });
    grid.eViewport.scrollTop = 300;
    grid.renderRows(true);
    const sticky = host.querySelector('.agr-sticky-top .agr-row-sticky');
    expect(sticky?.getAttribute('data-row-id')).toBe('group:EMEA');
    grid.setGridOption('suppressGroupRowsSticky', true);
    grid.eViewport.scrollTop = 300;
    grid.renderRows(true);
    expect(host.querySelector('.agr-sticky-top')).toBeNull();
  });
});

describe('applyQuickFilterBeforePivotOrAgg', () => {
  it('in pivot mode the quick filter matches the aggregated results unless the option is set', () => {
    make({ pivotMode: true, quickFilterText: '60' });
    expect(rowsShown()).toEqual(['G:EMEA']);
    grid.setGridOption('applyQuickFilterBeforePivotOrAgg', true);
    expect(rowsShown()).toEqual([]);
  });
});
