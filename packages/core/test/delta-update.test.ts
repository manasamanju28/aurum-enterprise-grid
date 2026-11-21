// The fast path for update-only transactions (re-filter and re-place only the changed rows) must give
// exactly the order and rows that a full refresh gives, for every sort and filter combination.
import { describe, it, expect } from 'vitest';
import { createGrid, type ColDef, type GridOptions } from '../src/index';

interface Row { id: number; desk: string; price: number; qty: number | null; name: string }
const DESKS = ['Rates', 'FX', 'Credit', 'équities', 'Equities'];
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const row = (id: number): Row => ({ id, desk: DESKS[Math.floor(rnd() * 5)], price: Math.floor(rnd() * 50), qty: rnd() < 0.1 ? null : Math.floor(rnd() * 20) - 10, name: `n${Math.floor(rnd() * 30)}` });

function pair(extra: Partial<GridOptions<Row>>) {
  const data = Array.from({ length: 600 }, (_, i) => row(i));
  const cols: ColDef<Row>[] = [{ field: 'id' }, { field: 'desk', filter: true }, { field: 'price', filter: 'agNumberColumnFilter' }, { field: 'qty' }, { field: 'name' }];
  const make = () => {
    const el = document.createElement('div');
    el.style.height = '300px';
    document.body.append(el);
    return createGrid<Row>(el, { rowData: data.map((d) => ({ ...d })), columnDefs: cols, getRowId: ({ data: d }) => String(d.id), ...extra });
  };
  return [make(), make()] as const;
}
const order = (g: ReturnType<typeof pair>[0]) => {
  const out: string[] = [];
  for (let i = 0; i < g.getDisplayedRowCount(); i++) out.push(g.getDisplayedRowAtIndex(i)!.id);
  return out.join(',');
};

const CASES: Array<[string, Partial<GridOptions<Row>>, (g: ReturnType<typeof pair>[0]) => void]> = [
  ['no sort, no filter', {}, () => {}],
  ['aggFunc columns without grouping', { columnDefs: [{ field: 'id' }, { field: 'desk' }, { field: 'price', aggFunc: 'sum' }, { field: 'qty', aggFunc: 'avg' }, { field: 'name' }] }, (g) => g.applyColumnState({ state: [{ colId: 'price', sort: 'asc' }] })],
  ['total footer (full pass)', { groupIncludeTotalFooter: true, columnDefs: [{ field: 'id' }, { field: 'desk' }, { field: 'price', aggFunc: 'sum' }, { field: 'qty' }, { field: 'name' }] } as never, () => {}],
  ['sort price desc', {}, (g) => g.applyColumnState({ state: [{ colId: 'price', sort: 'desc' }] })],
  ['multi-sort desk asc, qty desc (nulls)', {}, (g) => g.applyColumnState({ state: [{ colId: 'desk', sort: 'asc', sortIndex: 0 }, { colId: 'qty', sort: 'desc', sortIndex: 1 }] })],
  ['absolute sort', {}, (g) => { g.getColumn('qty')!.colDef.sortAbsolute = true; g.applyColumnState({ state: [{ colId: 'qty', sort: 'asc' }] }); }],
  ['accented sort', { accentedSort: true }, (g) => g.applyColumnState({ state: [{ colId: 'desk', sort: 'asc' }] })],
  ['custom comparator', {}, (g) => { g.getColumn('name')!.colDef.comparator = (a: unknown, b: unknown) => String(b).localeCompare(String(a)); g.applyColumnState({ state: [{ colId: 'name', sort: 'asc' }] }); }],
  ['quick filter + sort', {}, (g) => { g.setGridOption('quickFilterText', 'n1'); g.applyColumnState({ state: [{ colId: 'price', sort: 'asc' }] }); }],
  ['column filter', {}, (g) => g.setFilterModel({ price: { filterType: 'number', type: 'greaterThan', filter: 25 } })],
  ['external filter + sort', { isExternalFilterPresent: () => true, doesExternalFilterPass: (n) => (n.data!.qty ?? 0) > 0 }, (g) => g.applyColumnState({ state: [{ colId: 'qty', sort: 'desc' }] })],
];

describe('update-only transactions: fast path equals full refresh', () => {
  for (const [label, extra, setup] of CASES) {
    it(label, () => {
      const [fast, full] = pair(extra);
      setup(fast);
      setup(full);
      expect(order(fast)).toBe(order(full));
      for (let round = 0; round < 80; round++) {
        const n = 1 + Math.floor(rnd() * 12);
        let upd = Array.from({ length: n }, () => ({ ...row(Math.floor(rnd() * 600)) }));
        if (round % 3 === 0 && fast.getDisplayedRowCount() > n) {
          // a run of neighbouring rows, some changed only slightly so they may stay put
          const start = Math.floor(rnd() * (fast.getDisplayedRowCount() - n));
          upd = Array.from({ length: n }, (_, k) => {
            const d = fast.getDisplayedRowAtIndex(start + k)!.data as Row;
            return rnd() < 0.5 ? { ...d, name: d.name } : { ...row(d.id) };
          });
        }
        fast.applyTransaction({ update: upd });
        full.applyTransaction({ update: upd.map((u) => ({ ...u })) });
        full.refreshClientSideRowModel('everything'); // the reference: everything again from scratch
        expect(order(fast), `${label}, round ${round}`).toBe(order(full));
        expect(fast.getDisplayedRowCount()).toBe(full.getDisplayedRowCount());
        for (let i = 0; i < fast.getDisplayedRowCount(); i += 37) expect(fast.getDisplayedRowAtIndex(i)!.rowIndex).toBe(i);
      }
      fast.destroy();
      full.destroy();
    }, 60_000);
  }

  it('falls back to the full pass when grouping is on, and stays correct', () => {
    const [fast, full] = pair({ columnDefs: [{ field: 'desk', rowGroup: true, hide: true }, { field: 'price', aggFunc: 'sum' }, { field: 'id' }], groupDefaultExpanded: -1 } as never);
    for (let round = 0; round < 10; round++) {
      const upd = Array.from({ length: 5 }, () => ({ ...row(Math.floor(rnd() * 600)) }));
      fast.applyTransaction({ update: upd });
      full.applyTransaction({ update: upd.map((u) => ({ ...u })) });
      full.refreshClientSideRowModel('everything');
      expect(order(fast)).toBe(order(full));
    }
  });

  it('an updated row that now fails the filter leaves, and one that passes again comes back in order', () => {
    const [g] = pair({});
    g.setFilterModel({ price: { filterType: 'number', type: 'greaterThan', filter: 25 } });
    g.applyColumnState({ state: [{ colId: 'price', sort: 'asc' }] });
    const before = g.getDisplayedRowCount();
    const first = g.getDisplayedRowAtIndex(0)!;
    g.applyTransaction({ update: [{ ...(first.data as Row), price: 0 }] });
    expect(g.getDisplayedRowCount()).toBe(before - 1);
    expect(first.rowIndex).toBeNull();
    g.applyTransaction({ update: [{ ...(first.data as Row), price: 49 }] });
    expect(g.getDisplayedRowCount()).toBe(before);
    expect(first.rowIndex).not.toBeNull();
    expect(g.getDisplayedRowAtIndex(first.rowIndex!)).toBe(first);
    // same row twice in one batch: it appears once
    g.applyTransaction({ update: [{ ...(first.data as Row), price: 30 }, { ...(first.data as Row), price: 31 }] });
    expect(g.getDisplayedRowCount()).toBe(before);
    expect(first.data!.price).toBe(31);
  });
});

describe('rowData stays in step with update-only transactions', () => {
  it('patches positions, survives a row drag, and never writes into the caller\'s array', () => {
    const el = document.createElement('div');
    document.body.append(el);
    const mine = [{ id: 1, v: 'a' }, { id: 2, v: 'b' }, { id: 3, v: 'c' }];
    const g = createGrid<{ id: number; v: string }>(el, { rowData: mine, columnDefs: [{ field: 'v' }], getRowId: ({ data }) => String(data.id) });
    g.applyTransaction({ update: [{ id: 2, v: 'B' }] });
    expect(mine[1].v).toBe('b');
    expect(g.getGridOption('rowData')).not.toBe(mine);
    expect(g.getGridOption('rowData')!.map((r) => r.v)).toEqual(['a', 'B', 'c']);
    g.applyTransaction({ update: [{ id: 3, v: 'C' }] });
    expect(g.getGridOption('rowData')!.map((r) => r.v)).toEqual(['a', 'B', 'C']);
    (g as any).clientModel.moveLeaves([(g as any).clientModel.leaves[0]], 3);
    g.applyTransaction({ update: [{ id: 1, v: 'A' }] });
    expect(g.getGridOption('rowData')!.map((r) => r.v)).toEqual(['B', 'C', 'A']);
    expect(g.getRowData().map((r) => r.v)).toEqual(['B', 'C', 'A']);
  });
});
