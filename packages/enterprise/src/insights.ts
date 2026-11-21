/*
 * Aurum Grid Enterprise extras (not in AG Grid):
 *  · Explain this number: how a total, subtotal, pivot cell or formula got its value, row by row.
 *  · Compare with a snapshot: reconcile the grid against earlier data; added, removed and changed cells are marked.
 * Licensed under the Aurum Grid Enterprise licence.
 */
import { isoDate, safeJson, columnLetter, parseA1, toCsv, type Column, type Grid, type GridModule, type RowNode } from '@aurum-grid/core';

/** CSS.escape where the browser has it; otherwise escape the characters that end a quoted attribute value. */
const cssEscape = (s: string): string => (typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(s) : s.replace(/["\\\n]/g, '\\$&'));

/* ------------------------------------------------------------------ *
 * Explain this number
 * ------------------------------------------------------------------ */

export interface ExplanationPart {
  /** What this part is: a row's label, or a cell address and column. */
  label: string;
  value: unknown;
  /** The row it comes from, when there is one. */
  rowId?: string;
}

export interface CellExplanation {
  /** How the value is made. */
  kind: 'aggregate' | 'pivot' | 'formula' | 'expression' | 'entered';
  value: unknown;
  /** One sentence, e.g. "Sum of 12 rows in EMEA". */
  summary: string;
  /** The aggregation (sum, avg, …), formula or expression. */
  method?: string;
  /** The values that went in (rows for totals, referenced cells for formulas), largest effect first. */
  parts: ExplanationPart[];
  /** How many values went in (parts is capped at `limit`). */
  count: number;
  /** For sums: the parts add up to the value (a check the user can see). */
  checks?: string;
}

const AGG_NAME: Record<string, string> = { sum: 'Sum', avg: 'Average', count: 'Count', min: 'Minimum', max: 'Maximum', first: 'First', last: 'Last' };
const fmtNum = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(undefined, { maximumFractionDigits: 4 }) : String(v ?? ''));

function rowLabel<T>(grid: Grid<T>, n: RowNode<T>): string {
  // the first text column with a value, else the row id
  for (const c of grid.getAllDisplayedColumns()) {
    if (c.isAutoGroup || c.isRowNumber) continue;
    const v = grid.getCellValue({ rowNode: n, colKey: c, useFormatter: true });
    if (typeof v === 'string' && v.trim() && Number.isNaN(Number(v))) return v;
  }
  return n.id ?? '';
}

/** How a cell got its value. Returns null for an empty cell. */
export function explainCell<T>(grid: Grid<T>, rowNode: RowNode<T>, colKey: string | Column<T>, limit = 50): CellExplanation | null {
  const col = typeof colKey === 'string' ? grid.getColumn(colKey) : colKey;
  if (!col) return null;
  const value = grid.getCellValue(rowNode, col.colId);
  const g = grid as unknown as { getCellFormula?(n: RowNode<T>, c: string): string | null; clientModel?: { leaves: RowNode<T>[] }; getPivotColumns?(): Column<T>[] };

  // a total: group row, footer or grand total
  const agg = col.aggFunc;
  const isTotal = (rowNode.group || rowNode.footer || rowNode.grandTotal) && rowNode.data === undefined;
  if (isTotal && (agg || col.colDef.pivotValueColumn)) {
    const src = rowNode.footer && rowNode.sibling ? rowNode.sibling : rowNode;
    let leaves: RowNode<T>[] = rowNode.grandTotal ? [] : src.childrenAfterFilter.length ? collectLeaves(src) : [];
    if (rowNode.grandTotal) grid.forEachNodeAfterFilter((n) => n.data !== undefined && !n.group && leaves.push(n));
    // pivot result column: only the rows with its pivot keys
    const pv = col.colDef.pivotValueColumn as Column<T> | null | undefined;
    const keys = col.colDef.pivotKeys as string[] | undefined;
    let valueCol: Column<T> = col;
    let kind: CellExplanation['kind'] = 'aggregate';
    if (pv && keys) {
      const pcs = g.getPivotColumns?.() ?? [];
      const keyOf = (n: RowNode<T>, c: Column<T>) => {
        // the value the pivot grouped on (raw data for a field, else the column's value)
        const raw = c.colDef.field ? c.colDef.field.split('.').reduce((o: any, k) => o?.[k], n.data) : undefined;
        return String(raw ?? grid.getCellValue(n, c.colId) ?? '');
      };
      leaves = leaves.filter((n) => keys.every((k, i) => pcs[i] && keyOf(n, pcs[i]) === k));
      valueCol = pv;
      kind = 'pivot';
    }
    const fn = (pv?.aggFunc ?? agg) as unknown;
    const fnName = typeof fn === 'string' ? fn : 'custom';
    const parts = leaves
      .map((n) => ({ label: rowLabel(grid, n), value: grid.getCellValue(n, valueCol.colId), rowId: n.id ?? undefined }))
      .sort((a, b) => Math.abs(Number(b.value) || 0) - Math.abs(Number(a.value) || 0));
    const where = rowNode.grandTotal ? 'all rows' : String(rowNode.key ?? '');
    const pivotNote = kind === 'pivot' ? ` where ${keys!.join(' › ')}` : '';
    const summary = `${AGG_NAME[fnName] ?? 'Custom aggregation'} of ${grid.getDisplayNameForColumn(valueCol, null)} over ${leaves.length.toLocaleString()} row${leaves.length === 1 ? '' : 's'}${rowNode.grandTotal ? '' : ` in ${where}`}${pivotNote}`;
    let checks: string | undefined;
    if (fnName === 'sum') {
      const total = parts.reduce((s, p) => s + (Number(p.value) || 0), 0);
      checks = `${parts.length} values add up to ${fmtNum(total)}${typeof value === 'number' && Math.abs(total - value) > 1e-9 * Math.max(1, Math.abs(value)) ? ` (the cell shows ${fmtNum(value)})` : ''}`;
    } else if (fnName === 'avg' && parts.length) {
      const nums = parts.map((p) => Number(p.value)).filter((x) => Number.isFinite(x));
      checks = `${fmtNum(nums.reduce((s, x) => s + x, 0))} ÷ ${nums.length} = ${fmtNum(nums.reduce((s, x) => s + x, 0) / (nums.length || 1))}`;
    }
    return { kind, value, summary, method: fnName, parts: parts.slice(0, limit), count: parts.length, checks };
  }

  // a cell formula ("=SUM(C1:C5)") or a column formula / expression ("=qty*price")
  const cellFormula = rowNode.data !== undefined ? g.getCellFormula?.(rowNode, col.colId) : null;
  const colFormula = col.colDef.formula ?? col.colDef.calculatedExpression ?? (typeof col.colDef.valueGetter === 'string' ? col.colDef.valueGetter : undefined);
  const formula = cellFormula ?? colFormula;
  if (formula) {
    const cols = grid.getColumns();
    const leaves = g.clientModel?.leaves ?? [];
    const parts: ExplanationPart[] = [];
    const seen = new Set<string>();
    const addCell = (c: Column<T> | undefined, n: RowNode<T> | undefined, address: string) => {
      if (!c || !n || seen.has(address)) return;
      seen.add(address);
      parts.push({ label: `${address} · ${grid.getDisplayNameForColumn(c, null)}${n.data !== undefined ? ` · ${rowLabel(grid, n)}` : ''}`, value: grid.getCellValue(n, c.colId), rowId: n.id ?? undefined });
    };
    const text = formula.replace(/"[^"]*"/g, '""');
    let count = 0;
    for (const m of text.matchAll(/\$?([A-Z]{1,3})\$?([1-9][0-9]*)(?::\$?([A-Z]{1,3})\$?([1-9][0-9]*))?/g)) {
      const a = parseA1(`${m[1]}${m[2]}`);
      const b = m[3] ? parseA1(`${m[3]}${m[4]}`) : a;
      if (!a || !b) continue;
      for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
          count++;
          if (parts.length < limit) addCell(cols[c], leaves[r - 1], `${columnLetter(c)}${r}`);
        }
      }
    }
    // field / column names used by a column formula, from this row
    for (const id of text.match(/[A-Za-z_][\w.]*/g) ?? []) {
      if (/^[A-Z]{1,3}[0-9]+$/.test(id) || /^(TRUE|FALSE|AND|OR|NOT|IF)$/i.test(id)) continue;
      const c = grid.getColumn(id);
      if (c && c !== col && !seen.has(id)) {
        seen.add(id);
        count++;
        parts.push({ label: grid.getDisplayNameForColumn(c, null), value: grid.getCellValue(rowNode, c.colId), rowId: rowNode.id ?? undefined });
      }
    }
    return {
      kind: cellFormula ? 'formula' : 'expression', value, method: formula, parts, count,
      summary: `${cellFormula ? 'Formula' : 'Column formula'} ${formula} = ${fmtNum(value)}`,
    };
  }

  if (value == null || value === '') return null;
  return { kind: 'entered', value, summary: `${fmtNum(value)} is the value in the data, not worked out by the grid`, parts: [], count: 0 };
}

function collectLeaves<T>(n: RowNode<T>): RowNode<T>[] {
  const out: RowNode<T>[] = [];
  const walk = (x: RowNode<T>) => {
    for (const k of x.childrenAfterFilter) {
      if (k.data !== undefined && !k.group) out.push(k);
      if (k.childrenAfterFilter.length) walk(k);
    }
  };
  if (n.data !== undefined && !n.childrenAfterFilter.length) return [n];
  walk(n);
  return out;
}

/** A panel next to the cell with the explanation (Escape or the close button dismisses it). */
function showExplanation<T>(grid: Grid<T>, node: RowNode<T>, col: Column<T>, ex: CellExplanation): HTMLElement {
  grid.eRoot.querySelector('.agr-explain')?.remove();
  const panel = document.createElement('div');
  panel.className = 'agr-explain';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', grid.t('explainTitle', 'How this number is worked out'));
  panel.tabIndex = -1;
  const h = document.createElement('div');
  h.className = 'agr-explain-head';
  const title = document.createElement('strong');
  title.textContent = grid.t('explainTitle', 'How this number is worked out');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'agr-explain-close';
  close.setAttribute('aria-label', grid.t('close', 'Close'));
  close.textContent = '×';
  h.append(title, close);
  const sum = document.createElement('p');
  sum.className = 'agr-explain-summary';
  sum.textContent = ex.summary;
  panel.append(h, sum);
  if (ex.parts.length) {
    const table = document.createElement('table');
    table.className = 'agr-explain-table';
    for (const p of ex.parts) {
      const tr = document.createElement('tr');
      const a = document.createElement('td');
      a.textContent = p.label;
      const b = document.createElement('td');
      b.textContent = fmtNum(p.value);
      b.className = 'agr-explain-num';
      tr.append(a, b);
      if (p.rowId) {
        tr.tabIndex = 0;
        tr.title = grid.t('explainGoToRow', 'Go to this row');
        const go = () => {
          const target = grid.getRowNode(p.rowId!);
          if (!target) return;
          for (let q = target.parent; q; q = q.parent) if (q.group && !q.expanded) grid.setRowNodeExpanded(q, true);
          if (target.rowIndex != null) {
            grid.ensureIndexVisible(target.rowIndex);
            grid.setFocusedCell(target.rowIndex, col.colDef.pivotValueColumn ? (col.colDef.pivotValueColumn as Column<T>).colId : col.colId);
          }
        };
        tr.addEventListener('click', go);
        tr.addEventListener('keydown', (e) => e.key === 'Enter' && go());
      }
      table.append(tr);
    }
    panel.append(table);
    if (ex.count > ex.parts.length) {
      const more = document.createElement('p');
      more.className = 'agr-explain-more';
      more.textContent = grid.t('explainMore', 'and {0} more', [(ex.count - ex.parts.length).toLocaleString()]);
      panel.append(more);
    }
  }
  if (ex.checks) {
    const c = document.createElement('p');
    c.className = 'agr-explain-check';
    c.textContent = ex.checks;
    panel.append(c);
  }
  const remove = () => {
    panel.remove();
    const cell = node.rowIndex != null ? grid.eRoot.querySelector<HTMLElement>(`.agr-row[data-row-index="${node.rowIndex}"] [data-col-id="${cssEscape(col.colId)}"]`) : null;
    cell?.focus?.();
  };
  close.addEventListener('click', remove);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      remove();
    }
  });
  // next to the cell
  grid.eRoot.append(panel);
  const cell = grid.eRoot.querySelector<HTMLElement>(`.agr-row[data-row-index="${node.rowIndex}"] [data-col-id="${col.colId.replace(/"/g, '\\"')}"]`);
  const root = grid.eRoot.getBoundingClientRect();
  const r = cell?.getBoundingClientRect();
  if (r && r.width) {
    panel.style.left = `${Math.max(4, Math.min(r.left - root.left, root.width - 340))}px`;
    panel.style.top = `${r.bottom - root.top + 4}px`;
  }
  panel.focus({ preventScroll: true });
  grid.announce(ex.summary);
  return panel;
}

/* ------------------------------------------------------------------ *
 * Compare with a snapshot (reconciliation)
 * ------------------------------------------------------------------ */

export interface ComparisonOptions<T> {
  /** The id of a baseline row (default: the grid's getRowId, else the `id` field). */
  getRowId?: (data: T) => string;
  /** Columns to compare (default: every column with a field). */
  columns?: string[];
  /** Numbers closer than this count as equal: one number, or per column. */
  tolerance?: number | Record<string, number>;
  /** Show the removed rows at the bottom of the grid (default true). */
  showRemoved?: boolean;
}

export interface CellChange { rowId: string; colId: string; before: unknown; after: unknown }
export interface ComparisonResult<T> {
  added: string[];
  removed: T[];
  changed: CellChange[];
  /** Rows with at least one changed cell. */
  changedRows: number;
  unchanged: number;
}

interface ComparisonState<T> {
  result: ComparisonResult<T>;
  byCell: Map<string, CellChange>;
  added: Set<string>;
  pinned: T[];
}

const key = (r: string, c: string) => `${r}\u0001${c}`;

function sameValue(a: unknown, b: unknown, tol: number): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === 'object' || typeof b === 'object') return safeJson(a) === safeJson(b);
  return String(a) === String(b);
}

/* ------------------------------------------------------------------ *
 * Module
 * ------------------------------------------------------------------ */

declare module '@aurum-grid/core' {
  interface Grid<T> {
    /** Aurum Grid extra: how a cell's value is worked out (totals, pivot cells, formulas). */
    explainCell(params: { rowNode: RowNode<T>; colKey: string | Column<T>; limit?: number }): CellExplanation | null;
    /** Aurum Grid extra: show the explanation next to the cell. */
    showCellExplanation(params: { rowNode: RowNode<T>; colKey: string | Column<T> }): void;
    /** Aurum Grid extra: compare the grid with earlier data; marks added, removed and changed cells. */
    compareWith(baseline: T[], options?: ComparisonOptions<T>): ComparisonResult<T>;
    /** The current comparison, or null. */
    getComparison(): ComparisonResult<T> | null;
    /** Stop comparing and remove the marks. */
    clearComparison(): void;
    /** The differences as CSV (row id, column, before, after; added and removed rows too). */
    getComparisonCsv(): string;
  }
  interface GridOptions<T> {
    /** Hide "Explain this number" from the context menu. */
    suppressExplainCell?: boolean;
    /** A comparison started, changed (rows edited) or stopped (comparison: null). */
    onComparisonChanged?: (event: { comparison: ComparisonResult<T> | null }) => void;
  }
}

export const InsightsModule: GridModule = {
  name: 'InsightsModule',
  install(grid: Grid<any>) {
    let cmp: ComparisonState<any> | null = null;
    let cmpOpts: ComparisonOptions<any> = {};
    let baseline: any[] = [];
    const explainable = (n: RowNode<any> | null | undefined, c: Column<any> | null | undefined) => {
      if (!n || !c || grid.options.suppressExplainCell) return false;
      const ex = explainCell(grid, n, c, 1);
      return !!ex && ex.kind !== 'entered';
    };
    const menu = (p: { node?: RowNode<any> | null; column?: Column<any> | null }) => {
      const items: Array<{ name: string; icon?: string; action: () => void }> = [];
      if (explainable(p.node, p.column)) items.push({ name: grid.t('explainCell', 'Explain this number'), icon: 'info', action: () => api.showCellExplanation({ rowNode: p.node!, colKey: p.column! }) });
      const ch = cmp && p.node?.id && p.column ? cmp.byCell.get(key(p.node.id, p.column.colId)) : undefined;
      if (ch) items.push({ name: grid.t('compareWas', 'Was {0}', [fmtNum(ch.before)]), action: () => undefined });
      return items;
    };
    const cellClass = (n: RowNode<any>, c: Column<any>) => {
      if (!cmp || !n.id) return null;
      if (cmp.added.has(n.id)) return 'agr-diff-added';
      if (n.rowPinned && cmp.pinned.includes(n.data)) return 'agr-diff-removed';
      return cmp.byCell.has(key(n.id, c.colId)) ? 'agr-diff-changed' : null;
    };
    const tooltip = (n: RowNode<any>, c: Column<any>) => {
      const ch = cmp && n.id ? cmp.byCell.get(key(n.id, c.colId)) : undefined;
      return ch ? grid.t('compareWasTooltip', 'Was {0}', [fmtNum(ch.before)]) : null;
    };
    const status = () => (cmp ? [{ label: grid.t('compareChanges', 'Changes'), value: `${cmp.result.changed.length} cells · +${cmp.result.added.length} / −${cmp.result.removed.length} rows` }] : []);
    const rowIdOf = (d: any) => (cmpOpts.getRowId ? cmpOpts.getRowId(d) : grid.options.getRowId ? grid.options.getRowId({ data: d, level: 0, parentKeys: [], api: grid, context: grid.options.context } as never) : String(d?.id ?? ''));
    const run = (): ComparisonResult<any> => {
      const before = new Map<string, any>();
      for (const d of baseline) before.set(rowIdOf(d), d);
      const cols = (cmpOpts.columns?.map((c) => grid.getColumn(c)).filter(Boolean) as Column<any>[] | undefined) ?? grid.getColumns().filter((c) => c.colDef.field && !c.isAutoGroup);
      const tolFor = (c: string) => (typeof cmpOpts.tolerance === 'number' ? cmpOpts.tolerance : cmpOpts.tolerance?.[c] ?? 0);
      const changed: CellChange[] = [];
      const added: string[] = [];
      const seen = new Set<string>();
      let changedRows = 0;
      let unchanged = 0;
      grid.forEachNode((n) => {
        if (n.data === undefined || n.group && n.data === undefined) return;
        const id = n.id ?? rowIdOf(n.data);
        seen.add(id);
        const old = before.get(id);
        if (!old) {
          added.push(id);
          return;
        }
        let any = false;
        for (const c of cols) {
          const field = c.colDef.field!;
          const a = field.split('.').reduce((o: any, k) => o?.[k], old);
          const b = grid.getCellValue(n, c.colId);
          const bRaw = field.split('.').reduce((o: any, k) => o?.[k], n.data);
          if (!sameValue(a, bRaw, tolFor(c.colId)) && !sameValue(a, b, tolFor(c.colId))) {
            changed.push({ rowId: id, colId: c.colId, before: a, after: bRaw });
            any = true;
          }
        }
        if (any) changedRows++;
        else unchanged++;
      });
      const removed = baseline.filter((d) => !seen.has(rowIdOf(d)));
      const result = { added, removed, changed, changedRows, unchanged };
      cmp = { result, byCell: new Map(changed.map((c) => [key(c.rowId, c.colId), c])), added: new Set(added), pinned: cmpOpts.showRemoved === false ? [] : removed };
      return result;
    };
    let ownPinned: any[] = [];
    const applyPinned = () => {
      const current = (grid.getGridOption('pinnedBottomRowData') as any[] | undefined) ?? [];
      const others = current.filter((r) => !ownPinned.includes(r));
      ownPinned = cmp?.pinned ?? [];
      grid.setGridOption('pinnedBottomRowData', [...others, ...ownPinned]);
    };
    let live = false;
    const onChange = () => {
      if (!cmp || !live) return;
      run();
      grid.refreshCells({ force: true });
      grid.renderStatusBar();
      grid.dispatch('comparisonChanged' as never, { comparison: cmp.result } as never);
    };
    const offs = (['cellValueChanged', 'rowDataUpdated'] as const).map((t) => grid.addEventListener(t as never, onChange));
    const api = {
      explainCell: (p: { rowNode: RowNode<any>; colKey: string | Column<any>; limit?: number }) => explainCell(grid, p.rowNode, p.colKey, p.limit),
      showCellExplanation(p: { rowNode: RowNode<any>; colKey: string | Column<any> }) {
        const col = typeof p.colKey === 'string' ? grid.getColumn(p.colKey) : p.colKey;
        const ex = col ? explainCell(grid, p.rowNode, col) : null;
        if (ex && col) showExplanation(grid, p.rowNode, col, ex);
      },
      compareWith(data: any[], opts: ComparisonOptions<any> = {}) {
        baseline = data.slice();
        cmpOpts = opts;
        const r = run();
        live = true;
        applyPinned();
        grid.refreshCells({ force: true });
        grid.renderStatusBar();
        grid.dispatch('comparisonChanged' as never, { comparison: r } as never);
        return r;
      },
      getComparison: () => cmp?.result ?? null,
      clearComparison() {
        cmp = null;
        live = false;
        applyPinned();
        grid.refreshCells({ force: true });
        grid.renderStatusBar();
        grid.dispatch('comparisonChanged' as never, { comparison: null } as never);
      },
      getComparisonCsv(): string {
        if (!cmp) return '';
        const t = (v: unknown) => (v == null ? '' : v instanceof Date ? isoDate(v) : String(v));
        // toCsv quotes as needed and neutralises spreadsheet formulas (= + - @ at the start)
        const rows: string[][] = [['Change', 'Row', 'Column', 'Before', 'After']];
        for (const c of cmp.result.changed) rows.push(['changed', c.rowId, grid.getDisplayNameForColumn(grid.getColumn(c.colId)!, null), t(c.before), t(c.after)]);
        for (const id of cmp.result.added) rows.push(['added', id, '', '', '']);
        for (const d of cmp.result.removed) rows.push(['removed', rowIdOf(d), '', '', '']);
        return toCsv(rows);
      },
    };
    Object.assign(grid, api);
    grid.hooks.contextMenuItems.add(menu as never);
    grid.hooks.cellClass.add(cellClass as never);
    grid.hooks.statusBarItems.add(status);
    const g = grid as unknown as { hooks: { cellTooltip?: Set<(n: RowNode<any>, c: Column<any>) => string | null> } };
    g.hooks.cellTooltip?.add(tooltip);
    return () => {
      offs.forEach((f) => f());
      grid.hooks.contextMenuItems.delete(menu as never);
      grid.hooks.cellClass.delete(cellClass as never);
      grid.hooks.statusBarItems.delete(status);
      g.hooks.cellTooltip?.delete(tooltip);
      grid.eRoot.querySelector('.agr-explain')?.remove();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
