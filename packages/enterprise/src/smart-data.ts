/**
 * Aurum Grid Enterprise: tools end users see straight away.
 *
 *  · Colour rules     highlight values (greater than, between, top 10, duplicates…), data bars, colour scales
 *                      and icon sets, set up from the column menu with no code, saved with the grid's state
 *  · Column insights   one click shows a column's blanks, duplicates, spread and top values; click a value or a
 *                      bar to filter to it
 *  · Data check        finds blanks in required columns, duplicate keys, wrong types, stray spaces and outliers,
 *                      and takes you to each one
 */
import { isoDate, safeJson, contrastRatio, readableOn as coreReadableOn, type Column, type Grid, type GridModule, type MenuItemDef, type RowNode } from '@aurum-grid/core';
import { detectAnomalies } from './governance.js';

/* ================================================================== *
 * Colour rules
 * ================================================================== */

export interface FormatStyle {
  background?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

export type FormatCondition =
  | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual' | 'between' | 'equals' | 'notEquals'
  | 'contains' | 'notContains' | 'startsWith' | 'blank' | 'notBlank'
  | 'top' | 'bottom' | 'aboveAverage' | 'belowAverage' | 'duplicate' | 'unique';

export type FormatRule =
  | { id?: string; colId: string; type: FormatCondition; value?: unknown; value2?: unknown; /** top / bottom: how many (or percent). */ count?: number; percent?: boolean; style: FormatStyle; /** Colour the whole row, not just the cell. */ applyToRow?: boolean }
  | { id?: string; colId: string; type: 'dataBar'; color?: string }
  | { id?: string; colId: string; type: 'colorScale'; colors?: [string, string] | [string, string, string] }
  | { id?: string; colId: string; type: 'iconSet'; icons?: 'arrows' | 'traffic' | 'flags' };

const VISUAL = new Set(['dataBar', 'colorScale', 'iconSet']);
const STATE_KEY = 'formatRules';

interface ColStats {
  nums: number[];
  min: number;
  max: number;
  mean: number;
  sorted: number[];
  counts: Map<string, number>;
}

const isBlank = (v: unknown) => v == null || (typeof v === 'string' && v.trim() === '');
const asNum = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};
const keyOf = (v: unknown) => (v instanceof Date ? isoDate(v) : typeof v === 'object' && v ? safeJson(v) : String(v ?? ''));

/** Colours from rules (which can come from saved state or a shared link) must be plain colours, nothing else. */
function safeColor(c: unknown): string | undefined {
  if (typeof c !== 'string') return undefined;
  const v = c.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(v) || /^(rgb|rgba|hsl|hsla)\(\s*[\d.%\s,/+-]+\)$/i.test(v) || /^[a-z]{3,20}$/i.test(v)) return v;
  return undefined;
}

function hexToRgb(c: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].split('').map((x) => x + x).join('') : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a) ?? [255, 255, 255];
  const y = hexToRgb(b) ?? [0, 0, 0];
  const c = x.map((v, i) => Math.round(v + (y[i] - v) * Math.max(0, Math.min(1, t))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
const readableOn = (bg: string) => {
  const c = hexToRgb(bg);
  if (!c) return undefined;
  const l = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  return l < 0.55 ? '#ffffff' : '#111111';
};

/* ================================================================== *
 * Column insights
 * ================================================================== */

export interface ColumnProfile {
  colId: string;
  header: string;
  /** Rows looked at (after filters unless allRows). */
  rows: number;
  blanks: number;
  distinct: number;
  /** Values that appear more than once, and how many rows they cover. */
  duplicateValues: number;
  type: 'number' | 'text' | 'date' | 'boolean' | 'mixed' | 'empty';
  numbers?: { min: number; max: number; mean: number; median: number; sum: number; stdDev: number };
  /** Most common values, most common first (up to 8). */
  top: Array<{ value: unknown; label: string; count: number }>;
  /** Numbers only: 10 equal-width buckets. */
  histogram?: Array<{ from: number; to: number; count: number }>;
}

/* ================================================================== *
 * Data check
 * ================================================================== */

export interface DataQualityIssue {
  kind: 'blank' | 'duplicate' | 'type' | 'whitespace' | 'outlier';
  colId: string;
  rowIds: string[];
  message: string;
}
export interface DataQualityOptions {
  /** Columns that must not be blank (default: none; blanks are reported only for these). */
  required?: string[];
  /** Columns whose values must be unique (e.g. a trade id). */
  unique?: string[];
  /** Columns to look at (default: every column with a field). */
  columns?: string[];
  /** Flag numeric outliers (default true). */
  outliers?: boolean;
}

declare module '@aurum-grid/core' {
  interface GridOptions<T> {
    /** Colour rules applied when the grid is created (users can add their own from the column menu). */
    formatRules?: FormatRule[];
    /** Hide the "Colour rules", "Column insights" and "Check data" menu items. */
    suppressSmartDataMenu?: boolean;
  }
  interface Grid<T> {
    /** The colour rules in force. */
    getFormatRules(): FormatRule[];
    /** Replace every colour rule. */
    setFormatRules(rules: FormatRule[]): void;
    /** Add one rule; returns its id. */
    addFormatRule(rule: FormatRule): string;
    removeFormatRule(id: string): void;
    /** Open the colour rules panel for a column. */
    showFormatRules(colKey: string | Column<T>): void;
    /** Statistics for one column. */
    getColumnProfile(colKey: string | Column<T>, opts?: { allRows?: boolean }): ColumnProfile | null;
    /** Open the column insights panel. */
    showColumnProfile(colKey: string | Column<T>): void;
    /** Look for problems in the data. */
    checkDataQuality(opts?: DataQualityOptions): DataQualityIssue[];
    /** Run the data check and show the results in a panel (issues are also marked in the cells). */
    showDataQuality(opts?: DataQualityOptions): DataQualityIssue[];
    /** Remove the data check marks. */
    clearDataQuality(): void;
  }
}

/* ---------------- shared panel ---------------- */

function panelFor<T>(grid: Grid<T>, title: string, cls: string): { panel: HTMLElement; body: HTMLElement; close: () => void } {
  grid.eRoot.querySelectorAll('.agr-smart-panel').forEach((p) => p.remove());
  const panel = document.createElement('div');
  panel.className = `agr-explain agr-smart-panel ${cls}`;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);
  panel.tabIndex = -1;
  const head = document.createElement('div');
  head.className = 'agr-explain-head';
  const t = document.createElement('strong');
  t.textContent = title;
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'agr-explain-close';
  x.setAttribute('aria-label', grid.t('close', 'Close'));
  x.textContent = '×';
  head.append(t, x);
  const body = document.createElement('div');
  panel.append(head, body);
  // a click anywhere else closes it, like a menu
  const outside = (e: PointerEvent) => {
    if (!panel.contains(e.target as Node)) close();
  };
  const close = () => {
    panel.remove();
    document.removeEventListener('pointerdown', outside, true);
  };
  setTimeout(() => panel.isConnected && document.addEventListener('pointerdown', outside, true), 0);
  x.addEventListener('click', close);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  });
  grid.eRoot.append(panel);
  return { panel, body, close };
}

function placeUnderHeader<T>(grid: Grid<T>, panel: HTMLElement, col: Column<T> | null): void {
  const root = grid.eRoot.getBoundingClientRect();
  const hdr = col ? grid.eRoot.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${col.colId.replace(/"/g, '\\"')}"]`) : null;
  const r = hdr?.getBoundingClientRect();
  const w = Math.max(300, panel.offsetWidth || 340);
  panel.style.left = `${Math.max(4, Math.min((r && r.width ? r.left - root.left : 12), root.width - w - 8))}px`;
  panel.style.top = `${r && r.height ? r.bottom - root.top + 4 : 48}px`;
  panel.focus({ preventScroll: true });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

const fmtN = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 }));

/* ================================================================== *
 * Module
 * ================================================================== */

export const SmartDataModule: GridModule = {
  name: 'SmartDataModule',
  install(grid: Grid<any>) {
    let seq = 0;
    let rules: FormatRule[] = [];
    let stats = new Map<string, ColStats>();
    let dq: { byCell: Map<string, string>; issues: DataQualityIssue[] } | null = null;
    const colOf = (k: string | Column<any>) => (typeof k === 'string' ? grid.getColumn(k) : k) ?? null;
    const valueOf = (n: RowNode<any>, colId: string) => grid.getCellValue({ rowNode: n, colKey: colId });

    const leaves = (allRows = false) => {
      const out: RowNode<any>[] = [];
      if (allRows) grid.forEachLeafNode((n) => n.data !== undefined && out.push(n));
      else grid.forEachNodeAfterFilter((n) => !n.group && n.data !== undefined && out.push(n));
      return out;
    };

    const statsFor = (colId: string): ColStats => {
      let s = stats.get(colId);
      if (s) return s;
      const nums: number[] = [];
      const counts = new Map<string, number>();
      for (const n of leaves()) {
        const v = valueOf(n, colId);
        const x = asNum(v);
        if (x != null) nums.push(x);
        if (!isBlank(v)) counts.set(keyOf(v), (counts.get(keyOf(v)) ?? 0) + 1);
      }
      const sorted = [...nums].sort((a, b) => a - b);
      s = { nums, sorted, counts, min: sorted[0] ?? 0, max: sorted[sorted.length - 1] ?? 0, mean: nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0 };
      stats.set(colId, s);
      return s;
    };

    const matches = (r: Extract<FormatRule, { style: FormatStyle }>, v: unknown): boolean => {
      const s = statsFor(r.colId);
      const x = asNum(v);
      const a = asNum(r.value);
      const b = asNum(r.value2);
      const text = String(v ?? '').toLowerCase();
      const needle = String(r.value ?? '').toLowerCase();
      switch (r.type) {
        case 'greaterThan': return x != null && a != null && x > a;
        case 'greaterThanOrEqual': return x != null && a != null && x >= a;
        case 'lessThan': return x != null && a != null && x < a;
        case 'lessThanOrEqual': return x != null && a != null && x <= a;
        case 'between': return x != null && a != null && b != null && x >= Math.min(a, b) && x <= Math.max(a, b);
        case 'equals': return x != null && a != null ? x === a : text === needle;
        case 'notEquals': return x != null && a != null ? x !== a : text !== needle;
        case 'contains': return !!needle && text.includes(needle);
        case 'notContains': return !needle || !text.includes(needle);
        case 'startsWith': return !!needle && text.startsWith(needle);
        case 'blank': return isBlank(v);
        case 'notBlank': return !isBlank(v);
        case 'aboveAverage': return x != null && s.nums.length > 0 && x > s.mean;
        case 'belowAverage': return x != null && s.nums.length > 0 && x < s.mean;
        case 'top':
        case 'bottom': {
          if (x == null || !s.sorted.length) return false;
          const k = Math.max(1, r.percent ? Math.ceil((s.sorted.length * (r.count ?? 10)) / 100) : r.count ?? 10);
          if (r.type === 'top') return x >= s.sorted[Math.max(0, s.sorted.length - k)];
          return x <= s.sorted[Math.min(s.sorted.length - 1, k - 1)];
        }
        case 'duplicate': return !isBlank(v) && (s.counts.get(keyOf(v)) ?? 0) > 1;
        case 'unique': return !isBlank(v) && (s.counts.get(keyOf(v)) ?? 0) === 1;
      }
      return false;
    };

    const styleOf = (st: FormatStyle): Record<string, string> => {
      const o: Record<string, string> = {};
      const bg = safeColor(st?.background);
      const fg = safeColor(st?.color);
      if (bg) {
        o.backgroundColor = bg;
        if (!fg) {
          const c = readableOn(bg);
          if (c) o.color = c;
        }
      }
      if (fg) o.color = fg;
      if (st?.bold) o.fontWeight = '700';
      if (st?.italic) o.fontStyle = 'italic';
      return o;
    };

    /** Rules restored with setState / initialState arrive in the module state. */
    const syncFromState = () => {
      const saved = grid.moduleState.get(STATE_KEY) as FormatRule[] | undefined;
      if (saved && saved !== rules) {
        rules = Array.isArray(saved) ? saved.filter((r) => r && typeof r === 'object' && typeof r.colId === 'string' && typeof r.type === 'string').slice(0, 200) : [];
        grid.moduleState.set(STATE_KEY, rules);
        invalidate();
      }
    };
    const cellStyle = (n: RowNode<any>, col: Column<any>): Record<string, string> | null => {
      syncFromState();
      if (!rules.length || n.group || n.data === undefined) return null;
      let out: Record<string, string> | null = null;
      for (const r of rules) {
        if (r.type === 'dataBar' || r.type === 'iconSet') {
          if (r.colId !== col.colId || r.type === 'iconSet') continue;
          const x = asNum(valueOf(n, col.colId));
          const s = statsFor(col.colId);
          if (x == null || !s.nums.length) continue;
          const lo = Math.min(0, s.min);
          const span = s.max - lo || 1;
          const pct = Math.max(2, Math.min(100, ((x - lo) / span) * 100));
          out = { ...(out ?? {}), '--agr-cf-bar': `${pct.toFixed(1)}%`, '--agr-cf-bar-color': safeColor(r.color) ?? (x < 0 ? '#e5534b' : '#3d8bfd') };
        } else if (r.type === 'colorScale') {
          if (r.colId !== col.colId) continue;
          const x = asNum(valueOf(n, col.colId));
          const s = statsFor(col.colId);
          if (x == null || s.max === s.min) continue;
          const cs = Array.isArray(r.colors) && (r.colors.length === 2 || r.colors.length === 3) && r.colors.every((c) => safeColor(c)) ? r.colors : ['#f8696b', '#ffeb84', '#63be7b'];
          const t = (x - s.min) / (s.max - s.min);
          const bg = cs.length === 3 ? (t < 0.5 ? mix(cs[0], cs[1], t * 2) : mix(cs[1], cs[2], (t - 0.5) * 2)) : mix(cs[0], cs[1], t);
          out = { ...(out ?? {}), backgroundColor: bg, color: readableOn(bg) ?? '' };
        } else {
          if (r.colId !== col.colId && !r.applyToRow) continue;
          if (r.applyToRow || r.colId === col.colId) {
            if (matches(r, valueOf(n, r.colId))) out = { ...(out ?? {}), ...styleOf(r.style) };
          }
        }
      }
      // rules combine (a row colour over a colour scale): keep text readable (WCAG AA, 4.5:1)
      if (out?.backgroundColor && out.color && contrastRatio(out.color, out.backgroundColor) < 4.5) out.color = coreReadableOn(out.backgroundColor);
      return out;
    };

    const cellClass = (n: RowNode<any>, col: Column<any>): string | null => {
      const cls: string[] = [];
      if (dq && n.id) {
        const m = dq.byCell.get(`${n.id}\u0001${col.colId}`);
        if (m) cls.push('agr-dq-flag');
      }
      if (rules.length && !n.group && n.data !== undefined) {
        for (const r of rules) {
          if (r.colId !== col.colId) continue;
          if (r.type === 'dataBar') {
            if (asNum(valueOf(n, col.colId)) != null) cls.push('agr-cf-bar');
          } else if (r.type === 'iconSet') {
            const x = asNum(valueOf(n, col.colId));
            const s = statsFor(col.colId);
            if (x == null || s.max === s.min) continue;
            const t = (x - s.min) / (s.max - s.min);
            const level = t >= 2 / 3 ? 'high' : t >= 1 / 3 ? 'mid' : 'low';
            cls.push(`agr-cf-icon agr-cf-icon-${r.icons === 'traffic' || r.icons === 'flags' ? r.icons : 'arrows'} agr-cf-${level}`);
          }
        }
      }
      return cls.length ? cls.join(' ') : null;
    };

    const tooltip = (n: RowNode<any>, col: Column<any>) => (dq && n.id ? dq.byCell.get(`${n.id}\u0001${col.colId}`) ?? null : null);

    const invalidate = () => {
      stats = new Map();
    };
    const apply = (next: FormatRule[], save = true) => {
      rules = next.map((r) => ({ ...r, id: r.id ?? `rule-${++seq}` }));
      invalidate();
      if (save) grid.moduleState.set(STATE_KEY, rules);
      grid.refreshCells({ force: true });
      grid.dispatch('formatRulesChanged' as never, { rules: [...rules] } as never);
    };

    /* ---------------- colour rules panel ---------------- */

    const conditionLabels: Array<[FormatCondition | 'dataBar' | 'colorScale' | 'iconSet', string]> = [
      ['greaterThan', grid.t('cfGreaterThan', 'Greater than')],
      ['lessThan', grid.t('cfLessThan', 'Less than')],
      ['between', grid.t('cfBetween', 'Between')],
      ['equals', grid.t('cfEquals', 'Equal to')],
      ['contains', grid.t('cfContains', 'Text contains')],
      ['top', grid.t('cfTop', 'Top values')],
      ['bottom', grid.t('cfBottom', 'Bottom values')],
      ['aboveAverage', grid.t('cfAboveAverage', 'Above average')],
      ['belowAverage', grid.t('cfBelowAverage', 'Below average')],
      ['duplicate', grid.t('cfDuplicate', 'Duplicate values')],
      ['blank', grid.t('cfBlank', 'Blank')],
      ['dataBar', grid.t('cfDataBar', 'Data bars')],
      ['colorScale', grid.t('cfColorScale', 'Colour scale')],
      ['iconSet', grid.t('cfIconSet', 'Icons (up / level / down)')],
    ];
    const describe = (r: FormatRule): string => {
      const label = conditionLabels.find(([k]) => k === r.type)?.[1] ?? r.type;
      if ('style' in r) {
        const v = r.type === 'between' ? `${r.value} – ${r.value2}` : r.type === 'top' || r.type === 'bottom' ? `${r.count ?? 10}${r.percent ? '%' : ''}` : r.value != null && r.value !== '' ? String(r.value) : '';
        return `${label}${v ? ` ${v}` : ''}${r.applyToRow ? ` · ${grid.t('cfWholeRow', 'whole row')}` : ''}`;
      }
      return label;
    };

    const showFormatRules = (colKey: string | Column<any>) => {
      const col = colOf(colKey);
      if (!col) return;
      const header = grid.getDisplayNameForColumn(col, null);
      const { panel, body } = panelFor(grid, grid.t('cfTitle', 'Colour rules: {0}', [header]), 'agr-cf-panel');
      const list = el('ul', { class: 'agr-cf-list' });
      const renderList = () => {
        list.replaceChildren();
        const mine = rules.filter((r) => r.colId === col.colId);
        if (!mine.length) list.append(el('li', { class: 'agr-cf-empty' }, grid.t('cfNone', 'No rules yet.')));
        for (const r of mine) {
          const li = el('li');
          const sw = el('span', { class: 'agr-cf-swatch', 'aria-hidden': 'true' });
          if ('style' in r) sw.style.background = r.style.background ?? 'transparent';
          else sw.classList.add(`agr-cf-swatch-${r.type}`);
          const del = el('button', { type: 'button', class: 'agr-cf-del', 'aria-label': grid.t('cfRemove', 'Remove rule') }, '×');
          del.addEventListener('click', () => {
            api.removeFormatRule(r.id!);
            renderList();
          });
          li.append(sw, el('span', {}, describe(r)), del);
          list.append(li);
        }
      };
      const form = el('form', { class: 'agr-cf-form' });
      const typeSel = el('select', { 'aria-label': grid.t('cfRuleType', 'Rule') });
      for (const [k, label] of conditionLabels) typeSel.append(el('option', { value: k }, label));
      const v1 = el('input', { type: 'text', 'aria-label': grid.t('cfValue', 'Value'), placeholder: grid.t('cfValue', 'Value') });
      const v2 = el('input', { type: 'text', 'aria-label': grid.t('cfValueTo', 'and'), placeholder: grid.t('cfValueTo', 'and') });
      const bg = el('input', { type: 'color', value: '#ffd966', 'aria-label': grid.t('cfFill', 'Fill colour') });
      const rowLbl = el('label', { class: 'agr-cf-row' });
      const rowChk = el('input', { type: 'checkbox' });
      rowLbl.append(rowChk, document.createTextNode(` ${grid.t('cfWholeRow', 'whole row')}`));
      const add = el('button', { type: 'submit', class: 'agr-cf-add' }, grid.t('cfAdd', 'Add rule'));
      const sync = () => {
        const t = typeSel.value;
        const visual = VISUAL.has(t);
        v1.hidden = visual || ['aboveAverage', 'belowAverage', 'duplicate', 'blank'].includes(t);
        v2.hidden = t !== 'between';
        bg.hidden = visual;
        rowLbl.hidden = visual;
        v1.placeholder = t === 'top' || t === 'bottom' ? grid.t('cfHowMany', 'How many (e.g. 10)') : grid.t('cfValue', 'Value');
      };
      typeSel.addEventListener('change', sync);
      sync();
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const t = typeSel.value as FormatRule['type'];
        if (VISUAL.has(t)) api.addFormatRule({ colId: col.colId, type: t } as FormatRule);
        else {
          const num = (s: string) => (s.trim() !== '' && Number.isFinite(Number(s)) ? Number(s) : s);
          const rule: Extract<FormatRule, { style: FormatStyle }> = { colId: col.colId, type: t as FormatCondition, style: { background: bg.value }, applyToRow: rowChk.checked || undefined };
          if (t === 'top' || t === 'bottom') rule.count = Number(v1.value) || 10;
          else if (!v1.hidden) rule.value = num(v1.value);
          if (t === 'between') rule.value2 = num(v2.value);
          api.addFormatRule(rule);
        }
        v1.value = '';
        v2.value = '';
        renderList();
      });
      form.append(typeSel, v1, v2, bg, rowLbl, add);
      body.append(list, form);
      renderList();
      placeUnderHeader(grid, panel, col);
    };

    /* ---------------- column insights ---------------- */

    const profile = (colKey: string | Column<any>, opts: { allRows?: boolean } = {}): ColumnProfile | null => {
      const col = colOf(colKey);
      if (!col) return null;
      const ns = leaves(opts.allRows);
      const counts = new Map<string, { value: unknown; count: number }>();
      const nums: number[] = [];
      let blanks = 0;
      const kinds = new Set<string>();
      for (const n of ns) {
        const v = valueOf(n, col.colId);
        if (isBlank(v)) {
          blanks++;
          continue;
        }
        kinds.add(v instanceof Date ? 'date' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : 'text');
        if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
        const k = keyOf(v);
        const c = counts.get(k);
        if (c) c.count++;
        else counts.set(k, { value: v, count: 1 });
      }
      const type: ColumnProfile['type'] = kinds.size === 0 ? 'empty' : kinds.size > 1 ? 'mixed' : ([...kinds][0] as ColumnProfile['type']);
      const label = (v: unknown) => (col.colDef.valueFormatter ? formatted(col, v) : v instanceof Date ? v.toLocaleDateString() : String(v));
      const top = [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 8).map((c) => ({ value: c.value, label: label(c.value), count: c.count }));
      const out: ColumnProfile = {
        colId: col.colId, header: grid.getDisplayNameForColumn(col, null), rows: ns.length, blanks, distinct: counts.size,
        duplicateValues: [...counts.values()].filter((c) => c.count > 1).length, type, top,
      };
      if (nums.length) {
        const sorted = [...nums].sort((a, b) => a - b);
        const sum = nums.reduce((a, b) => a + b, 0);
        const mean = sum / nums.length;
        const mid = Math.floor(sorted.length / 2);
        const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        const stdDev = Math.sqrt(nums.reduce((a, b) => a + (b - mean) ** 2, 0) / nums.length);
        out.numbers = { min: sorted[0], max: sorted[sorted.length - 1], mean, median, sum, stdDev };
        const lo = sorted[0];
        const hi = sorted[sorted.length - 1];
        const w = (hi - lo) / 10 || 1;
        out.histogram = Array.from({ length: 10 }, (_, i) => ({ from: lo + i * w, to: i === 9 ? hi : lo + (i + 1) * w, count: 0 }));
        for (const x of nums) out.histogram[Math.min(9, Math.floor((x - lo) / w))].count++;
      }
      return out;
    };
    const formatted = (col: Column<any>, v: unknown) => {
      const f = col.colDef.valueFormatter;
      try {
        if (typeof f === 'function') return f({ value: v, data: undefined, node: null, colDef: col.colDef, column: col, api: grid } as never);
      } catch {
        /* fall back to the raw value */
      }
      return String(v);
    };

    const filterTo = (col: Column<any>, model: Record<string, unknown>) => {
      const all = { ...(grid.getFilterModel() ?? {}) } as Record<string, unknown>;
      all[col.colId] = model;
      grid.setFilterModel(all as never);
    };

    const showColumnProfile = (colKey: string | Column<any>) => {
      const col = colOf(colKey);
      const p = col ? profile(col) : null;
      if (!col || !p) return;
      const { panel, body } = panelFor(grid, grid.t('ciTitle', 'Column insights: {0}', [p.header]), 'agr-ci-panel');
      const tiles = el('div', { class: 'agr-ci-tiles' });
      const tile = (label: string, value: string, warn = false) => {
        const t = el('div', { class: `agr-ci-tile${warn ? ' is-warn' : ''}` });
        t.append(el('span', { class: 'agr-ci-val' }, value), el('span', { class: 'agr-ci-lbl' }, label));
        tiles.append(t);
      };
      tile(grid.t('ciRows', 'Rows'), p.rows.toLocaleString());
      tile(grid.t('ciBlank', 'Blank'), p.blanks.toLocaleString(), p.blanks > 0);
      tile(grid.t('ciDistinct', 'Distinct'), p.distinct.toLocaleString());
      tile(grid.t('ciRepeated', 'Repeated values'), p.duplicateValues.toLocaleString());
      body.append(tiles);
      if (p.numbers) {
        const n = p.numbers;
        const dl = el('dl', { class: 'agr-ci-stats' });
        for (const [k, v] of [[grid.t('ciMin', 'Min'), n.min], [grid.t('ciMedian', 'Median'), n.median], [grid.t('ciMean', 'Average'), n.mean], [grid.t('ciMax', 'Max'), n.max], [grid.t('ciSum', 'Sum'), n.sum]] as Array<[string, number]>) {
          dl.append(el('dt', {}, k), el('dd', {}, fmtN(v)));
        }
        body.append(dl);
        const hist = el('div', { class: 'agr-ci-hist', role: 'list', 'aria-label': grid.t('ciDistribution', 'Distribution') });
        const peak = Math.max(1, ...p.histogram!.map((b) => b.count));
        for (const b of p.histogram!) {
          const bar = el('button', { type: 'button', class: 'agr-ci-bin', role: 'listitem', title: grid.t('ciBucket', '{0} to {1}: {2} rows', [fmtN(b.from), fmtN(b.to), b.count]) });
          bar.style.setProperty('--h', `${Math.max(3, (b.count / peak) * 100)}%`);
          bar.addEventListener('click', () => filterTo(col, { filterType: 'number', type: 'inRange', filter: b.from, filterTo: b.to }));
          hist.append(bar);
        }
        body.append(hist, el('p', { class: 'agr-explain-more' }, grid.t('ciClickBar', 'Click a bar to show only those rows.')));
      } else if (p.top.length) {
        const ul = el('ul', { class: 'agr-ci-top' });
        const peak = Math.max(1, ...p.top.map((t) => t.count));
        for (const t of p.top) {
          const li = el('li');
          const b = el('button', { type: 'button' });
          b.style.setProperty('--w', `${(t.count / peak) * 100}%`);
          b.append(el('span', { class: 'agr-ci-name' }, t.label), el('span', { class: 'agr-ci-count' }, t.count.toLocaleString()));
          b.addEventListener('click', () => {
            const kind = col.colDef.filter;
            filterTo(col, kind === 'set' || kind === 'agSetColumnFilter' ? { filterType: 'set', values: [t.value] } : { filterType: 'text', type: 'equals', filter: String(t.value) });
          });
          li.append(b);
          ul.append(li);
        }
        body.append(ul, el('p', { class: 'agr-explain-more' }, grid.t('ciClickValue', 'Click a value to show only those rows.')));
      }
      placeUnderHeader(grid, panel, col);
      grid.announce(grid.t('ciSummary', '{0}: {1} rows, {2} blank, {3} distinct', [p.header, p.rows, p.blanks, p.distinct]));
    };

    /* ---------------- data check ---------------- */

    const check = (opts: DataQualityOptions = {}): DataQualityIssue[] => {
      const cols = (opts.columns ?? grid.getColumns().filter((c) => c.colDef.field && !c.isAutoGroup && !c.isRowNumber).map((c) => c.colId))
        .map((id) => grid.getColumn(id)).filter((c): c is Column<any> => !!c);
      const ns = leaves(true);
      const issues: DataQualityIssue[] = [];
      const name = (c: Column<any>) => grid.getDisplayNameForColumn(c, null);
      for (const c of cols) {
        const blanks: string[] = [];
        const spaces: string[] = [];
        const wrongType: string[] = [];
        const seen = new Map<string, string[]>();
        let numeric = 0;
        let texty = 0;
        for (const n of ns) {
          const v = valueOf(n, c.colId);
          if (isBlank(v)) {
            blanks.push(n.id!);
            continue;
          }
          if (typeof v === 'string' && v !== v.trim()) spaces.push(n.id!);
          if (typeof v === 'number' || (typeof v === 'string' && asNum(v) != null)) numeric++;
          else texty++;
          const k = keyOf(typeof v === 'string' ? v.trim() : v);
          const list = seen.get(k);
          if (list) list.push(n.id!);
          else seen.set(k, [n.id!]);
        }
        if (opts.required?.includes(c.colId) && blanks.length) {
          issues.push({ kind: 'blank', colId: c.colId, rowIds: blanks, message: grid.t('dqBlank', '{0}: {1} blank values in a required column', [name(c), blanks.length]) });
        }
        if (opts.unique?.includes(c.colId)) {
          const dups = [...seen.values()].filter((l) => l.length > 1);
          if (dups.length) issues.push({ kind: 'duplicate', colId: c.colId, rowIds: dups.flat(), message: grid.t('dqDuplicate', '{0}: {1} values appear more than once', [name(c), dups.length]) });
        }
        // a mostly-number column with a few words in it (or the other way round)
        const total = numeric + texty;
        if (total >= 5 && (c.isNumeric || numeric / total >= 0.8) && texty > 0) {
          for (const n of ns) {
            const v = valueOf(n, c.colId);
            if (!isBlank(v) && !(typeof v === 'number' || (typeof v === 'string' && asNum(v) != null))) wrongType.push(n.id!);
          }
          issues.push({ kind: 'type', colId: c.colId, rowIds: wrongType, message: grid.t('dqType', '{0}: {1} values are not numbers', [name(c), wrongType.length]) });
        }
        if (spaces.length) issues.push({ kind: 'whitespace', colId: c.colId, rowIds: spaces, message: grid.t('dqSpaces', '{0}: {1} values start or end with spaces', [name(c), spaces.length]) });
      }
      if (opts.outliers !== false) {
        const byCol = new Map<string, string[]>();
        for (const a of detectAnomalies(grid, { columns: cols.filter((c) => c.isNumeric).map((c) => c.colId) })) {
          const l = byCol.get(a.colId) ?? [];
          l.push(a.rowId);
          byCol.set(a.colId, l);
        }
        for (const [colId, ids] of byCol) {
          const c = grid.getColumn(colId)!;
          issues.push({ kind: 'outlier', colId, rowIds: ids, message: grid.t('dqOutlier', '{0}: {1} unusually high or low values', [name(c), ids.length]) });
        }
      }
      return issues;
    };

    const goTo = (rowId: string, colId: string) => {
      const target = grid.getRowNode(rowId);
      if (!target) return;
      for (let q = target.parent; q; q = q.parent) if (q.group && !q.expanded) grid.setRowNodeExpanded(q, true);
      if (target.rowIndex != null) {
        grid.ensureIndexVisible(target.rowIndex);
        grid.setFocusedCell(target.rowIndex, colId);
      }
    };

    const showDataQuality = (opts: DataQualityOptions = {}) => {
      const issues = check(opts);
      const byCell = new Map<string, string>();
      for (const i of issues) for (const r of i.rowIds) byCell.set(`${r}\u0001${i.colId}`, i.message);
      dq = { byCell, issues };
      grid.refreshCells({ force: true });
      grid.renderStatusBar();
      const { panel, body, close } = panelFor(grid, grid.t('dqTitle', 'Data check'), 'agr-dq-panel');
      if (!issues.length) body.append(el('p', { class: 'agr-explain-summary' }, grid.t('dqClean', 'No problems found.')));
      else {
        body.append(el('p', { class: 'agr-explain-summary' }, grid.t('dqFound', '{0} problems found. Click one to go to the first row.', [issues.length])));
        const ul = el('ul', { class: 'agr-dq-list' });
        for (const i of issues) {
          const li = el('li');
          const b = el('button', { type: 'button', class: `agr-dq-item agr-dq-${i.kind}` }, i.message);
          b.addEventListener('click', () => i.rowIds[0] && goTo(i.rowIds[0], i.colId));
          li.append(b);
          ul.append(li);
        }
        body.append(ul);
      }
      const clear = el('button', { type: 'button', class: 'agr-cf-add' }, grid.t('dqClear', 'Clear marks'));
      clear.addEventListener('click', () => {
        api.clearDataQuality();
        close();
      });
      body.append(clear);
      placeUnderHeader(grid, panel, null);
      grid.announce(issues.length ? grid.t('dqFound', '{0} problems found. Click one to go to the first row.', [issues.length]) : grid.t('dqClean', 'No problems found.'));
      grid.dispatch('dataQualityChecked' as never, { issues } as never);
      return issues;
    };

    const api = {
      getFormatRules: () => rules.map((r) => ({ ...r })),
      setFormatRules: (next: FormatRule[]) => apply(next),
      addFormatRule(rule: FormatRule): string {
        const id = rule.id ?? `rule-${++seq}`;
        apply([...rules, { ...rule, id }]);
        return id;
      },
      removeFormatRule(id: string) {
        apply(rules.filter((r) => r.id !== id));
      },
      showFormatRules,
      getColumnProfile: profile,
      showColumnProfile,
      checkDataQuality: check,
      showDataQuality,
      clearDataQuality() {
        dq = null;
        grid.refreshCells({ force: true });
        grid.renderStatusBar();
      },
    };
    Object.assign(grid, api);

    const columnMenu = (col: Column<any>): MenuItemDef[] => {
      if (grid.options.suppressSmartDataMenu || col.isAutoGroup || col.isRowNumber) return [];
      return [
        { name: grid.t('ciMenu', 'Column insights'), icon: 'chart', action: () => showColumnProfile(col) },
        { name: grid.t('cfMenu', 'Colour rules…'), action: () => showFormatRules(col) },
      ];
    };
    const contextMenu = (): MenuItemDef[] => (grid.options.suppressSmartDataMenu ? [] : [{ name: grid.t('dqMenu', 'Check data'), action: () => showDataQuality() }]);
    const status = () => (dq ? [{ label: grid.t('dqTitle', 'Data check'), value: grid.t('dqIssues', '{0} problems', [dq.issues.length]) }] : []);

    grid.hooks.cellStyle.add(cellStyle as never);
    grid.hooks.cellClass.add(cellClass as never);
    grid.hooks.cellTooltip.add(tooltip as never);
    grid.hooks.columnMenuItems.add(columnMenu as never);
    grid.hooks.contextMenuItems.add(contextMenu as never);
    grid.hooks.statusBarItems.add(status);
    const offs = ['modelUpdated', 'cellValueChanged', 'rowDataUpdated', 'filterChanged'].map((e) => grid.addEventListener(e as never, invalidate));
    // rules from options, or saved in the grid's state
    const saved = grid.moduleState.get(STATE_KEY) as FormatRule[] | undefined;
    if (saved?.length || grid.options.formatRules?.length) apply(saved?.length ? saved : grid.options.formatRules!, !!saved?.length);
    const onOpts = (patch: Record<string, unknown>) => {
      if ('formatRules' in patch) apply((patch.formatRules as FormatRule[]) ?? []);
    };
    grid.hooks.optionsChanged.add(onOpts);
    return () => {
      offs.forEach((f) => f());
      grid.hooks.cellStyle.delete(cellStyle as never);
      grid.hooks.cellClass.delete(cellClass as never);
      grid.hooks.cellTooltip.delete(tooltip as never);
      grid.hooks.columnMenuItems.delete(columnMenu as never);
      grid.hooks.contextMenuItems.delete(contextMenu as never);
      grid.hooks.statusBarItems.delete(status);
      grid.hooks.optionsChanged.delete(onOpts);
      grid.eRoot.querySelectorAll('.agr-smart-panel').forEach((p) => p.remove());
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
