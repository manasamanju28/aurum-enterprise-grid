import { type Grid, type GridModule } from '@aurum-grid/core';


/** Math.min / Math.max over a list of any length (spreading a long list overflows the call stack). */
function minOf(xs: Iterable<number>): number {
  let m = Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x < m) m = x;
  }
  return m;
}
function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x > m) m = x;
  }
  return m;
}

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
    /** Clear every cell range (AG Grid name). */
    clearCellSelection(): void;
    /** Copy the top row of the range into the rows below it. */
    copySelectedRangeDown(): number;
    addCellRange(params: { rowStartIndex: number; rowEndIndex: number; columnStart: string; columnEnd: string }): void;
    getRangeAggregates(): RangeAggregates | null;
    getRangeData(): { headers: string[]; rows: unknown[][]; formatted: string[][] } | null;
    /** Fill from the range (or focused cell) to row/column `to`, like dragging the fill handle. */
    fillRange(dir: 'down' | 'up' | 'right' | 'left', to: number, mode?: 'series' | 'copy'): number;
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
 * Values for `count` new cells continuing `source` (in fill direction order). Numbers continue the
 * series when there are two or more (1, 3 → 5, 7); a single number or any text is repeated in order.
 * `copy` repeats the source unchanged (what Alt does while dragging).
 */
export function fillSeries(source: unknown[], count: number, mode: 'series' | 'copy' = 'series'): unknown[] {
  if (!source.length || count <= 0) return [];
  const nums = source.every((v) => typeof v === 'number' && Number.isFinite(v)) ? (source as number[]) : null;
  if (mode === 'series' && nums && nums.length >= 2) {
    const step = (nums[nums.length - 1] - nums[0]) / (nums.length - 1);
    // keep the decimals the user typed, so 0.1 steps don't show 0.30000000000000004
    const dp = maxOf(nums.map((n) => (String(n).split('.')[1] ?? '').length));
    return Array.from({ length: count }, (_, k) => Number((nums[nums.length - 1] + step * (k + 1)).toFixed(Math.min(dp + 2, 12))));
  }
  return Array.from({ length: count }, (_, k) => source[k % source.length]);
}

type FillDir = 'down' | 'up' | 'right' | 'left';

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
    // finished ranges kept while Ctrl/Cmd+dragging a new one (AG Grid multiple ranges)
    let extra: Array<{ r0: number; r1: number; c0: number; c1: number }> = [];
    let resizing = false;
    const csOpts = () => (typeof grid.options.cellSelection === 'object' ? grid.options.cellSelection : {});
    const multiOk = () => !csOpts().suppressMultiRanges;
    let dragging = false;
    // fill handle
    let filling = false;
    let fillTo: { dir: FillDir; to: number } | null = null;
    let fillAlt = false;
    const fillOn = () => {
      const cs = grid.options.cellSelection;
      return !!grid.options.enableFillHandle || (typeof cs === 'object' && cs?.handle?.mode === 'fill');
    };
    const fillDirections = () => {
      const cs = grid.options.cellSelection;
      return (typeof cs === 'object' && cs?.handle?.direction) || 'xy';
    };

    const colIndex = (colId: string) => grid.getAllDisplayedColumns().findIndex((c) => c.colId === colId);
    const bounds = () => {
      if (!anchor || !end) return null;
      return {
        r0: Math.min(anchor.row, end.row), r1: Math.max(anchor.row, end.row),
        c0: Math.min(anchor.col, end.col), c1: Math.max(anchor.col, end.col),
      };
    };
    /** The block the fill handle starts from: the range, or the focused cell. */
    const fillSource = () => {
      const b = bounds();
      if (b) return b;
      const f = grid.getFocusedCell();
      if (!f || f.rowIndex < 0) return null;
      const c = colIndex(f.colId);
      return { r0: f.rowIndex, r1: f.rowIndex, c0: c, c1: c };
    };
    const isMulti = () => {
      const b = bounds();
      return !!b && (b.r0 !== b.r1 || b.c0 !== b.c1);
    };
    const allBounds = () => {
      const b = bounds();
      return b && (isMulti() || extra.length) ? [...extra, b] : [...extra];
    };
    const changed = (finished = true) => {
      grid.renderRows(true);
      grid.renderStatusBar();
      if (csOpts().enableHeaderHighlight) highlightHeaders();
      const ranges = api.getCellRanges();
      grid.dispatch('rangeSelectionChanged', { ranges, started: !finished, finished } as never);
      grid.dispatch('cellSelectionChanged', { ranges, started: !finished, finished } as never);
    };
    /** cellSelection.enableHeaderHighlight: mark the headers of columns in a range. */
    const highlightHeaders = () => {
      const cols = new Set<string>();
      const displayed = grid.getAllDisplayedColumns();
      for (const b of allBounds()) for (let c = b.c0; c <= b.c1; c++) if (displayed[c]) cols.add(displayed[c].colId);
      grid.eHeader.querySelectorAll<HTMLElement>('.agr-header-cell[data-col-id]').forEach((el) => {
        el.classList.toggle('agr-header-range-highlight', cols.has(el.dataset.colId!));
      });
    };
    const toRange = (b: { r0: number; r1: number; c0: number; c1: number }): CellRange => ({
      startRow: b.r0, endRow: b.r1,
      columns: grid.getAllDisplayedColumns().slice(b.c0, b.c1 + 1).map((c) => c.colId),
    });
    const cellsOf = (list: Array<{ r0: number; r1: number; c0: number; c1: number }>) => {
      const displayed = grid.getAllDisplayedColumns();
      const out: Array<{ node: any; col: any }> = [];
      const seen = new Set<string>();
      for (const b of list) {
        for (let r = b.r0; r <= b.r1; r++) {
          const node = grid.getDisplayedRowAtIndex(r);
          if (!node) continue;
          for (let c = b.c0; c <= b.c1; c++) {
            const col = displayed[c];
            const k = `${r}:${c}`;
            if (col && !seen.has(k)) { seen.add(k); out.push({ node, col }); }
          }
        }
      }
      return out;
    };

    const api = {
      getCellRanges(): CellRange[] {
        return allBounds().map(toRange);
      },
      clearRangeSelection() {
        if (!anchor && !extra.length) return;
        anchor = end = null;
        extra = [];
        changed();
      },
      clearCellSelection() {
        api.clearRangeSelection();
      },
      /** Add a range (kept with the others unless cellSelection.suppressMultiRanges). */
      addCellRange(p: { rowStartIndex: number; rowEndIndex: number; columnStart: string; columnEnd: string }) {
        const b = bounds();
        if (b && multiOk() && (isMulti() || extra.length)) extra.push(b);
        else extra = [];
        anchor = { row: p.rowStartIndex, col: colIndex(p.columnStart) };
        end = { row: p.rowEndIndex, col: colIndex(p.columnEnd) };
        changed();
      },
      copySelectedRangeDown(): number {
        const b = bounds();
        if (!b || b.r1 <= b.r0) return 0;
        const keepA = anchor, keepE = end;
        anchor = { row: b.r0, col: b.c0 };
        end = { row: b.r0, col: b.c1 };
        const n = api.fillRange('down', b.r1, 'copy');
        anchor = keepA;
        end = keepE;
        changed();
        return n;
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
      /**
       * Fill from the current range (or focused cell) to `to` in `dir`, like dragging the fill handle.
       * One undo step. Returns how many cells were written.
       */
      fillRange(dir: FillDir, to: number, mode: 'series' | 'copy' = 'series'): number {
        const b = fillSource();
        if (!b) return 0;
        const cols = grid.getAllDisplayedColumns();
        const changes: Array<{ node: any; colId: string; value: unknown }> = [];
        const val = (r: number, c: number) => { const n = grid.getDisplayedRowAtIndex(r); return n ? grid.getCellValue(n, cols[c].colId) : undefined; };
        if (dir === 'down' || dir === 'up') {
          const targets: number[] = [];
          if (dir === 'down') for (let r = b.r1 + 1; r <= to; r++) targets.push(r);
          else for (let r = b.r0 - 1; r >= to; r--) targets.push(r);
          for (let c = b.c0; c <= b.c1; c++) {
            const src: unknown[] = [];
            for (let r = b.r0; r <= b.r1; r++) src.push(val(r, c));
            if (dir === 'up') src.reverse();
            fillSeries(src, targets.length, mode).forEach((v, k) => {
              const node = grid.getDisplayedRowAtIndex(targets[k]);
              if (node && !node.group) changes.push({ node, colId: cols[c].colId, value: v });
            });
          }
        } else {
          const targets: number[] = [];
          if (dir === 'right') for (let c = b.c1 + 1; c <= to; c++) targets.push(c);
          else for (let c = b.c0 - 1; c >= to; c--) targets.push(c);
          for (let r = b.r0; r <= b.r1; r++) {
            const node = grid.getDisplayedRowAtIndex(r);
            if (!node || node.group) continue;
            const src: unknown[] = [];
            for (let c = b.c0; c <= b.c1; c++) src.push(val(r, c));
            if (dir === 'left') src.reverse();
            fillSeries(src, targets.length, mode).forEach((v, k) => changes.push({ node, colId: cols[targets[k]].colId, value: v }));
          }
        }
        // cellSelection.handle.setFillValue: your own value for each filled cell (false = use ours)
        const setFill = csOpts().handle?.setFillValue;
        if (setFill) {
          const byCol = new Map<string, number>();
          for (const ch of changes) {
            const k = (byCol.get(ch.colId) ?? 0) + 1;
            byCol.set(ch.colId, k);
            const column = grid.getColumn(ch.colId)!;
            const init = dir === 'down' || dir === 'up'
              ? Array.from({ length: b.r1 - b.r0 + 1 }, (_, i) => val(b.r0 + i, colIndex(ch.colId)))
              : Array.from({ length: b.c1 - b.c0 + 1 }, (_, i) => val(grid.getAllDisplayedColumns().length ? (ch.node.rowIndex ?? 0) : 0, b.c0 + i));
            try {
              const v = setFill({ event: null, values: [...init, ch.value], initialValues: init, initialNonAggregatedValues: init, initialFormattedValues: init.map((x) => (x == null ? '' : String(x))), currentIndex: k - 1, currentCellValue: grid.getCellValue(ch.node, ch.colId), direction: dir, column, rowNode: ch.node, api: grid } as never);
              if (v !== false) ch.value = v;
            } catch (err) {
              console.error('Aurum Grid: setFillValue threw', err);
            }
          }
        }
        grid.dispatch('fillStart' as never, { direction: dir } as never);
        const { applied, rejected } = grid.setCellValues(changes, 'fill');
        // the range grows to cover what was filled, as in Excel
        anchor = { row: dir === 'up' ? to : b.r0, col: dir === 'left' ? to : b.c0 };
        end = { row: dir === 'down' ? to : b.r1, col: dir === 'right' ? to : b.c1 };
        changed();
        grid.announce((applied === 1 ? grid.t('filledOneCell', 'Filled 1 cell') : grid.t('filledCells', 'Filled {0} cells', [applied])) + (rejected ? grid.t('fillRejected', ', {0} not editable or invalid', [rejected]) : ''));
        grid.dispatch('fillEnd' as never, { applied, rejected, direction: dir } as never);
        return applied;
      },
      getRangeAggregates(): RangeAggregates | null {
        // across every range (each cell once), as AG Grid's status bar does
        const list = allBounds();
        if (!list.length) return null;
        const values = cellsOf(list).map(({ node, col }) => grid.getCellValue(node, col.colId));
        const nums: number[] = [];
        let count = 0;
        for (const v of values) {
          if (v == null || v === '') continue;
          count++;
          if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
        }
        const sum = nums.reduce((a, b) => a + b, 0);
        return {
          count, numericCount: nums.length, sum,
          avg: nums.length ? sum / nums.length : null,
          min: nums.length ? minOf(nums) : null,
          max: nums.length ? maxOf(nums) : null,
        };
      },
    };
    Object.assign(grid, api);

    /** Fill-handle reduction: clear the rows (dir 'up') or columns ('left') past `keep` and shrink the range. */
    const reduce = (dir: FillDir, keep: number) => {
      const b = bounds();
      if (!b) return;
      const cut = dir === 'up' ? { r0: keep + 1, r1: b.r1, c0: b.c0, c1: b.c1 } : { r0: b.r0, r1: b.r1, c0: keep + 1, c1: b.c1 };
      grid.clearCells(cellsOf([cut]), 'fill');
      anchor = { row: b.r0, col: b.c0 };
      end = dir === 'up' ? { row: keep, col: b.c1 } : { row: b.r1, col: keep };
      changed();
    };
    const onDown = (e: MouseEvent, pos: { rowIndex: number; colId: string }) => {
      const c = colIndex(pos.colId);
      // fill handle: a press on the small square at the corner of the range
      const cellEl = (e.target as HTMLElement).closest<HTMLElement>('.agr-cell');
      if (fillOn() && cellEl?.classList.contains('agr-fill-corner')) {
        const r = cellEl.getBoundingClientRect();
        if (e.clientX >= r.right - 12 && e.clientY >= r.bottom - 12) {
          const src = fillSource();
          if (src && !anchor) { anchor = { row: src.r0, col: src.c0 }; end = { row: src.r1, col: src.c1 }; }
          filling = true;
          fillTo = null;
          fillAlt = e.altKey;
          e.preventDefault();
          const up = (ev: PointerEvent) => {
            document.removeEventListener('pointerup', up);
            filling = false;
            const t = fillTo;
            fillTo = null;
            if (t && t.to < 0) reduce(t.dir, -t.to - 1);
            else if (t) api.fillRange(t.dir, t.to, (ev.altKey || fillAlt) ? 'copy' : 'series');
            else changed();
          };
          document.addEventListener('pointerup', up);
          return true;
        }
      }
      if ((e.target as HTMLElement).closest('input, button, .agr-row-drag-handle')) return false;
      // enableCellTextSelection: let the browser select text instead of starting a range drag
      if (grid.options.enableCellTextSelection && !e.shiftKey && !e.ctrlKey && !e.metaKey) return false;
      // cellSelection.handle.mode 'range': drag the corner to resize the range
      if (!fillOn() && cellEl?.classList.contains('agr-range-handle')) {
        const r = cellEl.getBoundingClientRect();
        if (e.clientX >= r.right - 12 && e.clientY >= r.bottom - 12) {
          resizing = true;
          e.preventDefault();
          const up = () => {
            document.removeEventListener('pointerup', up);
            resizing = false;
            changed(true);
          };
          document.addEventListener('pointerup', up);
          return true;
        }
      }
      // Ctrl / Cmd + press: start another range and keep the current ones
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && multiOk() && anchor) {
        const b = bounds();
        if (b) extra.push(b);
        anchor = { row: pos.rowIndex, col: c };
        end = { row: pos.rowIndex, col: c };
        dragging = true;
        const up = () => {
          dragging = false;
          document.removeEventListener('pointerup', up);
          changed(true);
        };
        document.addEventListener('pointerup', up);
        changed(false);
        return false;
      }
      if (e.shiftKey) {
        const f = grid.getFocusedCell();
        anchor = anchor ?? (f ? { row: f.rowIndex, col: colIndex(f.colId) } : { row: pos.rowIndex, col: c });
        end = { row: pos.rowIndex, col: c };
        changed();
        return false;
      }
      anchor = { row: pos.rowIndex, col: c };
      end = { row: pos.rowIndex, col: c };
      const hadExtra = extra.length > 0;
      extra = [];
      if (hadExtra) changed();
      dragging = true;
      const up = () => {
        dragging = false;
        document.removeEventListener('pointerup', up);
        if (isMulti()) grid.dispatch('cellSelectionChanged', { ranges: api.getCellRanges(), started: false, finished: true } as never);
      };
      document.addEventListener('pointerup', up);
      if (isMulti()) changed();
      else grid.renderStatusBar();
      return false;
    };
    const onOver = (_e: MouseEvent, pos: { rowIndex: number; colId: string }) => {
      if (filling) {
        const b = fillSource();
        if (!b) return;
        const c = colIndex(pos.colId);
        const d = fillDirections();
        let next: { dir: FillDir; to: number } | null = null;
        const downBy = pos.rowIndex - b.r1, upBy = b.r0 - pos.rowIndex, rightBy = c - b.c1, leftBy = b.c0 - c;
        const vert = Math.max(downBy, upBy), horiz = Math.max(rightBy, leftBy);
        if (d !== 'x' && vert > 0 && vert >= horiz) next = downBy > 0 ? { dir: 'down', to: pos.rowIndex } : { dir: 'up', to: pos.rowIndex };
        else if (d !== 'y' && horiz > 0) next = rightBy > 0 ? { dir: 'right', to: c } : { dir: 'left', to: c };
        // dragging back inside the range: those rows / columns are cleared on release (Excel), unless suppressClearOnFillReduction
        else if (!csOpts().handle?.suppressClearOnFillReduction && d !== 'x' && pos.rowIndex < b.r1 && pos.rowIndex >= b.r0 && c >= b.c0 && c <= b.c1 && b.r1 > b.r0) next = { dir: 'up', to: -(pos.rowIndex + 1) };
        else if (!csOpts().handle?.suppressClearOnFillReduction && d !== 'y' && c < b.c1 && c >= b.c0 && pos.rowIndex >= b.r0 && pos.rowIndex <= b.r1 && b.c1 > b.c0) next = { dir: 'left', to: -(c + 1) };
        if (JSON.stringify(next) !== JSON.stringify(fillTo)) { fillTo = next; grid.renderRows(true); }
        return;
      }
      if ((!dragging && !resizing) || !anchor) return;
      const next = { row: pos.rowIndex, col: colIndex(pos.colId) };
      if (end && end.row === next.row && end.col === next.col) return;
      end = next;
      changed();
    };
    const onKey = (e: KeyboardEvent) => {
      const arrows = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
      // Keyboard fill, as in Excel: Ctrl+D copies the top row of the range down, Ctrl+R the left column right.
      if (fillOn() && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === 'd' || e.key === 'r')) {
        const b = bounds();
        if (!b || !isMulti()) return false;
        e.preventDefault();
        const keepAnchor = anchor, keepEnd = end;
        if (e.key === 'd' && b.r1 > b.r0) {
          anchor = { row: b.r0, col: b.c0 }; end = { row: b.r0, col: b.c1 };
          api.fillRange('down', b.r1, 'copy');
        } else if (e.key === 'r' && b.c1 > b.c0) {
          anchor = { row: b.r0, col: b.c0 }; end = { row: b.r1, col: b.c0 };
          api.fillRange('right', b.c1, 'copy');
        } else { anchor = keepAnchor; end = keepEnd; }
        return true;
      }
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
    const fillClass = (c: number, rowIndex: number): string[] => {
      if (!fillOn()) return [];
      const out: string[] = [];
      const b = fillSource();
      if (!b) return out;
      // colDef.suppressFillHandle: no handle on that column's corner cell
      if (rowIndex === b.r1 && c === b.c1 && !filling && !grid.getAllDisplayedColumns()[c]?.colDef.suppressFillHandle) out.push('agr-fill-corner');
      if (fillTo && fillTo.to < 0) {
        const keep = -fillTo.to - 1;
        if (fillTo.dir === 'up' ? rowIndex > keep && rowIndex <= b.r1 && c >= b.c0 && c <= b.c1 : c > keep && c <= b.c1 && rowIndex >= b.r0 && rowIndex <= b.r1) out.push('agr-fill-reduce');
      } else if (fillTo) {
        const t = fillTo;
        const inRows = t.dir === 'down' ? rowIndex > b.r1 && rowIndex <= t.to : t.dir === 'up' ? rowIndex < b.r0 && rowIndex >= t.to : rowIndex >= b.r0 && rowIndex <= b.r1;
        const inCols = t.dir === 'right' ? c > b.c1 && c <= t.to : t.dir === 'left' ? c < b.c0 && c >= t.to : c >= b.c0 && c <= b.c1;
        if (inRows && inCols) out.push('agr-fill-preview');
      }
      return out;
    };
    const cellClass = (_node: unknown, col: { colId: string }, rowIndex: number) => {
      const c = colIndex(col.colId);
      const fc = fillClass(c, rowIndex);
      const list = allBounds();
      const hits = list.filter((b) => rowIndex >= b.r0 && rowIndex <= b.r1 && c >= b.c0 && c <= b.c1);
      if (!hits.length) return fc.length ? fc.join(' ') : null;
      const edges = ['agr-cell-range', ...fc];
      // overlapping ranges get a deeper shade (agr-range-2, -3, -4)
      if (hits.length > 1) edges.push(`agr-range-${Math.min(4, hits.length)}`);
      for (const b of hits) {
        if (rowIndex === b.r0) edges.push('agr-range-top');
        if (rowIndex === b.r1) edges.push('agr-range-bottom');
        if (c === b.c0) edges.push('agr-range-left');
        if (c === b.c1) edges.push('agr-range-right');
      }
      const active = bounds();
      if (!fillOn() && csOpts().handle?.mode === 'range' && active && rowIndex === active.r1 && c === active.c1) edges.push('agr-range-handle');
      return [...new Set(edges)].join(' ');
    };
    const fmt = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }));
    const status = () => {
      const a = api.getRangeAggregates();
      if (!a) return [];
      const items = [{ label: grid.t('count', 'Count'), value: a.count.toLocaleString() }];
      if (a.numericCount) {
        items.push({ label: grid.t('sum', 'Sum'), value: fmt(a.sum) }, { label: grid.t('avg', 'Avg'), value: fmt(a.avg) }, { label: grid.t('min', 'Min'), value: fmt(a.min) }, { label: grid.t('max', 'Max'), value: fmt(a.max) });
      }
      return items;
    };
    const copy = (includeHeaders?: boolean) => {
      const d = api.getRangeData();
      if (!d) return null;
      const displayed = grid.getAllDisplayedColumns();
      const b = bounds()!;
      const rows = d.formatted.map((r, ri) => r.map((v, ci) => grid.clipboardText(displayed[b.c0 + ci], grid.getDisplayedRowAtIndex(b.r0 + ri) ?? null, v)));
      const head = grid.clipboardHeaderRows(displayed.slice(b.c0, b.c1 + 1), !!includeHeaders);
      return grid.clipboardJoin([...head, ...rows]);
    };
    const cut = () => {
      const list = allBounds();
      return list.length ? cellsOf(list) : null;
    };
    grid.hooks.cellMouseDown.add(onDown);
    grid.hooks.cellMouseOver.add(onOver);
    grid.hooks.keyDown.add(onKey);
    grid.hooks.cellClass.add(cellClass as never);
    grid.hooks.statusBarItems.add(status);
    grid.hooks.copyText.add(copy);
    grid.hooks.cutCells.add(cut);
    // cellSelection.enableColumnSelection: a header click selects the whole column as a range
    const onHeaderClick = (e: MouseEvent) => {
      if (!csOpts().enableColumnSelection) return;
      const cell = (e.target as HTMLElement).closest<HTMLElement>('.agr-header-cell[data-col-id]');
      if (!cell || (e.target as HTMLElement).closest('button, input, .agr-resize-handle')) return;
      const last = grid.getDisplayedRowCount() - 1;
      if (last < 0) return;
      const c = colIndex(cell.dataset.colId!);
      if (c < 0) return;
      if ((e.ctrlKey || e.metaKey) && multiOk()) {
        const b = bounds();
        if (b) extra.push(b);
      } else if (e.shiftKey && anchor) {
        end = { row: last, col: c };
        anchor = { row: 0, col: anchor.col };
        changed();
        return;
      } else extra = [];
      anchor = { row: 0, col: c };
      end = { row: last, col: c };
      changed();
    };
    grid.eHeader.addEventListener('click', onHeaderClick, true);
    /**
     * Paste into a cell range like a spreadsheet: one copied value fills the whole range, a block that
     * fits the range a whole number of times is repeated, anything else is pasted at the range's top-left.
     */
    const paste = (matrix: string[][]): number | null => {
      const b = bounds();
      if (!b || !isMulti() || !matrix.length) return null;
      const h = matrix.length;
      const w = maxOf(matrix.map((r) => r.length));
      const rows = b.r1 - b.r0 + 1;
      const cols = b.c1 - b.c0 + 1;
      const tile = rows % h === 0 && cols % w === 0;
      const outRows = tile ? rows : h;
      const outCols = tile ? cols : w;
      const displayed = grid.getAllDisplayedColumns();
      const changes: Array<{ node: any; colId: string; value: unknown }> = [];
      let skipped = 0;
      for (let r = 0; r < outRows; r++) {
        const node = grid.getDisplayedRowAtIndex(b.r0 + r);
        if (!node) break;
        for (let c = 0; c < outCols; c++) {
          const col = displayed[b.c0 + c];
          const text = matrix[r % h][c % w];
          if (!col || text === undefined) continue;
          if (!grid.isCellEditable(col, node)) { skipped++; continue; }
          changes.push({ node, colId: col.colId, value: grid.pastedValue(col, node, text) });
        }
      }
      const { applied, rejected } = grid.setCellValues(changes, 'paste');
      const notDone = rejected + skipped;
      grid.announce((applied === 1 ? grid.t('pastedOneCell', 'Pasted 1 cell') : grid.t('pastedCells', 'Pasted {0} cells', [applied])) + (notDone ? grid.t('notChanged', '; {0} could not be changed', [notDone]) : ''));
      return applied;
    };
    grid.hooks.paste.add(paste);
    grid.eRoot.classList.add('agr-range-enabled');
    return () => {
      grid.hooks.cellMouseDown.delete(onDown);
      grid.hooks.cellMouseOver.delete(onOver);
      grid.hooks.keyDown.delete(onKey);
      grid.hooks.cellClass.delete(cellClass as never);
      grid.hooks.statusBarItems.delete(status);
      grid.hooks.copyText.delete(copy);
      grid.hooks.cutCells.delete(cut);
      grid.eHeader.removeEventListener('click', onHeaderClick, true);
      grid.hooks.paste.delete(paste);
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
