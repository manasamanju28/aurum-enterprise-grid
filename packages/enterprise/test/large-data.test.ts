// Very large data: nothing may spread a data-sized array into function arguments (push(...rows),
// Math.max(...values)), which overflows the call stack at a few hundred thousand items.
// Found by the 1M-row benchmark: grouping 1,000,000 rows into 5 groups threw "Maximum call stack size exceeded".
import { describe, it, expect, beforeAll } from 'vitest';
import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

const N = 400_000;
beforeAll(() => registerEnterprise());
const rows = () => Array.from({ length: N }, (_, i) => ({ id: i, desk: `D${i % 2}`, book: `B${i % 3}`, pnl: 1 }));
const host = () => {
  const el = document.createElement('div');
  el.style.height = '400px';
  document.body.append(el);
  return el;
};

describe(`${N.toLocaleString('en-GB')} rows`, () => {
  it('groups with aggregation (200,000 rows per group)', () => {
    const g = createGrid(host(), { rowData: rows(), columnDefs: [{ field: 'desk', rowGroup: true, hide: true }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: 0 });
    const top = [0, 1].map((i) => g.getDisplayedRowAtIndex(i)!);
    expect(top.map((n) => n.group)).toEqual([true, true]);
    expect(top.map((n) => n.aggData!.pnl)).toEqual([N / 2, N / 2]);
    g.destroy();
  }, 60_000);

  it('pivots with totals', () => {
    const g = createGrid(host(), { rowData: rows(), pivotMode: true, columnDefs: [{ field: 'desk', rowGroup: true }, { field: 'book', pivot: true }, { field: 'pnl', aggFunc: 'sum' }], pivotRowTotals: 'after' } as never);
    const top = [0, 1].map((i) => g.getDisplayedRowAtIndex(i)!);
    const sums = top.map((n) => Object.entries(n.aggData ?? {}).filter(([k]) => !/total/i.test(k)).reduce((s, [, v]) => s + (typeof v === 'number' ? v : 0), 0));
    expect(sums).toEqual([N / 2, N / 2]);
    g.destroy();
  }, 60_000);

  it('merges large async transactions', async () => {
    const g = createGrid(host(), { rowData: [], getRowId: ({ data }) => String(data.id), columnDefs: [{ field: 'id' }], asyncTransactionWaitMillis: 10 });
    const all = rows();
    g.applyTransactionAsync({ add: all.slice(0, N / 2) });
    g.applyTransactionAsync({ add: all.slice(N / 2) });
    g.flushAsyncTransactions();
    expect(g.getDisplayedRowCount()).toBe(N);
    g.destroy();
  }, 60_000);
});

describe('insertAll', async () => {
  const { insertAll } = await import('@aurum-grid/core');
  it('inserts at the start, middle and end, for any size', () => {
    const a = [1, 2, 3];
    insertAll(a, 0, [0]);
    insertAll(a, 2, [9, 9]);
    insertAll(a, a.length, [4]);
    insertAll(a, 99, [5]);
    expect(a).toEqual([0, 1, 9, 9, 2, 3, 4, 5]);
    const big = new Array(N).fill(0);
    const b = [1, 2];
    insertAll(b, 1, big);
    expect(b.length).toBe(N + 2);
    expect([b[0], b[N + 1]]).toEqual([1, 2]);
  });
});
