/**
 * Natural-language grid commands ("only EMEA", "desk FX or Rates, sort by pnl desc",
 * "top 10 P&L", "group by desk", "reset view"). Parsing is deterministic and local;
 * anything that isn't a grid command is reported as a question so the UI can route it
 * to the Copilot instead of failing silently.
 */

export interface CommandColumn {
  field: string;
  headerName?: string;
  type: 'number' | 'text' | 'date' | 'set';
  /** Known values for set-like columns (used to recognise "EMEA", "FX", …). */
  values?: string[];
  synonyms?: string[];
}

export type GridAction =
  | { type: 'reset' }
  | { type: 'filterIn'; field: string; values: string[] }
  | { type: 'filterNumber'; field: string; op: 'greaterThan' | 'lessThan' | 'greaterThanOrEqual' | 'lessThanOrEqual' | 'equals'; value: number }
  | { type: 'sort'; field: string; dir: 'asc' | 'desc' }
  | { type: 'group'; fields: string[] }
  | { type: 'ungroup' }
  | { type: 'top'; field: string; n: number; dir: 'asc' | 'desc' }
  | { type: 'quickFilter'; text: string }
  | { type: 'select'; what: 'all' | 'none' };

export interface ParsedCommand {
  kind: 'command' | 'question' | 'empty';
  actions: GridAction[];
  /** Human-readable description of each action, e.g. "desk is FX or Rates". */
  descriptions: string[];
  /** Set for "total P&L by region"-style requests: also worth answering in words. */
  summary?: { measure: string; dimension: string; agg: 'sum' | 'avg' | 'count' };
  text: string;
}

const STOP = new Set(['only', 'show', 'just', 'filter', 'where', 'in', 'for', 'is', 'are', 'the', 'me', 'trades', 'rows', 'records', 'with', 'to', 'of', 'all', 'please', 'and', 'or', 'from', 'on', 'keep', 'display', 'list', 'a', 'an', 'by', 'desks', 'regions']);
const QUESTION = /^(which|what|who|whom|how|why|when|where|is|are|does|do|did|can|could|should|would|will|compare|explain|summari[sz]e|describe|tell|give|find out|analy[sz]e|forecast|predict)\b/;
const SYN: Record<string, string[]> = {
  pnl: ['p&l', 'pnl', 'p and l', 'profit', 'profits', 'money', 'pl', 'p/l'],
  notional: ['notional', 'size', 'exposure'],
  quantity: ['quantity', 'qty', 'volume'],
  price: ['price', 'px'],
  tradeDate: ['date', 'trade date'],
  currency: ['currency', 'ccy'],
};

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function fieldNames(c: CommandColumn): string[] {
  const out = new Set<string>([norm(c.field), norm(c.field.replace(/([a-z])([A-Z])/g, '$1 $2'))]);
  if (c.headerName) out.add(norm(c.headerName));
  for (const s of c.synonyms ?? []) out.add(norm(s));
  for (const s of SYN[c.field] ?? []) out.add(s);
  return [...out].filter(Boolean).sort((a, b) => b.length - a.length);
}

export function resolveField(text: string, columns: CommandColumn[], prefer?: CommandColumn['type']): CommandColumn | undefined {
  const t = ` ${norm(text)} `;
  let best: { c: CommandColumn; len: number } | undefined;
  for (const c of columns) {
    if (prefer && c.type !== prefer) continue;
    for (const n of fieldNames(c)) {
      if (new RegExp(`(^|[^a-z0-9&])${esc(n)}($|[^a-z0-9&])`).test(t) && (!best || n.length > best.len)) best = { c, len: n.length };
    }
  }
  return best?.c;
}

function defaultMeasure(columns: CommandColumn[]): CommandColumn | undefined {
  return columns.find((c) => c.type === 'number' && /pnl|profit/i.test(c.field)) ?? columns.find((c) => c.type === 'number');
}

function parseNumber(raw: string, unit?: string): number {
  const n = Number(raw.replace(/,/g, ''));
  const mult = unit ? ({ k: 1e3, m: 1e6, mm: 1e6, b: 1e9, bn: 1e9 } as Record<string, number>)[unit.toLowerCase()] ?? 1 : 1;
  return n * mult;
}

function splitClauses(text: string): string[] {
  return text
    .split(/\s*(?:[,;]|\bthen\b|\band then\b|\band (?=sort|group|order|top|bottom|show|only)\b)\s*/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

export function parseGridCommand(input: string, columns: CommandColumn[]): ParsedCommand {
  const text = input.trim().slice(0, 300);
  const out: ParsedCommand = { kind: 'empty', actions: [], descriptions: [], text };
  if (!text) return out;
  const lower = norm(text);
  if (QUESTION.test(lower) || /\?\s*$/.test(text)) {
    out.kind = 'question';
    return out;
  }
  const label = (c: CommandColumn) => c.headerName ?? c.field;
  let understood = 0;
  const clauses = splitClauses(text);
  // "Total P&L by region", "average price by desk"
  const agg = /^(total|sum of|sum|average|avg|mean|count of|count|number of)\s+(.+?)\s+(?:by|per)\s+(.+)$/i.exec(text.trim());
  if (agg) {
    const dim = resolveField(agg[3], columns.filter((c) => c.type !== 'number'));
    const kind = /avg|average|mean/i.test(agg[1]) ? 'avg' : /count|number/i.test(agg[1]) ? 'count' : 'sum';
    const measure = kind === 'count' ? undefined : resolveField(agg[2], columns, 'number') ?? defaultMeasure(columns);
    if (dim) {
      out.actions.push({ type: 'group', fields: [dim.field] });
      out.descriptions.push(`grouped by ${label(dim)}`);
      out.summary = { measure: measure?.field ?? '', dimension: dim.field, agg: kind };
      out.kind = 'command';
      return out;
    }
  }
  for (const clause of clauses) {
    const c = norm(clause);
    if (/^(reset( view)?|clear( all| filters| view)?|show all|start over|undo all)$/.test(c)) {
      out.actions.push({ type: 'reset' });
      out.descriptions.push('reset filters, sorting and grouping');
      understood++;
      continue;
    }
    if (/^(select all|select everything)$/.test(c)) {
      out.actions.push({ type: 'select', what: 'all' });
      out.descriptions.push('selected all visible rows');
      understood++;
      continue;
    }
    if (/^(clear selection|deselect( all)?|select none)$/.test(c)) {
      out.actions.push({ type: 'select', what: 'none' });
      out.descriptions.push('cleared the selection');
      understood++;
      continue;
    }
    if (/^(ungroup|no grouping|remove grouping|clear grouping)$/.test(c)) {
      out.actions.push({ type: 'ungroup' });
      out.descriptions.push('removed grouping');
      understood++;
      continue;
    }
    let m = /^(?:search|find|look for|containing)\s+["']?(.+?)["']?$/.exec(c);
    if (m) {
      out.actions.push({ type: 'quickFilter', text: m[1] });
      out.descriptions.push(`searched for "${m[1]}"`);
      understood++;
      continue;
    }
    m = /\bgroup(?:ed)?\s+by\s+(.+)$/.exec(c);
    if (m) {
      const fields = m[1].split(/\s*(?:,|\band\b|\bthen\b)\s*/).map((p) => resolveField(p, columns)).filter((x): x is CommandColumn => !!x);
      if (fields.length) {
        out.actions.push({ type: 'group', fields: fields.map((f) => f.field) });
        out.descriptions.push(`grouped by ${fields.map(label).join(' then ')}`);
        understood++;
        continue;
      }
    }
    m = /\b(?:sort|order|rank)(?:ed)?\s+(?:by\s+)?(.+?)(?:\s+(asc|ascending|desc|descending|high(?:est)?\s+first|low(?:est)?\s+first|largest first|smallest first))?$/.exec(c);
    if (m) {
      const f = resolveField(m[1], columns);
      if (f) {
        const dir: 'asc' | 'desc' = m[2] ? (/asc|low|small/.test(m[2]) ? 'asc' : 'desc') : f.type === 'number' ? 'desc' : 'asc';
        out.actions.push({ type: 'sort', field: f.field, dir });
        out.descriptions.push(`sorted by ${label(f)} ${dir === 'asc' ? 'ascending' : 'descending'}`);
        understood++;
        continue;
      }
    }
    m = /^(top|bottom|best|worst|largest|smallest|biggest)\s*(\d{1,4})?\s*(?:by\s+)?(.*)$/.exec(c);
    if (m) {
      const f = (m[3] && resolveField(m[3], columns, 'number')) || defaultMeasure(columns);
      if (f) {
        const n = Math.max(1, Math.min(5000, Number(m[2] ?? 10)));
        const dir: 'asc' | 'desc' = /bottom|worst|smallest/.test(m[1]) ? 'asc' : 'desc';
        out.actions.push({ type: 'top', field: f.field, n, dir });
        out.descriptions.push(`${dir === 'desc' ? 'top' : 'bottom'} ${n} by ${label(f)}`);
        understood++;
        continue;
      }
    }
    if (/\b(losing|losses|loss making|loss-making|negative p&?l|in the red|unprofitable)\b/.test(c)) {
      const f = defaultMeasure(columns);
      if (f) {
        out.actions.push({ type: 'filterNumber', field: f.field, op: 'lessThan', value: 0 });
        out.descriptions.push(`${label(f)} below 0`);
        understood++;
        continue;
      }
    }
    if (/\b(winning|winners|profitable|positive p&?l|in the black)\b/.test(c)) {
      const f = defaultMeasure(columns);
      if (f) {
        out.actions.push({ type: 'filterNumber', field: f.field, op: 'greaterThan', value: 0 });
        out.descriptions.push(`${label(f)} above 0`);
        understood++;
        continue;
      }
    }
    m = /^(.*?)\s*(>=|<=|>|<|=|over|above|more than|greater than|at least|under|below|less than|at most)\s*[$£€]?\s*(-?[\d,]*\.?\d+)\s*(k|m|mm|bn|b)?\b/.exec(c);
    if (m) {
      const f = (m[1] && resolveField(m[1], columns, 'number')) || defaultMeasure(columns);
      if (f) {
        const opMap: Record<string, 'greaterThan' | 'lessThan' | 'greaterThanOrEqual' | 'lessThanOrEqual' | 'equals'> = {
          '>': 'greaterThan', over: 'greaterThan', above: 'greaterThan', 'more than': 'greaterThan', 'greater than': 'greaterThan',
          '<': 'lessThan', under: 'lessThan', below: 'lessThan', 'less than': 'lessThan',
          '>=': 'greaterThanOrEqual', 'at least': 'greaterThanOrEqual', '<=': 'lessThanOrEqual', 'at most': 'lessThanOrEqual', '=': 'equals',
        };
        const op = opMap[m[2]];
        const value = parseNumber(m[3], m[4]);
        out.actions.push({ type: 'filterNumber', field: f.field, op, value });
        const sym = { greaterThan: '>', lessThan: '<', greaterThanOrEqual: '≥', lessThanOrEqual: '≤', equals: '=' }[op];
        out.descriptions.push(`${label(f)} ${sym} ${value.toLocaleString()}`);
        understood++;
        continue;
      }
    }
    // value filters: "only EMEA", "desk FX or Rates", "GBP and USD"
    const hits = new Map<CommandColumn, string[]>();
    const pos = new Map<string, number>();
    let rest = ` ${c} `;
    for (const col of columns) {
      if (!col.values?.length) continue;
      for (const v of [...col.values].sort((a, b) => b.length - a.length)) {
        const re = new RegExp(`(^|[^a-z0-9])${esc(norm(v))}(?=$|[^a-z0-9])`, 'g');
        const at = rest.search(re);
        if (at >= 0) {
          const arr = hits.get(col) ?? [];
          if (!arr.includes(v)) arr.push(v);
          hits.set(col, arr);
          pos.set(v, at);
          rest = rest.replace(re, (_m, p1: string) => `${p1}${' '.repeat(v.length)}`);
        }
      }
    }
    for (const arr of hits.values()) arr.sort((a, b) => (pos.get(a) ?? 0) - (pos.get(b) ?? 0));
    if (hits.size) {
      // drop column names and filler words; anything left means this wasn't a pure filter
      for (const col of hits.keys()) for (const n of fieldNames(col)) rest = rest.replace(new RegExp(`(^|[^a-z0-9])${esc(n)}(?=$|[^a-z0-9])`, 'g'), '$1 ');
      const leftovers = rest.split(/[^a-z0-9&]+/).filter((w) => w && !STOP.has(w));
      if (!leftovers.length) {
        for (const [col, vals] of hits) {
          out.actions.push({ type: 'filterIn', field: col.field, values: vals });
          out.descriptions.push(`${label(col)} is ${vals.join(' or ')}`);
        }
        understood++;
        continue;
      }
    }
    // nothing matched this clause
    out.kind = 'question';
    out.actions = [];
    out.descriptions = [];
    return out;
  }
  out.kind = understood ? 'command' : 'question';
  if (!understood) {
    out.actions = [];
    out.descriptions = [];
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Applying actions to a grid (structural typing — no hard dependency on core)
 * ------------------------------------------------------------------ */

export interface CommandGrid {
  getFilterModel(): Record<string, unknown>;
  setFilterModel(model: Record<string, unknown> | null): void;
  getSortModel(): Array<{ colId: string; sort: 'asc' | 'desc' }>;
  setSortModel(model: Array<{ colId: string; sort: 'asc' | 'desc' }>): void;
  setRowGroupColumns(ids: string[]): void;
  getRowGroupColumns(): Array<{ colId: string }>;
  setQuickFilter(text: string): void;
  addFilterHook(id: string, fn: ((node: any) => boolean) | null): void;
  getFilteredSortedLeaves(): Array<{ id: string; data?: unknown }>;
  getCellValue(node: any, colId: string): unknown;
  getDisplayedRowCount(): number;
  selectAllFiltered?(): void;
  deselectAll?(): void;
  getGridOption?(key: string): unknown;
  ensureIndexVisible?(i: number, pos?: 'top'): void;
}

export interface AppliedCommand {
  applied: string[];
  rowCount: number;
  /** Restore the grid to how it was before these actions. */
  undo: () => void;
}

const TOP_HOOK = 'ai-command-top';

export function applyGridActions(grid: CommandGrid, actions: GridAction[], descriptions: string[] = []): AppliedCommand {
  const before = {
    filter: grid.getFilterModel(),
    sort: grid.getSortModel(),
    group: grid.getRowGroupColumns().map((c) => c.colId),
    quick: String(grid.getGridOption?.('quickFilterText') ?? ''),
    top: (grid as unknown as { __aiTop?: Set<string> | null }).__aiTop ?? null,
  };
  const g = grid as unknown as { __aiTop?: Set<string> | null };
  const setTop = (ids: Set<string> | null) => {
    g.__aiTop = ids;
    grid.addFilterHook(TOP_HOOK, ids ? (node: { id: string }) => ids.has(node.id) : null);
  };
  let filter = { ...grid.getFilterModel() };
  let filterChanged = false;
  for (const a of actions) {
    switch (a.type) {
      case 'reset':
        filter = {};
        filterChanged = true;
        grid.setSortModel([]);
        grid.setRowGroupColumns([]);
        grid.setQuickFilter('');
        setTop(null);
        break;
      case 'filterIn':
        filter[a.field] = { filterType: 'set', values: a.values };
        filterChanged = true;
        break;
      case 'filterNumber':
        filter[a.field] = { filterType: 'number', type: a.op, filter: a.value };
        filterChanged = true;
        break;
      case 'sort':
        grid.setSortModel([{ colId: a.field, sort: a.dir }]);
        break;
      case 'group':
        grid.setRowGroupColumns(a.fields);
        break;
      case 'ungroup':
        grid.setRowGroupColumns([]);
        break;
      case 'quickFilter':
        grid.setQuickFilter(a.text);
        break;
      case 'select':
        if (a.what === 'all') grid.selectAllFiltered?.();
        else grid.deselectAll?.();
        break;
      case 'top': {
        if (filterChanged) {
          grid.setFilterModel(filter);
          filterChanged = false;
        }
        setTop(null);
        const leaves = grid.getFilteredSortedLeaves();
        const scored = leaves.map((n) => ({ id: n.id, v: Number(grid.getCellValue(n, a.field)) })).filter((x) => Number.isFinite(x.v));
        scored.sort((x, y) => (a.dir === 'desc' ? y.v - x.v : x.v - y.v));
        setTop(new Set(scored.slice(0, a.n).map((x) => x.id)));
        grid.setSortModel([{ colId: a.field, sort: a.dir }]);
        grid.ensureIndexVisible?.(0, 'top');
        break;
      }
    }
  }
  if (filterChanged) grid.setFilterModel(filter);
  return {
    applied: descriptions.length ? descriptions : actions.map((a) => a.type),
    rowCount: grid.getFilteredSortedLeaves().length,
    undo: () => {
      grid.setFilterModel(before.filter);
      grid.setSortModel(before.sort);
      grid.setRowGroupColumns(before.group);
      grid.setQuickFilter(before.quick);
      setTop(before.top);
    },
  };
}
