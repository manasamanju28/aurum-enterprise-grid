import { describe, it, expect, afterEach, vi } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise } from '../src/index';

interface R { id: string; a: number; b: number; c: string }
let host: HTMLDivElement;
let grid: Grid<R>;
afterEach(() => {
  grid?.destroy();
  host?.remove();
  vi.restoreAllMocks();
});
const make = (extra: Record<string, unknown> = {}) => {
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'a', editable: true }, { field: 'b', editable: true }, { field: 'c', editable: true }],
    rowData: [{ id: '1', a: 1, b: 10, c: 'x' }, { id: '2', a: 2, b: 20, c: 'y' }, { id: '3', a: 3, b: 30, c: 'z' }],
    getRowId: ({ data }) => data.id,
    cellSelection: true,
    ...extra,
  });
  return grid;
};
const val = (id: string, f: keyof R) => grid.getRowNode(id)!.data![f];

describe('cell selection (AG Grid parity)', () => {
  it('keeps several ranges; aggregates cover all of them; clearCellSelection clears all', () => {
    make();
    const changed = vi.fn();
    grid.addEventListener('cellSelectionChanged', changed);
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'a', columnEnd: 'a' });
    grid.addCellRange({ rowStartIndex: 2, rowEndIndex: 2, columnStart: 'b', columnEnd: 'b' });
    expect(grid.getCellRanges().length).toBe(2);
    expect(grid.getRangeAggregates()!.sum).toBe(1 + 2 + 30);
    expect(changed).toHaveBeenCalled();
    grid.clearCellSelection();
    expect(grid.getCellRanges()).toEqual([]);
  });

  it('suppressMultiRanges keeps only one range', () => {
    make({ cellSelection: { suppressMultiRanges: true } });
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'a', columnEnd: 'a' });
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'b', columnEnd: 'b' });
    expect(grid.getCellRanges().length).toBe(1);
  });

  it('Delete clears every editable cell in the ranges with delete events; copySelectedRangeDown', () => {
    make();
    const events: string[] = [];
    grid.addEventListener('cellSelectionDeleteStart', () => events.push('start'));
    grid.addEventListener('cellSelectionDeleteEnd', () => events.push('end'));
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 2, columnStart: 'a', columnEnd: 'a' });
    expect(grid.copySelectedRangeDown()).toBe(2);
    expect(val('3', 'a')).toBe(1);
    grid.setFocusedCell(0, 'a');
    grid.eViewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect([val('1', 'a'), val('2', 'a'), val('3', 'a')]).toEqual([null, null, null]);
    expect(events).toEqual(['start', 'end']);
  });

  it('cut clears the range; copy with headers and a custom delimiter; sendToClipboard', async () => {
    const sent: string[] = [];
    make({ copyHeadersToClipboard: true, clipboardDelimiter: ';', sendToClipboard: ({ data }: { data: string }) => sent.push(data) });
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 1, columnStart: 'a', columnEnd: 'b' });
    await grid.copySelectedRangeToClipboard();
    expect(sent[0]).toBe('A;B\n1;10\n2;20');
    const cutEvents: string[] = [];
    grid.addEventListener('cutStart', () => cutEvents.push('start'));
    grid.addEventListener('cutEnd', () => cutEvents.push('end'));
    await grid.cutToClipboard();
    expect(val('1', 'a')).toBeNull();
    expect(val('2', 'b')).toBeNull();
    expect(cutEvents).toEqual(['start', 'end']);
  });

  it('paste: processDataFromClipboard, delimiter, paste events', () => {
    make({ clipboardDelimiter: ',', processDataFromClipboard: ({ data }: { data: string[][] }) => data.map((r) => r.map((v) => v.toUpperCase())) });
    const ev: string[] = [];
    grid.addEventListener('pasteStart', () => ev.push('start'));
    grid.addEventListener('pasteEnd', () => ev.push('end'));
    grid.setFocusedCell(0, 'c');
    grid.pasteFromText('q');
    expect(val('1', 'c')).toBe('Q');
    expect(ev).toEqual(['start', 'end']);
  });

  it('setFillValue overrides filled values', () => {
    make({ cellSelection: { handle: { mode: 'fill', setFillValue: ({ currentIndex }: { currentIndex: number }) => 100 + currentIndex } } });
    grid.addCellRange({ rowStartIndex: 0, rowEndIndex: 0, columnStart: 'a', columnEnd: 'a' });
    grid.fillRange('down', 2);
    expect([val('2', 'a'), val('3', 'a')]).toEqual([100, 101]);
  });
});
