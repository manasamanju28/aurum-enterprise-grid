import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise, parseAdvancedFilter, normalizeAdvancedFilterModel } from '../src/index';

interface R { id: string; region: string; desk: string; pnl: number; live: boolean; note?: string; path?: string[] }
const data: R[] = [
  { id: '1', region: 'EMEA', desk: 'FX', pnl: 100, live: true, note: 'alpha' },
  { id: '2', region: 'EMEA', desk: 'Rates', pnl: -40, live: false, note: 'beta' },
  { id: '3', region: 'APAC', desk: 'FX', pnl: 70, live: true, note: 'gamma' },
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
  document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
});
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, {
    columnDefs: [{ field: 'region', filter: true }, { field: 'desk', filter: true }, { field: 'pnl', filter: 'number' }, { field: 'live', filter: true }, { field: 'note', hide: true, filter: true }],
    rowData: data.map((r) => ({ ...r })),
    getRowId: ({ data: d }) => d.id,
    ...o,
  }));
const shown = () => {
  const out: string[] = [];
  grid.forEachNodeAfterFilterAndSort((n) => n.data && out.push(n.data.id));
  return out;
};

describe('advanced filter expressions', () => {
  it('parses AG-style text with AND before OR, brackets and quotes', () => {
    const ids: Record<string, string> = { region: 'region', 'p&l': 'pnl', desk: 'desk' };
    const m = parseAdvancedFilter('[Region] = "EMEA" AND ([P&L] >= 50 OR [Desk] begins with \'Ra\')', (n) => ids[n.toLowerCase()], (c) => c === 'pnl');
    expect(m).toEqual({ type: 'join', op: 'AND', conditions: [
      { type: 'condition', colId: 'region', op: 'equals', value: 'EMEA' },
      { type: 'join', op: 'OR', conditions: [
        { type: 'condition', colId: 'pnl', op: 'greaterThanOrEqual', value: 50 },
        { type: 'condition', colId: 'desk', op: 'startsWith', value: 'Ra' },
      ] },
    ] });
    expect(() => parseAdvancedFilter('[Nope] = 1', () => undefined)).toThrow(/Unknown column/);
    expect(parseAdvancedFilter('   ', () => 'x')).toBeNull();
  });
  it('accepts AG Grid models', () => {
    expect(normalizeAdvancedFilterModel({ filterType: 'join', type: 'OR', conditions: [
      { filterType: 'number', colId: 'pnl', type: 'greaterThan', filter: 50 },
      { filterType: 'boolean', colId: 'live', type: 'false' },
    ] })).toEqual({ type: 'join', op: 'OR', conditions: [
      { type: 'condition', colId: 'pnl', op: 'greaterThan', value: 50 },
      { type: 'condition', colId: 'live', op: 'false' },
    ] });
    make();
    grid.setAdvancedFilterModel({ filterType: 'boolean', colId: 'live', type: 'true' });
    expect(shown()).toEqual(['1', '3']);
  });
});

describe('enableAdvancedFilter', () => {
  it('shows a bar; typing an expression and Enter applies it; column filters turn off', () => {
    make({ enableAdvancedFilter: true });
    const input = host.querySelector<HTMLInputElement>('.agr-adv-bar-input')!;
    expect(input).toBeTruthy();
    expect(grid.getColumn('pnl')!.isFilterAllowed()).toBe(false);
    grid.setFilterModel({ pnl: { filterType: 'number', type: 'lessThan', filter: 0 } });
    expect(shown()).toEqual(['1', '2', '3']);
    input.value = '[Pnl] > 50';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(shown()).toEqual(['1', '3']);
    input.value = '[Missing] > 1';
    host.querySelector<HTMLButtonElement>('.agr-adv-bar button[data-action="apply"]')!.click();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(shown()).toEqual(['1', '3']);
  });
  it('advancedFilterParent, advancedFilterParams and the builder', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const events: Array<{ visible: boolean; source: string }> = [];
    make({
      enableAdvancedFilter: true,
      advancedFilterParent: parent,
      advancedFilterParams: { buttons: ['apply', 'reset'], suppressBuilderButton: true },
      advancedFilterBuilderParams: { minWidth: 640, showMoveButtons: true },
      onAdvancedFilterBuilderVisibleChanged: (e) => events.push({ visible: (e as never as { visible: boolean }).visible, source: (e as never as { source: string }).source }),
    });
    expect(parent.querySelector('.agr-adv-bar')).toBeTruthy();
    expect(host.querySelector('.agr-adv-bar')).toBeNull();
    expect(parent.querySelector('.agr-adv-builder-btn')).toBeNull();
    expect(parent.querySelector('button[data-action="reset"]')).toBeTruthy();
    grid.showAdvancedFilterBuilder();
    expect(document.querySelector<HTMLElement>('.agr-adv-builder')!.style.minWidth).toBe('640px');
    expect(document.querySelector('.agr-adv-move-up')).toBeTruthy();
    // hidden columns are left out unless includeHiddenColumnsInAdvancedFilter
    const opts = [...document.querySelectorAll<HTMLOptionElement>('.agr-adv-row select:first-child option')].map((o) => o.value);
    expect(opts).not.toContain('note');
    expect(document.querySelector('.agr-adv-actions button[data-action="cancel"]')).toBeTruthy();
    grid.hideAdvancedFilterBuilder();
    expect(document.querySelector('.agr-adv-builder')).toBeNull();
    expect(events).toEqual([{ visible: true, source: 'api' }, { visible: false, source: 'ui' }]);
    parent.remove();
  });
  it('includeHiddenColumnsInAdvancedFilter offers hidden columns', () => {
    make({ enableAdvancedFilter: true, includeHiddenColumnsInAdvancedFilter: true });
    grid.showAdvancedFilterBuilder();
    const opts = [...document.querySelectorAll<HTMLOptionElement>('.agr-adv-row select:first-child option')].map((o) => o.value);
    expect(opts).toContain('note');
  });
});

describe('set filter by default', () => {
  it('filter: true is the set filter; suppressSetFilterByDefault uses the type default', () => {
    make();
    grid.openFilterPopup('region');
    expect(document.querySelector('.agr-set-list')).toBeTruthy();
    expect(document.querySelector('.agr-filter-rules')).toBeNull();
    grid.destroy();
    document.querySelectorAll('.agr-popup').forEach((p) => p.remove());
    make({ suppressSetFilterByDefault: true });
    grid.openFilterPopup('region');
    expect(document.querySelector('.agr-filter-rules')).toBeTruthy();
  });
});

describe('excludeChildrenWhenTreeDataFiltering', () => {
  const tree: R[] = [
    { id: 'a', region: 'EMEA', desk: 'Top', pnl: 1, live: true, path: ['Top'] },
    { id: 'b', region: 'EMEA', desk: 'Child', pnl: 2, live: true, path: ['Top', 'Child'] },
  ];
  it('a matching parent keeps its children by default, not with the flag', () => {
    make({ treeData: true, getDataPath: (d) => d.path!, rowData: tree, columnDefs: [{ field: 'desk', filter: 'text' }], groupDefaultExpanded: -1 });
    grid.setFilterModel({ desk: { filterType: 'text', type: 'equals', filter: 'Top' } });
    expect(shown()).toEqual(['a', 'b']);
    grid.setGridOption('excludeChildrenWhenTreeDataFiltering', true);
    expect(shown()).toEqual(['a']);
  });
});
