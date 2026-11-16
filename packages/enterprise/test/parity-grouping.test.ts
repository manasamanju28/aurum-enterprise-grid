import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; name: string; qty: number }
let host: HTMLDivElement;
let grid: Grid<R>;
afterEach(() => {
  grid?.destroy();
  host?.remove();
});

describe('row grouping defaults (AG Grid)', () => {
  it('isGroupOpenByDefault, resetRowGroupExpansion and expandOrCollapseAll', () => {
    registerEnterprise();
    host = document.createElement('div');
    document.body.append(host);
    const events: string[] = [];
    grid = createGrid<R>(host, {
      columnDefs: [{ field: 'name', rowGroup: true }, { field: 'qty', aggFunc: 'sum' }],
      rowData: [{ id: 'a', name: 'Apple', qty: 1 }, { id: 'b', name: 'Banana', qty: 2 }],
      getRowId: ({ data }) => data.id,
      isGroupOpenByDefault: ({ key }) => key === 'Banana',
      onExpandOrCollapseAll: (e) => events.push(String(e.source)),
    });
    const groups = () => [0, 1, 2, 3].map((i) => grid.getDisplayedRowAtIndex(i)).filter((n) => n?.group);
    const banana = groups().find((g) => g!.key === 'Banana')!;
    const apple = groups().find((g) => g!.key === 'Apple')!;
    expect(banana.expanded).toBe(true);
    expect(apple.expanded).toBe(false);
    grid.expandAll();
    expect(apple.expanded).toBe(true);
    grid.resetRowGroupExpansion();
    expect(apple.expanded).toBe(false);
    expect(banana.expanded).toBe(true);
    expect(events).toEqual(['expandAll', 'api']);
  });
});
