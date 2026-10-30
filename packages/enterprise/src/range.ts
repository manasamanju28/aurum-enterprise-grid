import type { Grid, GridModule } from '@aurum-grid/core';

export interface CellRange {
  startRow: number;
  endRow: number;
  /** colIds in displayed order, inclusive */
  columns: string[];
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    getCellRanges(): CellRange[];
    clearRangeSelection(): void;
    addCellRange(params: { rowStartIndex: number; rowEndIndex: number; columnStart: string; columnEnd: string }): void;
    getRangeAggregates(): RangeAggregates | null;
    getRangeData(): { headers: string[]; rows: unknown[][]; formatted: string[][] } | null;
  }
}

export interface RangeAggregates {
  count: number;
  numericCount: number;
  sum: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

interface Anchor {
  row: number;
  col: number;
}

/**
 * Excel-like cell range selection: drag with the mouse, Shift+click to extend,
 * Shift+arrow keys to extend from the focused cell, Ctrl+C copies the range.
 * Status bar shows Sum / Average / Count / Min / Max for numeric cells.
 */
export const RangeSelectionModule: GridModule = {
  name: 'RangeSelectionModule',
  install(grid: Grid<any>) {
    let anchor: Anchor | null = null;
    let end: Anchor | null = null;
    let dragging = false;

    const colIndex = (colId: string) => grid.getAllDisplayedColumns().findIndex((c) => c.colId === colId);
    const bounds = () => {
      if (!anchor || !end) return null;
      return {
        r0: Math.min(anchor.row, end.row), r1: Math.max(anchor.row, end.row),
        c0: Math.min(anchor.col, end.col), c1: Math.max(anchor.col, end.col),
      };
    };
    const isMulti = () => {
      const b = bounds();
      return !!b && (b.r0 !== b.r1 || b.c0 !== b.c1);
    };
    const changed = () => {
      grid.renderRows(true);
      grid.renderStatusBar();
      grid.dispatch('rangeSelectionChanged', { ranges: api.getCellRanges() } as never);
    };

    const api = {
      getCellRanges(): CellRange[] {
        const b = bounds();
        if (!b || !isMulti()) return [];
        const cols = grid.getAllDisplayedColumns().slice(b.c0, b.c1 + 1).map((c) => c.colId);
        return [{ startRow: b.r0, endRow: b.r1, columns: cols }];
      },
      clearRangeSelection() {
        if (!anchor) return;
        anchor = end = null;
        changed();
      },
      addCellRange(p: { rowStartIndex: number; rowEndIndex: number; columnStart: string; columnEnd: string }) {
        anchor = { row: p.rowStartIndex, col: colIndex(p.columnStart) };
        end = { row: p.rowEndIndex, col: colIndex(p.columnEnd) };
        changed();
      },
      getRangeData() {
        const b = bounds();
        if (!b || !isMulti()) return null;
        const cols = grid.getAllDisplayedColumns().slice(b.c0, b.c1 + 1);
        const rows: unknown[][] = [];
        const formatted: string[][] = [];
        for (let r = b.r0; r <= b.r1; r++) {
          const node = grid.getDisplayedRowAtIndex(r);
          if (!node) continue;
          rows.push(cols.map((c) => grid.getCellValue(node, c.colId)));
          formatted.push(cols.map((c) => grid.getCellFormatted(node, c.colId)));
        }
        return { headers: cols.map((c) => c.headerName), rows, formatted };
      },
      getRangeAggregates(): RangeAggregates | null {
        const data = api.getRangeData();
        if (!data) return null;
        const nums: number[] = [];
        let count = 0;
        for (const row of data.rows) for (const v of row) {
          if (v == null || v === '') continue;
          count++;
          if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
        }
        const sum = nums.reduce((a, b) => a + b, 0);
        return {
          count, numericCount: nums.length, sum,
          avg: nums.length ? sum / nums.length : null,
          min: nums.length ? Math.min(...nums) : null,
          max: nums.length ? Math.max(...nums) : null,
        };
      },
    };
    Object.assign(grid, api);

    const onDown = (e: MouseEvent, pos: { rowIndex: number; colId: string }) => {
      const c = colIndex(pos.colId);
      if ((e.target as HTMLElement).closest('input, button, .agr-row-drag-handle')) return false;
      // enableCellTextSelection: let the browser select text instead of starting a range drag
      if (grid.options.enableCellTextSelection && !e.shiftKey && !e.ctrlKey && !e.metaKey) return false;
      if (e.shiftKey) {
        const f = grid.getFocusedCell();
        anchor = anchor ?? (f ? { row: f.rowIndex, col: colIndex(f.colId) } : { row: pos.rowIndex, col: c });
        end = { row: pos.rowIndex, col: c };
        changed();
        return false;
      }
      anchor = { row: pos.rowIndex, col: c };
      end = { row: pos.rowIndex, col: c };
      dragging = true;
      const up = () => {
        dragging = false;
        document.removeEventListener('pointerup', up);
      };
      document.addEventListener('pointerup', up);
      if (isMulti()) changed();
      else grid.renderStatusBar();
      return false;
    };
    const onOver = (_e: MouseEvent, pos: { rowIndex: number; colId: string }) => {
      if (!dragging || !anchor) return;
      const next = { row: pos.rowIndex, col: colIndex(pos.colId) };
      if (end && end.row === next.row && end.col === next.col) return;
      end = next;
      changed();
    };
    const onKey = (e: KeyboardEvent) => {
      const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      if (e.key === 'Escape' && isMulti()) {
        api.clearRangeSelection();
        return true;
      }
      if (!e.shiftKey || e.altKey || !arrows.includes(e.key)) {
        if (arrows.includes(e.key) && !e.altKey && anchor) {
          anchor = end = null;
          grid.renderRows(true);
          grid.renderStatusBar();
        }
        return false;
      }
      // keep row-selection behaviour for Shift+Up/Down when there's no column extent
      const f = grid.getFocusedCell();
      if (!f || f.rowIndex < 0) return false;
      if (!anchor) anchor = { row: f.rowIndex, col: colIndex(f.colId) };
      if (!end) end = { ...anchor };
      const maxR = grid.getDisplayedRowCount() - 1;
      const maxC = grid.getAllDisplayedColumns().length - 1;
      if (e.key === 'ArrowUp') end.row = Math.max(0, end.row - 1);
      if (e.key === 'ArrowDown') end.row = Math.min(maxR, end.row + 1);
      if (e.key === 'ArrowLeft') end.col = Math.max(0, end.col - 1);
      if (e.key === 'ArrowRight') end.col = Math.min(maxC, end.col + 1);
      e.preventDefault();
      grid.ensureIndexVisible(end.row);
      changed();
      return true;
    };
    const cellClass = (_node: unknown, col: { colId: string }, rowIndex: number) => {
      const b = bounds();
      if (!b || !isMulti()) return null;
      const c = colIndex(col.colId);
      if (rowIndex < b.r0 || rowIndex > b.r1 || c < b.c0 || c > b.c1) return null;
      const edges = ['agr-cell-range'];
      if (rowIndex === b.r0) edges.push('agr-range-top');
      if (rowIndex === b.r1) edges.push('agr-range-bottom');
      if (c === b.c0) edges.push('agr-range-left');
      if (c === b.c1) edges.push('agr-range-right');
      return edges.join(' ');
    };
    const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }));
    const status = () => {
      const a = api.getRangeAggregates();
      if (!a) return [];
      const items = [{ label: 'Count', value: a.count.toLocaleString() }];
      if (a.numericCount) {
        items.push({ label: 'Sum', value: fmt(a.sum) }, { label: 'Avg', value: fmt(a.avg) }, { label: 'Min', value: fmt(a.min) }, { label: 'Max', value: fmt(a.max) });
      }
      return items;
    };
    const copy = () => {
      const d = api.getRangeData();
      if (!d) return null;
      return d.formatted.map((r) => r.join('\t')).join('\n');
    };
    grid.hooks.cellMouseDown.add(onDown);
    grid.hooks.cellMouseOver.add(onOver);
    grid.hooks.keyDown.add(onKey);
    grid.hooks.cellClass.add(cellClass as never);
    grid.hooks.statusBarItems.add(status);
    grid.hooks.copyText.add(copy);
    grid.eRoot.classList.add('agr-range-enabled');
    return () => {
      grid.hooks.cellMouseDown.delete(onDown);
      grid.hooks.cellMouseOver.delete(onOver);
      grid.hooks.keyDown.delete(onKey);
      grid.hooks.cellClass.delete(cellClass as never);
      grid.hooks.statusBarItems.delete(status);
      grid.hooks.copyText.delete(copy);
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
