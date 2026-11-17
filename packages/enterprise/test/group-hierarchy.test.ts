import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; when: string; amt: number }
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
const rows: R[] = [
  { id: '1', when: '2024-03-02', amt: 1 },
  { id: '2', when: '2024-03-20', amt: 2 },
  { id: '3', when: '2024-11-05', amt: 4 },
  { id: '4', when: '2025-01-09', amt: 8 },
];
const make = (extra: Partial<GridOptions<R>>) => (grid = createGrid<R>(host, { rowData: rows, getRowId: ({ data }) => data.id, ...extra } as GridOptions<R>));

describe('groupHierarchy', () => {
  it('groups a date column by year then month', () => {
    make({ groupDefaultExpanded: -1, columnDefs: [{ field: 'when', rowGroup: true, groupHierarchy: ['year', 'formattedMonth'] }, { field: 'amt', aggFunc: 'sum' }] });
    const groups: string[] = [];
    for (let i = 0; i < grid.getDisplayedRowCount(); i++) {
      const n = grid.getDisplayedRowAtIndex(i)!;
      if (n.group) groups.push(`${n.level}:${n.key}`);
    }
    expect(groups).toEqual(['0:2024', '1:03 March', '1:11 November', '0:2025', '1:01 January']);
    const y2024 = grid.getDisplayedRowAtIndex(0)!;
    expect(grid.getCellValue({ rowNode: y2024, colKey: 'amt' })).toBe(7);
    // the label drops the sort prefix
    const march = grid.getDisplayedRowAtIndex(1)!;
    expect(grid.getCellFormatted(march, grid.getAllDisplayedColumns()[0].colId)).toContain('March');
    expect(grid.getCellFormatted(march, grid.getAllDisplayedColumns()[0].colId)).not.toContain('03');
  });

  it('custom parts from groupHierarchyConfig', () => {
    make({
      groupDefaultExpanded: -1,
      groupHierarchyConfig: { half: { valueGetter: (p) => (Number(p.data!.when.slice(5, 7)) <= 6 ? 'H1' : 'H2') } },
      columnDefs: [{ field: 'when', rowGroup: true, groupHierarchy: ['year', 'half'] }, { field: 'amt', aggFunc: 'sum' }],
    } as Partial<GridOptions<R>>);
    const keys = [...Array(grid.getDisplayedRowCount()).keys()].map((i) => grid.getDisplayedRowAtIndex(i)!).filter((n) => n.group).map((n) => n.key);
    expect(keys).toEqual(['2024', 'H1', 'H2', '2025', 'H1']);
  });

  it('pivots on the parts', async () => {
    make({ pivotMode: true, columnDefs: [{ field: 'id', rowGroup: true }, { field: 'when', pivot: true, groupHierarchy: ['year'] }, { field: 'amt', aggFunc: 'sum' }] } as Partial<GridOptions<R>>);
    await Promise.resolve();
    const g = grid as unknown as { getPivotResultColumn(keys: string[], v: string): { colId: string } | null };
    expect(g.getPivotResultColumn(['2024'], 'amt')).not.toBeNull();
    expect(g.getPivotResultColumn(['2025'], 'amt')).not.toBeNull();
    const four = [...Array(grid.getDisplayedRowCount()).keys()].map((i) => grid.getDisplayedRowAtIndex(i)!).find((n) => n.key === '4')!;
    expect(four.aggData![g.getPivotResultColumn(['2025'], 'amt')!.colId]).toBe(8);
  });
});
