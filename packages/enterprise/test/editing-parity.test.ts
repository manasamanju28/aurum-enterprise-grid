import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; desk: string; qty: number }
let host: HTMLDivElement;
let grid: Grid<R>;
afterEach(() => {
  grid?.destroy();
  host?.remove();
});
const make = (extra: Record<string, unknown> = {}) => {
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'desk', editable: true }, { field: 'qty', editable: true }],
    rowData: [{ id: '1', desk: 'FX', qty: 1 }, { id: '2', desk: 'FX', qty: 2 }, { id: '3', desk: 'Rates', qty: 3 }],
    getRowId: ({ data }) => data.id,
    ...extra,
  });
};

describe('editing with ranges and groups (AG Grid parity)', () => {
  it('bulk editing: Alt+Enter writes the value to the whole range', () => {
    make({ cellSelection: true });
    const ev: string[] = [];
    grid.addEventListener('bulkEditingStarted', () => ev.push('start'));
    grid.addEventListener('bulkEditingStopped', () => ev.push('stop'));
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 2, columnStart: 'qty', columnEnd: 'qty' });
    grid.startEditingCell({ rowIndex: 0, colKey: 'qty' });
    const input = host.querySelector<HTMLInputElement>('.agr-cell-editor')!;
    input.value = '9';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true }));
    expect(['1', '2', '3'].map((id) => grid.getRowNode(id)!.data!.qty)).toEqual([9, 9, 9]);
    expect(ev).toEqual(['start', 'stop']);
    grid.undoCellEditing();
    expect(grid.getRowNode('3')!.data!.qty).toBe(3);
  });

  it('enableGroupEdit renames a group by writing the key to its rows', () => {
    make({ enableGroupEdit: true, columnDefs: [{ field: 'desk', editable: true, rowGroup: true }, { field: 'qty' }] });
    const fx = grid.getDisplayedRowAtIndex(0)!;
    expect(fx.key).toBe('FX');
    expect(grid.setCellValue(fx, 'desk', 'Forex', 'edit')).toBe(true);
    expect(grid.getRowNode('1')!.data!.desk).toBe('Forex');
    expect(grid.getRowNode('2')!.data!.desk).toBe('Forex');
  });
});
