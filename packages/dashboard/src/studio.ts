/**
 * Studio: self-service reports on top of Aurum Grid dashboards.
 *
 *  - Data model: several data sources joined by relationships (many-to-one lookups).
 *  - Calculated fields: safe formulas such as `quantity * price` or `IF(pnl < 0, "Loss", "Profit")`
 *    (own parser — no eval, works under a strict Content-Security-Policy).
 *  - Reports: pages, each with its own widgets, layout and page-level filters.
 *  - Report tools an AI agent can call (same shape as @aurum-grid/ai AgentTool).
 */
import { runQuery, matchFilter, addItem, compact, type Row, type QueryFilter, type LayoutItem, type WidgetConfig, type Agg } from './index.js';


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

/* ------------------------------------------------------------------ *
 * Calculated fields — a small, safe expression language
 * ------------------------------------------------------------------ */

type Tok = { t: 'num' | 'str' | 'id' | 'op' | 'lp' | 'rp' | 'comma'; v: string };
type Ast =
  | { k: 'lit'; v: unknown }
  | { k: 'ref'; name: string }
  | { k: 'un'; op: string; a: Ast }
  | { k: 'bin'; op: string; a: Ast; b: Ast }
  | { k: 'call'; fn: string; args: Ast[] };

export class FormulaSyntaxError extends Error {}

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) { let j = i + 1; while (j < src.length && /[0-9.]/.test(src[j])) j++; out.push({ t: 'num', v: src.slice(i, j) }); i = j; continue; }
    if (c === '"' || c === "'") { const j = src.indexOf(c, i + 1); if (j < 0) throw new FormulaSyntaxError('Unclosed text'); out.push({ t: 'str', v: src.slice(i + 1, j) }); i = j + 1; continue; }
    if (c === '[') { const j = src.indexOf(']', i + 1); if (j < 0) throw new FormulaSyntaxError('Unclosed [field]'); out.push({ t: 'id', v: src.slice(i + 1, j).trim() }); i = j + 1; continue; }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++; out.push({ t: 'id', v: src.slice(i, j) }); i = j; continue; }
    const two = src.slice(i, i + 2);
    if (['>=', '<=', '!=', '<>', '=='].includes(two)) { out.push({ t: 'op', v: two === '<>' ? '!=' : two === '==' ? '=' : two }); i += 2; continue; }
    if ('+-*/%<>=&'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    if (c === '(') { out.push({ t: 'lp', v: c }); i++; continue; }
    if (c === ')') { out.push({ t: 'rp', v: c }); i++; continue; }
    if (c === ',') { out.push({ t: 'comma', v: c }); i++; continue; }
    throw new FormulaSyntaxError(`Unexpected "${c}"`);
  }
  return out;
}

function parseExpr(tokens: Tok[]): Ast {
  let p = 0;
  const peek = () => tokens[p];
  const isKw = (w: string) => peek()?.t === 'id' && peek().v.toUpperCase() === w;
  const or = (): Ast => { let a = and(); while (isKw('OR')) { p++; a = { k: 'bin', op: 'OR', a, b: and() }; } return a; };
  const and = (): Ast => { let a = cmp(); while (isKw('AND')) { p++; a = { k: 'bin', op: 'AND', a, b: cmp() }; } return a; };
  const cmp = (): Ast => { let a = add(); while (peek()?.t === 'op' && ['=', '!=', '>', '<', '>=', '<='].includes(peek().v)) { const op = tokens[p++].v; a = { k: 'bin', op, a, b: add() }; } return a; };
  const add = (): Ast => { let a = mul(); while (peek()?.t === 'op' && ['+', '-', '&'].includes(peek().v)) { const op = tokens[p++].v; a = { k: 'bin', op, a, b: mul() }; } return a; };
  const mul = (): Ast => { let a = unary(); while (peek()?.t === 'op' && ['*', '/', '%'].includes(peek().v)) { const op = tokens[p++].v; a = { k: 'bin', op, a, b: unary() }; } return a; };
  const unary = (): Ast => {
    if (peek()?.t === 'op' && peek().v === '-') { p++; return { k: 'un', op: '-', a: unary() }; }
    if (isKw('NOT')) { p++; return { k: 'un', op: 'NOT', a: unary() }; }
    return atom();
  };
  const atom = (): Ast => {
    const t = tokens[p++];
    if (!t) throw new FormulaSyntaxError('Formula ends too early');
    if (t.t === 'num') { const n = Number(t.v); if (!Number.isFinite(n)) throw new FormulaSyntaxError(`Bad number ${t.v}`); return { k: 'lit', v: n }; }
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'lp') { const e = or(); if (tokens[p++]?.t !== 'rp') throw new FormulaSyntaxError('Missing )'); return e; }
    if (t.t === 'id') {
      const up = t.v.toUpperCase();
      if (up === 'TRUE' || up === 'FALSE') return { k: 'lit', v: up === 'TRUE' };
      if (up === 'NULL') return { k: 'lit', v: null };
      if (peek()?.t === 'lp') {
        p++;
        const args: Ast[] = [];
        if (peek()?.t !== 'rp') { args.push(or()); while (peek()?.t === 'comma') { p++; args.push(or()); } }
        if (tokens[p++]?.t !== 'rp') throw new FormulaSyntaxError(`Missing ) after ${t.v}(`);
        if (!Object.prototype.hasOwnProperty.call(FUNCS, up)) throw new FormulaSyntaxError(`Unknown function ${t.v}. Available: ${Object.keys(FUNCS).join(', ')}`);
        return { k: 'call', fn: up, args };
      }
      return { k: 'ref', name: t.v };
    }
    throw new FormulaSyntaxError(`Unexpected "${t.v}"`);
  };
  const ast = or();
  if (p < tokens.length) throw new FormulaSyntaxError(`Unexpected "${tokens[p].v}"`);
  return ast;
}

const num = (v: unknown) => (typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v));
const FUNCS: Record<string, (args: unknown[]) => unknown> = {
  IF: ([c, a, b]) => (c ? a : b),
  ROUND: ([x, d]) => { const f = 10 ** (Number(d) || 0); return Math.round(num(x) * f) / f; },
  ABS: ([x]) => Math.abs(num(x)),
  MIN: (xs) => minOf(xs.map(num)),
  MAX: (xs) => maxOf(xs.map(num)),
  COALESCE: (xs) => xs.find((x) => x != null && x !== ''),
  LOWER: ([s]) => String(s ?? '').toLowerCase(),
  UPPER: ([s]) => String(s ?? '').toUpperCase(),
  CONCAT: (xs) => xs.map((x) => String(x ?? '')).join(''),
  LEN: ([s]) => String(s ?? '').length,
  YEAR: ([d]) => new Date(String(d)).getUTCFullYear(),
  MONTH: ([d]) => new Date(String(d)).getUTCMonth() + 1,
  DIVIDE: ([a, b, fb]) => (num(b) === 0 ? fb ?? null : num(a) / num(b)),
};

export interface CompiledFormula { refs: string[]; evaluate(row: Row): unknown }

/** Compiles a calculated-field formula. Throws FormulaSyntaxError with a readable message. */
export function compileCalc(formula: string, knownFields?: string[]): CompiledFormula {
  if (formula.length > 500) throw new FormulaSyntaxError('Formula is too long (max 500 characters)');
  const ast = parseExpr(lex(formula.replace(/^=/, '')));
  const refs = new Set<string>();
  const walk = (n: Ast): void => { if (n.k === 'ref') refs.add(n.name); else if (n.k === 'un') walk(n.a); else if (n.k === 'bin') { walk(n.a); walk(n.b); } else if (n.k === 'call') n.args.forEach(walk); };
  walk(ast);
  if (knownFields) {
    const unknown = [...refs].filter((r) => !knownFields.includes(r));
    if (unknown.length) throw new FormulaSyntaxError(`Unknown field${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}`);
  }
  const ev = (n: Ast, row: Row): unknown => {
    switch (n.k) {
      case 'lit': return n.v;
      // own properties only — never __proto__, constructor or other inherited members
      case 'ref': return Object.prototype.hasOwnProperty.call(row, n.name) ? row[n.name] : undefined;
      case 'un': return n.op === '-' ? -num(ev(n.a, row)) : !ev(n.a, row);
      case 'call': return FUNCS[n.fn](n.args.map((a) => ev(a, row)));
      case 'bin': {
        if (n.op === 'AND') return !!ev(n.a, row) && !!ev(n.b, row);
        if (n.op === 'OR') return !!ev(n.a, row) || !!ev(n.b, row);
        const a = ev(n.a, row);
        const b = ev(n.b, row);
        switch (n.op) {
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': return num(b) === 0 ? null : num(a) / num(b);
          case '%': return num(b) === 0 ? null : num(a) % num(b);
          case '&': return `${a ?? ''}${b ?? ''}`;
          case '=': return a == b; // loose on purpose: "1" = 1 is true for users
          case '!=': return a != b;
          case '>': return (a as number) > (b as number);
          case '<': return (a as number) < (b as number);
          case '>=': return (a as number) >= (b as number);
          case '<=': return (a as number) <= (b as number);
        }
      }
    }
    return null;
  };
  return {
    refs: [...refs],
    evaluate: (row) => {
      try {
        const v = ev(ast, row);
        return typeof v === 'number' && !Number.isFinite(v) ? null : v;
      } catch {
        return null;
      }
    },
  };
}

/* ------------------------------------------------------------------ *
 * Data model: sources, relationships, calculated fields
 * ------------------------------------------------------------------ */

export interface DataSource { name: string; rows: Row[]; description?: string }
/** Many-to-one: each row of `from` looks up one row of `to` (e.g. trades.counterparty → counterparties.name). */
export interface Relationship { from: { source: string; field: string }; to: { source: string; field: string } }
export interface CalculatedField { name: string; formula: string; description?: string }
export interface DataModel { sources: DataSource[]; relationships?: Relationship[]; calculated?: CalculatedField[] }

/**
 * Rows of `base` with every related source joined in (fields prefixed with the source name,
 * e.g. `counterparties.rating`), then calculated fields added. Follows relationships transitively.
 */
export function buildDataset(model: DataModel, base: string): Row[] {
  const src = new Map(model.sources.map((s) => [s.name, s]));
  const root = src.get(base);
  if (!root) throw new Error(`Unknown data source "${base}"`);
  const indexes = new Map<string, Map<string, Row>>();
  const index = (name: string, field: string) => {
    const key = `${name}\u0001${field}`;
    if (!indexes.has(key)) indexes.set(key, new Map((src.get(name)?.rows ?? []).map((r) => [String(r[field]), r])));
    return indexes.get(key)!;
  };
  const rels = model.relationships ?? [];
  const calcs = (model.calculated ?? []).map((c) => {
    if (!c.name.trim() || ['__proto__', 'constructor', 'prototype'].includes(c.name)) throw new FormulaSyntaxError(`"${c.name}" can't be used as a field name`);
    return { name: c.name, f: compileCalc(c.formula) };
  });
  return root.rows.map((r) => {
    const out: Row = { ...r };
    const visit = (sourceName: string, row: Row, prefix: string, seen: Set<string>) => {
      for (const rel of rels.filter((x) => x.from.source === sourceName && !seen.has(x.to.source))) {
        const hit = index(rel.to.source, rel.to.field).get(String(row[rel.from.field]));
        if (!hit) continue;
        const p = `${prefix}${rel.to.source}.`;
        for (const [k, v] of Object.entries(hit)) if (k !== rel.to.field) out[`${p}${k}`] = v;
        visit(rel.to.source, hit, p, new Set([...seen, rel.to.source]));
      }
    };
    visit(base, r, '', new Set([base]));
    for (const c of calcs) out[c.name] = c.f.evaluate(out);
    return out;
  });
}

/** Field names available for a base source (own fields, joined fields, calculated fields). */
export function datasetFields(model: DataModel, base: string): string[] {
  const sample = buildDataset({ ...model, sources: model.sources.map((s) => ({ ...s, rows: s.name === base ? s.rows.slice(0, 50) : s.rows })) }, base);
  const set = new Set<string>();
  for (const r of sample) for (const k of Object.keys(r)) set.add(k);
  return [...set];
}

/* ------------------------------------------------------------------ *
 * Reports: pages with widgets, layout and page-level filters
 * ------------------------------------------------------------------ */

export interface ReportPage { id: string; title: string; filters: QueryFilter[]; widgets: WidgetConfig[]; layout: LayoutItem[] }
export interface ReportState { version: 2; title: string; base: string; pages: ReportPage[]; activePage: string }

export interface ReportStore {
  get(): ReportState;
  set(next: ReportState | ((s: ReportState) => ReportState)): void;
  subscribe(fn: (s: ReportState) => void): () => void;
  page(id?: string): ReportPage;
  /** Rows for a page: dataset → page filters. */
  rows(pageId?: string): Row[];
  model(): DataModel;
}

const WIDGET_SIZE: Record<string, { w: number; h: number }> = { kpi: { w: 3, h: 2 }, chart: { w: 6, h: 5 }, grid: { w: 12, h: 6 }, text: { w: 6, h: 2 } };

export function createReportStore(model: DataModel, initial: ReportState): ReportStore {
  let state = validateReport(initial) ?? initial;
  const subs = new Set<(s: ReportState) => void>();
  let cache: { key: unknown; rows: Row[] } | null = null;
  const dataset = () => {
    if (cache?.key !== model) cache = { key: model, rows: buildDataset(model, state.base) };
    return cache.rows;
  };
  const store: ReportStore = {
    get: () => state,
    set(next) {
      const n = typeof next === 'function' ? next(state) : next;
      state = n;
      subs.forEach((f) => f(state));
    },
    subscribe(fn) { subs.add(fn); return () => void subs.delete(fn); },
    page: (id) => state.pages.find((p) => p.id === (id ?? state.activePage)) ?? state.pages[0],
    rows(pageId) {
      const p = store.page(pageId);
      return p.filters.length ? dataset().filter((r) => p.filters.every((f) => matchFilter(r, f))) : dataset();
    },
    model: () => model,
  };
  return store;
}

/** Validates a saved report (e.g. from storage or an AI). Returns null if malformed. */
export function validateReport(v: unknown): ReportState | null {
  const s = v as ReportState;
  if (!s || s.version !== 2 || typeof s.title !== 'string' || !Array.isArray(s.pages) || !s.pages.length) return null;
  if (typeof s.base !== 'string' || typeof s.activePage !== 'string') return null;
  const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  for (const p of s.pages) {
    if (!p || typeof p.id !== 'string' || typeof p.title !== 'string' || !Array.isArray(p.widgets) || !Array.isArray(p.layout) || !Array.isArray(p.filters)) return null;
    if (!p.widgets.every((w) => w && typeof w.id === 'string' && typeof w.type === 'string' && typeof w.title === 'string')) return null;
    if (!p.layout.every((l) => l && typeof l.i === 'string' && [l.x, l.y, l.w, l.h].every(finite))) return null;
    if (!p.filters.every((f) => f && typeof f.field === 'string' && typeof f.op === 'string')) return null;
  }
  return s;
}

let wseq = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(++wseq).toString(36)}`;

/* ------------------------------------------------------------------ *
 * Tools for an AI agent (structurally compatible with @aurum-grid/ai AgentTool)
 * ------------------------------------------------------------------ */

export interface ReportTool { name: string; description: string; parameters: Record<string, unknown>; requiresApproval?: boolean; run(args: any): unknown }

type ArgSchema = { type?: string | string[]; enum?: unknown[]; properties?: Record<string, ArgSchema>; required?: string[]; additionalProperties?: boolean; items?: ArgSchema; maxLength?: number; maxItems?: number; minimum?: number; maximum?: number };
const ownKey = (o: object | undefined, k: string) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** Checks tool arguments against the tool's own schema, so the tools are safe even without an agent harness in front. */
export function argErrors(value: unknown, schema: ArgSchema, path = 'args'): string[] {
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
  if (schema.type) {
    const allowed = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!allowed.some((t) => t === kind || (t === 'number' && kind === 'integer'))) return [`${path} must be ${allowed.join(' or ')}`];
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return [`${path} must be a finite number`];
  const errs: string[] = [];
  if (schema.enum && !schema.enum.includes(value)) errs.push(`${path} must be one of ${schema.enum.join(', ')}`);
  if (typeof value === 'string' && schema.maxLength != null && value.length > schema.maxLength) errs.push(`${path} is too long`);
  if (typeof value === 'number' && schema.minimum != null && value < schema.minimum) errs.push(`${path} must be ≥ ${schema.minimum}`);
  if (typeof value === 'number' && schema.maximum != null && value > schema.maximum) errs.push(`${path} must be ≤ ${schema.maximum}`);
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) errs.push(`${path} has too many items`);
    if (schema.items) value.forEach((v, i) => errs.push(...argErrors(v, schema.items!, `${path}[${i}]`)));
  }
  if (kind === 'object') {
    const o = value as Record<string, unknown>;
    for (const r of schema.required ?? []) if (!ownKey(o, r)) errs.push(`${path}.${r} is required`);
    for (const [k, v] of Object.entries(o)) {
      if (ownKey(schema.properties, k)) errs.push(...argErrors(v, schema.properties![k], `${path}.${k}`));
      else if (schema.additionalProperties === false) errs.push(`${path}.${k} is not allowed`);
    }
  }
  return errs;
}

/** Wraps each tool so it validates its own arguments before running. */
function guarded(tools: ReportTool[]): ReportTool[] {
  return tools.map((t) => ({
    ...t,
    run: (args: unknown) => {
      const errs = argErrors(args ?? {}, t.parameters as ArgSchema);
      if (errs.length) throw new Error(`Invalid arguments for ${t.name}: ${errs.slice(0, 5).join('; ')}`);
      return t.run(args ?? {});
    },
  }));
}

export function reportTools(store: ReportStore): ReportTool[] {
  return guarded(rawReportTools(store));
}

function rawReportTools(store: ReportStore): ReportTool[] {
  const fields = () => datasetFields(store.model(), store.get().base);
  const checkField = (f: string) => { if (!fields().includes(f)) throw new Error(`Unknown field "${f}". Fields: ${fields().join(', ')}`); };
  const pageIds = () => store.get().pages.map((p) => p.id);
  const filterSchema = {
    type: 'object', additionalProperties: false, required: ['field', 'op', 'value'],
    properties: { field: { type: 'string' }, op: { type: 'string', enum: ['=', '!=', '>', '>=', '<', '<=', 'in', 'contains', 'between'] }, value: {} },
  };
  return [
    {
      name: 'describe_report',
      description: 'Pages, widgets, page filters and the fields available (including joined and calculated fields). Call first.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      run: () => {
        const s = store.get();
        return {
          title: s.title, activePage: s.activePage, fields: fields(),
          calculatedFields: store.model().calculated ?? [],
          pages: s.pages.map((p) => ({ id: p.id, title: p.title, filters: p.filters, widgets: p.widgets.map((w) => ({ id: w.id, type: w.type, title: w.title, props: w.props })) })),
        };
      },
    },
    {
      name: 'query_data',
      description: 'Run an aggregation over the data of a page (page filters applied). Returns rows.',
      parameters: {
        type: 'object', additionalProperties: false, required: ['measure', 'agg'],
        properties: {
          pageId: { type: 'string' }, groupBy: { type: 'string' }, measure: { type: 'string' },
          agg: { type: 'string', enum: ['sum', 'avg', 'count', 'min', 'max', 'distinct'] },
          filters: { type: 'array', maxItems: 6, items: filterSchema }, limit: { type: 'integer', minimum: 1, maximum: 50 },
        },
      },
      run: (a: { pageId?: string; groupBy?: string; measure: string; agg: Agg; filters?: QueryFilter[]; limit?: number }) => {
        if (a.groupBy) checkField(a.groupBy);
        if (a.measure !== '*') checkField(a.measure);
        const rows = runQuery(store.rows(a.pageId), { filters: a.filters, groupBy: a.groupBy ? [a.groupBy] : [], measures: [{ field: a.measure === '*' ? (a.groupBy ?? fields()[0]) : a.measure, agg: a.measure === '*' ? 'count' : a.agg, as: 'value' }], sort: [{ field: 'value', dir: 'desc' }], limit: a.limit ?? 20 });
        return { rows };
      },
    },
    {
      name: 'add_page',
      description: 'Add a report page and make it active.',
      parameters: { type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string', maxLength: 60 } } },
      run: (a: { title: string }) => {
        const id = newId('page');
        store.set((s) => ({ ...s, activePage: id, pages: [...s.pages, { id, title: a.title, filters: [], widgets: [], layout: [] }] }));
        return { pageId: id };
      },
    },
    {
      name: 'add_widget',
      description: 'Add a KPI, chart or table to a page. Charts need a dimension (groupBy) and a measure.',
      requiresApproval: false,
      parameters: {
        type: 'object', additionalProperties: false, required: ['type', 'title'],
        properties: {
          pageId: { type: 'string' }, type: { type: 'string', enum: ['kpi', 'chart', 'grid', 'text'] }, title: { type: 'string', maxLength: 80 },
          chartType: { type: 'string', enum: ['column', 'bar', 'line', 'area', 'pie', 'donut', 'treemap', 'scatter'] },
          dimension: { type: 'string' }, measure: { type: 'string' }, agg: { type: 'string', enum: ['sum', 'avg', 'count', 'min', 'max', 'distinct'] },
          text: { type: 'string', maxLength: 600 }, columns: { type: 'array', maxItems: 12, items: { type: 'string' } },
        },
      },
      run: (a: { pageId?: string; type: 'kpi' | 'chart' | 'grid' | 'text'; title: string; chartType?: string; dimension?: string; measure?: string; agg?: Agg; text?: string; columns?: string[] }) => {
        const pid = a.pageId ?? store.get().activePage;
        if (!pageIds().includes(pid)) throw new Error(`Unknown page "${pid}"`);
        for (const f of [a.dimension, a.measure, ...(a.columns ?? [])].filter((x): x is string => !!x && x !== '*')) checkField(f);
        if (a.type === 'chart' && (!a.dimension || !a.measure)) throw new Error('A chart needs both dimension and measure');
        if (a.type === 'kpi' && !a.measure) throw new Error('A KPI needs a measure');
        const w: WidgetConfig = { id: newId('w'), type: a.type, title: a.title, props: { chartType: a.chartType ?? 'column', dimension: a.dimension, measure: a.measure, agg: a.agg ?? 'sum', text: a.text, columns: a.columns } };
        store.set((s) => ({ ...s, pages: s.pages.map((p) => (p.id === pid ? { ...p, widgets: [...p.widgets, w], layout: addItem(p.layout, { i: w.id, ...WIDGET_SIZE[a.type] }) } : p)) }));
        return { widgetId: w.id, pageId: pid };
      },
    },
    {
      name: 'remove_widget',
      description: 'Remove a widget by id.',
      requiresApproval: true,
      parameters: { type: 'object', additionalProperties: false, required: ['widgetId'], properties: { widgetId: { type: 'string' } } },
      run: (a: { widgetId: string }) => {
        let found = false;
        store.set((s) => ({ ...s, pages: s.pages.map((p) => { if (!p.widgets.some((w) => w.id === a.widgetId)) return p; found = true; return { ...p, widgets: p.widgets.filter((w) => w.id !== a.widgetId), layout: compact(p.layout.filter((l) => l.i !== a.widgetId)) }; }) }));
        if (!found) throw new Error(`No widget "${a.widgetId}"`);
        return { removed: a.widgetId };
      },
    },
    {
      name: 'set_page_filters',
      description: 'Replace the page-level filters (they apply to every widget on the page). Empty list clears them.',
      parameters: { type: 'object', additionalProperties: false, required: ['filters'], properties: { pageId: { type: 'string' }, filters: { type: 'array', maxItems: 8, items: filterSchema } } },
      run: (a: { pageId?: string; filters: QueryFilter[] }) => {
        const pid = a.pageId ?? store.get().activePage;
        if (!pageIds().includes(pid)) throw new Error(`Unknown page "${pid}"`);
        a.filters.forEach((f) => checkField(f.field));
        store.set((s) => ({ ...s, pages: s.pages.map((p) => (p.id === pid ? { ...p, filters: a.filters } : p)) }));
        return { pageId: pid, filters: a.filters.length, rows: store.rows(pid).length };
      },
    },
    {
      name: 'go_to_page',
      description: 'Show a page.',
      parameters: { type: 'object', additionalProperties: false, required: ['pageId'], properties: { pageId: { type: 'string' } } },
      run: (a: { pageId: string }) => {
        if (!pageIds().includes(a.pageId)) throw new Error(`Unknown page "${a.pageId}"`);
        store.set((s) => ({ ...s, activePage: a.pageId }));
        return { activePage: a.pageId };
      },
    },
  ];
}
