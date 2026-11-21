/**
 * Aurum Grid AI — transparent, offline-first data analysis.
 *
 * Everything in this module runs locally on the rows you pass in. An optional
 * LLM provider can be plugged in for free-form questions; it receives a compact
 * schema + aggregate summary (never raw credentials), and its reply is treated as
 * plain text — nothing it returns is executed.
 */

import { isBlank, DATE_RE, fmt, prettify } from './util.js';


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

export type Row = Record<string, unknown>;
export type FieldKind = 'number' | 'category' | 'date' | 'boolean' | 'id' | 'text';

export interface FieldProfile {
  key: string;
  kind: FieldKind;
  distinct: number;
  missing: number;
  missingPct: number;
  min?: number;
  max?: number;
  mean?: number;
  sum?: number;
  topValues?: Array<{ value: string; count: number }>;
}

export interface Schema {
  rowCount: number;
  fields: FieldProfile[];
  measures: string[];
  dimensions: string[];
  dates: string[];
}




export function inferSchema(rows: Row[], sampleSize = 5000): Schema {
  const sample = rows.length > sampleSize ? rows.filter((_, i) => i % Math.ceil(rows.length / sampleSize) === 0) : rows;
  const keys = new Set<string>();
  for (const r of sample.slice(0, 200)) Object.keys(r).forEach((k) => keys.add(k));
  const fields: FieldProfile[] = [];
  for (const key of keys) {
    const vals = sample.map((r) => r[key]);
    const present = vals.filter((v) => !isBlank(v));
    const missing = vals.length - present.length;
    const distinctSet = new Set(present.map((v) => String(v)));
    const distinct = distinctSet.size;
    let kind: FieldKind = 'text';
    const nums = present.filter((v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))));
    if (present.length && present.every((v) => typeof v === 'boolean')) kind = 'boolean';
    else if (present.length && present.every((v) => v instanceof Date || (typeof v === 'string' && DATE_RE.test(v)))) kind = 'date';
    else if (present.length && nums.length / present.length > 0.95 && !/(^id$|_id$|Id$|code|zip|year$)/i.test(key)) kind = 'number';
    else if (/(^id$|_id$|Id$)/.test(key) || (distinct > 0.9 * present.length && present.length > 20)) kind = distinct === present.length ? 'id' : 'text';
    else if (distinct <= Math.max(30, present.length * 0.2)) kind = 'category';
    const p: FieldProfile = { key, kind, distinct, missing, missingPct: vals.length ? missing / vals.length : 0 };
    if (kind === 'number') {
      const n = nums.map(Number);
      p.min = minOf(n);
      p.max = maxOf(n);
      p.sum = n.reduce((a, b) => a + b, 0);
      p.mean = n.length ? p.sum / n.length : 0;
    }
    if (kind === 'category' || kind === 'boolean') {
      const counts = new Map<string, number>();
      for (const v of present) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
      p.topValues = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([value, count]) => ({ value, count }));
    }
    fields.push(p);
  }
  return {
    rowCount: rows.length,
    fields,
    measures: fields.filter((f) => f.kind === 'number').map((f) => f.key),
    dimensions: fields.filter((f) => f.kind === 'category' || f.kind === 'boolean').map((f) => f.key),
    dates: fields.filter((f) => f.kind === 'date').map((f) => f.key),
  };
}

/* ---------------- aggregation helpers ---------------- */

export type AggName = 'sum' | 'avg' | 'count' | 'min' | 'max';

export function groupAggregate(rows: Row[], dim: string, measure: string | null, agg: AggName): Array<{ key: string; value: number; count: number }> {
  const m = new Map<string, { sum: number; count: number; min: number; max: number }>();
  for (const r of rows) {
    const k = isBlank(r[dim]) ? '(Blank)' : String(r[dim]);
    const v = measure ? Number(r[measure]) : 1;
    let e = m.get(k);
    if (!e) m.set(k, (e = { sum: 0, count: 0, min: Infinity, max: -Infinity }));
    if (measure && !Number.isFinite(v)) continue;
    e.sum += v;
    e.count++;
    e.min = Math.min(e.min, v);
    e.max = Math.max(e.max, v);
  }
  return [...m.entries()].map(([key, e]) => ({
    key,
    count: e.count,
    value: agg === 'count' ? e.count : agg === 'avg' ? (e.count ? e.sum / e.count : 0) : agg === 'min' ? e.min : agg === 'max' ? e.max : e.sum,
  }));
}

function bucketDate(v: unknown): string | null {
  const s = v instanceof Date ? (Number.isNaN(v.getTime()) ? null : v.toISOString()) : typeof v === 'string' ? v : null;
  if (!s || !DATE_RE.test(s)) return null;
  return s.slice(0, 7); // YYYY-MM
}

export function timeSeries(rows: Row[], dateKey: string, measure: string, agg: AggName = 'sum'): Array<{ key: string; value: number }> {
  const withBucket = rows.map((r) => ({ ...r, __b: bucketDate(r[dateKey]) })).filter((r) => r.__b);
  return groupAggregate(withBucket, '__b', measure, agg).sort((a, b) => a.key.localeCompare(b.key)).map(({ key, value }) => ({ key, value }));
}

function pearson(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}



/* ---------------- data quality ---------------- */

export interface QualityIssue {
  severity: 'info' | 'warning' | 'error';
  field?: string;
  title: string;
  detail: string;
  count?: number;
}

export function dataQuality(rows: Row[], schema = inferSchema(rows), idKey?: string): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (!rows.length) return [{ severity: 'warning', title: 'No rows', detail: 'The dataset is empty.' }];
  for (const f of schema.fields) {
    if (f.missingPct > 0) {
      issues.push({
        severity: f.missingPct > 0.2 ? 'error' : f.missingPct > 0.02 ? 'warning' : 'info',
        field: f.key, count: f.missing,
        title: `${f.key}: ${(f.missingPct * 100).toFixed(1)}% missing`,
        detail: `${f.missing.toLocaleString()} of ${rows.length.toLocaleString()} sampled rows have no ${f.key}.`,
      });
    }
    if (f.distinct === 1 && rows.length > 10) {
      issues.push({ severity: 'info', field: f.key, title: `${f.key} is constant`, detail: 'Every row has the same value; it adds no analytical signal.' });
    }
    if (f.kind === 'number') {
      const vals = rows.map((r) => Number(r[f.key])).filter(Number.isFinite).sort((a, b) => a - b);
      if (vals.length > 20) {
        const q = (p: number) => vals[Math.floor((vals.length - 1) * p)];
        const q1 = q(0.25);
        const q3 = q(0.75);
        const iqr = q3 - q1;
        const lo = q1 - 3 * iqr;
        const hi = q3 + 3 * iqr;
        const outliers = iqr > 0 ? vals.filter((v) => v < lo || v > hi).length : 0;
        if (outliers) {
          issues.push({ severity: 'warning', field: f.key, count: outliers, title: `${f.key}: ${outliers.toLocaleString()} extreme value${outliers === 1 ? '' : 's'}`, detail: `Values outside ${fmt(lo)} … ${fmt(hi)} (3×IQR). Check for data-entry or unit errors.` });
        }
        const neg = vals.filter((v) => v < 0).length;
        if (neg > 0 && neg < vals.length * 0.02) {
          issues.push({ severity: 'info', field: f.key, count: neg, title: `${f.key}: ${neg} unexpected negative value${neg === 1 ? '' : 's'}`, detail: 'Almost all values are positive; the negatives may be errors.' });
        }
      }
    }
  }
  const id = idKey ?? schema.fields.find((f) => f.kind === 'id')?.key ?? schema.fields.find((f) => /^(id|.*Id|.*_id)$/.test(f.key))?.key;
  if (id) {
    const seen = new Set<string>();
    let dup = 0;
    for (const r of rows) {
      const k = String(r[id]);
      if (seen.has(k)) dup++;
      else seen.add(k);
    }
    if (dup) issues.push({ severity: 'error', field: id, count: dup, title: `${dup.toLocaleString()} duplicate ${id} value${dup === 1 ? '' : 's'}`, detail: `${id} looks like a unique key but repeats.` });
  }
  if (!issues.length) issues.push({ severity: 'info', title: 'No quality issues found', detail: 'No missing values, duplicates or extreme outliers detected in the sample.' });
  const order = { error: 0, warning: 1, info: 2 };
  return issues.sort((a, b) => order[a.severity] - order[b.severity]);
}

/* ---------------- insights & chart suggestions ---------------- */

export interface ChartSpec {
  /** Any chart type the charts package supports. */
  type: import('@aurum-grid/charts').ChartType;
  title: string;
  categoryKey: string;
  series: Array<{ key: string; name?: string }>;
  data: Row[];
  rationale: string;
}

export interface Insight {
  kind: 'kpi' | 'breakdown' | 'trend' | 'concentration' | 'correlation' | 'extreme';
  title: string;
  detail: string;
  value?: number;
  chart?: ChartSpec;
}



export function generateInsights(rows: Row[], schema = inferSchema(rows), max = 8): Insight[] {
  const out: Insight[] = [];
  if (!rows.length) return out;
  const measure = schema.measures.find((m) => /pnl|revenue|sales|amount|notional|value|salary|profit/i.test(m)) ?? schema.measures[0];
  const dims = schema.dimensions.filter((d) => {
    const f = schema.fields.find((x) => x.key === d)!;
    return f.distinct >= 2 && f.distinct <= 25;
  });
  out.push({ kind: 'kpi', title: 'Rows analysed', detail: `${rows.length.toLocaleString()} rows across ${schema.fields.length} fields.`, value: rows.length });
  if (measure) {
    const f = schema.fields.find((x) => x.key === measure)!;
    out.push({ kind: 'kpi', title: `Total ${prettify(measure)}`, detail: `Sum ${fmt(f.sum ?? 0)}, average ${fmt(f.mean ?? 0)} (range ${fmt(f.min ?? 0)} to ${fmt(f.max ?? 0)}).`, value: f.sum });
  }
  for (const d of dims.slice(0, 3)) {
    if (!measure) break;
    const g = groupAggregate(rows, d, measure, 'sum').sort((a, b) => b.value - a.value);
    const total = g.reduce((s, x) => s + x.value, 0);
    const top = g[0];
    const bottom = g[g.length - 1];
    const share = total ? top.value / total : 0;
    out.push({
      kind: 'breakdown',
      title: `${top.key} leads ${prettify(d)} by ${prettify(measure)}`,
      detail: `${top.key} contributes ${fmt(top.value)}${total > 0 && share > 0 ? ` (${(share * 100).toFixed(0)}% of total)` : ''}; lowest is ${bottom.key} at ${fmt(bottom.value)}.`,
      value: top.value,
      chart: { type: g.length > 8 ? 'bar' : 'column', title: `${prettify(measure)} by ${prettify(d)}`, categoryKey: d, series: [{ key: measure, name: prettify(measure) }], data: g.map((x) => ({ [d]: x.key, [measure]: x.value })), rationale: `Compare a measure across ${g.length} categories.` },
    });
    if (share > 0.5 && g.length > 2) out.push({ kind: 'concentration', title: `${prettify(measure)} is concentrated`, detail: `Over half of ${prettify(measure)} comes from one ${prettify(d)} (${top.key}).` });
  }
  if (measure && schema.dates[0]) {
    const ts = timeSeries(rows, schema.dates[0], measure);
    if (ts.length >= 3) {
      const first = ts[0].value;
      const last = ts[ts.length - 1].value;
      const change = first ? (last - first) / Math.abs(first) : 0;
      out.push({
        kind: 'trend',
        title: `${prettify(measure)} ${last >= first ? 'rose' : 'fell'} ${Math.abs(change * 100).toFixed(0)}% over the period`,
        detail: `From ${fmt(first)} in ${ts[0].key} to ${fmt(last)} in ${ts[ts.length - 1].key}.`,
        chart: { type: 'line', title: `${prettify(measure)} by month`, categoryKey: 'month', series: [{ key: measure, name: prettify(measure) }], data: ts.map((x) => ({ month: x.key, [measure]: x.value })), rationale: 'A date field is present, so a trend line shows change over time.' },
      });
    }
  }
  if (schema.measures.length >= 2) {
    let best = { a: '', b: '', r: 0 };
    for (let i = 0; i < schema.measures.length; i++) for (let j = i + 1; j < schema.measures.length; j++) {
      const a = schema.measures[i];
      const b = schema.measures[j];
      const pairs = rows.map((r) => [Number(r[a]), Number(r[b])]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)).slice(0, 5000);
      const r = pearson(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
      if (Math.abs(r) > Math.abs(best.r)) best = { a, b, r };
    }
    if (Math.abs(best.r) > 0.4) {
      out.push({
        kind: 'correlation',
        title: `${prettify(best.a)} and ${prettify(best.b)} are ${best.r > 0 ? 'positively' : 'negatively'} correlated`,
        detail: `Pearson r = ${best.r.toFixed(2)}. Correlation is not causation.`,
        chart: { type: 'scatter', title: `${prettify(best.a)} vs ${prettify(best.b)}`, categoryKey: schema.fields.find((f) => f.kind === 'id')?.key ?? best.a, series: [{ key: best.a, name: prettify(best.a) }, { key: best.b, name: prettify(best.b) }], data: rows.slice(0, 500), rationale: 'Two numeric fields with notable correlation.' },
      });
    }
  }
  return out.slice(0, max);
}

export function suggestCharts(rows: Row[], schema = inferSchema(rows)): ChartSpec[] {
  const out: ChartSpec[] = [];
  const measure = schema.measures[0];
  for (const ins of generateInsights(rows, schema, 20)) if (ins.chart) out.push(ins.chart);
  const dim = schema.dimensions.find((d) => (schema.fields.find((f) => f.key === d)?.distinct ?? 99) <= 6);
  if (dim) {
    const g = groupAggregate(rows, dim, null, 'count');
    out.push({ type: 'donut', title: `Share of rows by ${prettify(dim)}`, categoryKey: dim, series: [{ key: 'count', name: 'Rows' }], data: g.map((x) => ({ [dim]: x.key, count: x.value })), rationale: `${prettify(dim)} has few categories, so part-to-whole works.` });
  }
  if (measure) {
    out.push({ type: 'histogram', title: `Distribution of ${prettify(measure)}`, categoryKey: measure, series: [{ key: measure, name: prettify(measure) }], data: rows.slice(0, 20000), rationale: 'Shows how values are spread and where outliers sit.' });
  }
  const seen = new Set<string>();
  return out.filter((c) => (seen.has(c.title) ? false : (seen.add(c.title), true)));
}

/* ---------------- plain-language questions (offline) ---------------- */

export interface Answer {
  ok: boolean;
  text: string;
  rationale: string;
  chart?: ChartSpec;
  table?: Array<{ key: string; value: number }>;
  followUps: string[];
  source: 'offline' | 'llm';
}

export const MAX_QUESTION_LENGTH = 300;

export function sanitizeQuestion(q: string): string {
  // eslint-disable-next-line no-control-regex
  return q.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION_LENGTH);
}

export function matchField(text: string, keys: string[]): string | undefined {
  const t = text.toLowerCase();
  const norm = (k: string) => prettify(k).toLowerCase();
  const synonyms: Record<string, string[]> = { pnl: ['p&l', 'profit', 'pnl', 'money', 'p and l'], notional: ['notional', 'size', 'exposure'], salary: ['salary', 'pay', 'compensation'] };
  let best: string | undefined;
  let bestLen = 0;
  for (const k of keys) {
    const cands = [k.toLowerCase(), norm(k), ...(synonyms[k.toLowerCase()] ?? [])];
    for (const c of cands) if (c && t.includes(c) && c.length > bestLen) {
      best = k;
      bestLen = c.length;
    }
    // plural / simple stem match
    if (!best && t.includes(norm(k).replace(/y$/, 'ie') + 's')) best = k;
  }
  return best;
}

export function answerQuestion(question: string, rows: Row[], schema = inferSchema(rows)): Answer {
  const q = sanitizeQuestion(question).toLowerCase();
  const base = { source: 'offline' as const, followUps: [] as string[] };
  const examples = [
    schema.measures[0] && schema.dimensions[0] ? `total ${prettify(schema.measures[0]).toLowerCase()} by ${prettify(schema.dimensions[0]).toLowerCase()}` : null,
    schema.dimensions[0] ? `count by ${prettify(schema.dimensions[0]).toLowerCase()}` : null,
    schema.measures[0] && schema.dates[0] ? `${prettify(schema.measures[0]).toLowerCase()} over time` : null,
    schema.measures[0] && schema.dimensions[0] ? `top 5 ${prettify(schema.dimensions[0]).toLowerCase()} by ${prettify(schema.measures[0]).toLowerCase()}` : null,
  ].filter((x): x is string => !!x);
  if (!q) return { ...base, ok: false, text: 'Type a question about the data.', rationale: '', followUps: examples };
  if (!rows.length) return { ...base, ok: false, text: 'There is no data to analyse yet.', rationale: '', followUps: [] };

  const measure = matchField(q, schema.measures);
  const dim = matchField(q.replace(measure ? prettify(measure).toLowerCase() : '\u0000', ' '), [...schema.dimensions, ...schema.fields.filter((f) => f.kind === 'text' && f.distinct < 200).map((f) => f.key)]);
  const agg: AggName = /\b(average|avg|mean)\b/.test(q) ? 'avg' : /\b(count|how many|number of)\b/.test(q) ? 'count' : /\b(min|lowest|smallest|minimum)\b/.test(q) && !/\btop\b/.test(q) ? 'min' : /\b(max|maximum|largest)\b/.test(q) ? 'max' : 'sum';
  const topN = Number(/\b(?:top|bottom)\s+(\d{1,3})\b/.exec(q)?.[1] ?? 0);
  const bottom = /\b(bottom|worst|lowest|least)\b/.test(q);
  const which = /\b(which|who|what)\b.*\b(most|highest|best|biggest|least|lowest|worst)\b/.test(q);

  if (/\b(how many rows|row count|how many records)\b/.test(q) || (agg === 'count' && !dim && !measure)) {
    return { ...base, ok: true, text: `There are ${rows.length.toLocaleString()} rows.`, rationale: 'Counted all rows in the current view.', followUps: examples };
  }
  if ((/\b(over time|trend|by month|monthly|timeline)\b/.test(q)) && schema.dates[0]) {
    const m = measure ?? schema.measures[0];
    if (!m) return { ...base, ok: false, text: 'No numeric field to plot over time.', rationale: '', followUps: examples };
    const ts = timeSeries(rows, schema.dates[0], m, agg === 'count' ? 'count' : agg);
    return {
      ...base, ok: true,
      text: ts.length ? `${prettify(m)} by month: ${ts.length} months from ${ts[0].key} to ${ts[ts.length - 1].key}.` : 'No dated rows found.',
      rationale: `Grouped ${prettify(schema.dates[0])} by month and applied ${agg}.`,
      chart: { type: 'line', title: `${prettify(m)} over time`, categoryKey: 'month', series: [{ key: m, name: prettify(m) }], data: ts.map((x) => ({ month: x.key, [m]: x.value })), rationale: 'Time on the x-axis shows the trend.' },
      table: ts, followUps: [`average ${prettify(m).toLowerCase()} over time`, ...examples.slice(0, 2)],
    };
  }
  if (dim) {
    const m = agg === 'count' ? null : measure ?? schema.measures[0] ?? null;
    const effAgg: AggName = m ? agg : 'count';
    let g = groupAggregate(rows, dim, m, effAgg).sort((a, b) => (bottom ? a.value - b.value : b.value - a.value));
    if (topN) g = g.slice(0, topN);
    const label = m ? `${effAgg === 'sum' ? 'Total' : effAgg === 'avg' ? 'Average' : effAgg === 'min' ? 'Minimum' : 'Maximum'} ${prettify(m)}` : 'Row count';
    const lead = g[0];
    const text = which || topN === 1
      ? `${lead.key} has the ${bottom ? 'lowest' : 'highest'} ${label.toLowerCase()}: ${fmt(lead.value)}.`
      : `${label} by ${prettify(dim)}: ${g.slice(0, 5).map((x) => `${x.key} ${fmt(x.value)}`).join(', ')}${g.length > 5 ? ', …' : ''}.`;
    const valueKey = m ?? 'count';
    return {
      ...base, ok: true, text,
      rationale: `Grouped rows by ${prettify(dim)}${m ? ` and computed ${effAgg} of ${prettify(m)}` : ' and counted rows'}${topN ? `, kept the ${bottom ? 'bottom' : 'top'} ${topN}` : ''}.`,
      chart: { type: g.length <= 6 && !m ? 'donut' : g.length > 10 ? 'bar' : 'column', title: `${label} by ${prettify(dim)}`, categoryKey: dim, series: [{ key: valueKey, name: label }], data: g.map((x) => ({ [dim]: x.key, [valueKey]: x.value })), rationale: 'Categories compared with bars; few categories as part-to-whole.' },
      table: g,
      followUps: [
        m ? `average ${prettify(m).toLowerCase()} by ${prettify(dim).toLowerCase()}` : `count by ${prettify(dim).toLowerCase()}`,
        schema.dates[0] && m ? `${prettify(m).toLowerCase()} over time` : null,
        `bottom 3 ${prettify(dim).toLowerCase()} by ${prettify(m ?? schema.measures[0] ?? dim).toLowerCase()}`,
      ].filter((x): x is string => !!x),
    };
  }
  if (measure) {
    const f = schema.fields.find((x) => x.key === measure)!;
    const vals = rows.map((r) => Number(r[measure])).filter(Number.isFinite);
    const v = agg === 'avg' ? (f.mean ?? 0) : agg === 'min' ? minOf(vals) : agg === 'max' ? maxOf(vals) : agg === 'count' ? vals.length : vals.reduce((a, b) => a + b, 0);
    return {
      ...base, ok: true,
      text: `${agg === 'sum' ? 'Total' : agg === 'avg' ? 'Average' : agg === 'min' ? 'Minimum' : agg === 'max' ? 'Maximum' : 'Count of'} ${prettify(measure)}: ${fmt(v)}.`,
      rationale: `Computed ${agg} of ${prettify(measure)} across ${vals.length.toLocaleString()} rows.`,
      followUps: schema.dimensions.slice(0, 2).map((d) => `${prettify(measure).toLowerCase()} by ${prettify(d).toLowerCase()}`),
    };
  }
  return {
    ...base, ok: false,
    text: "I couldn't match that to fields in this data offline. Try one of the suggestions, or configure an LLM provider for free-form questions.",
    rationale: `Known measures: ${schema.measures.map(prettify).join(', ') || 'none'}. Dimensions: ${schema.dimensions.map(prettify).join(', ') || 'none'}.`,
    followUps: examples,
  };
}

/* ---------------- optional LLM provider ---------------- */

export interface LlmProvider {
  readonly name: string;
  complete(prompt: string, opts?: { signal?: AbortSignal }): Promise<string>;
}

export interface OpenAICompatibleConfig {
  /** Full chat-completions URL, must be https. */
  endpoint: string;
  /** Supplied at runtime by the user or your backend. Never hard-code or persist it in client code. */
  apiKey?: string;
  model: string;
  /** Extra headers, e.g. for a backend proxy that injects credentials server-side. */
  headers?: Record<string, string>;
  timeoutMs?: number;
}

/**
 * Works with any OpenAI-compatible chat-completions endpoint, or your own proxy.
 * Recommended: point `endpoint` at your backend so the key never reaches the browser.
 */
export function createOpenAICompatibleProvider(cfg: OpenAICompatibleConfig): LlmProvider {
  let url: URL;
  try {
    url = new URL(cfg.endpoint);
  } catch {
    throw new Error('Provider endpoint is not a valid URL');
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Provider endpoint must use https (localhost allowed for development)');
  }
  return {
    name: `${url.hostname} · ${cfg.model}`,
    async complete(prompt, opts) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? 30_000);
      opts?.signal?.addEventListener('abort', () => ctrl.abort());
      try {
        const res = await fetch(url, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}), ...cfg.headers },
          body: JSON.stringify({ model: cfg.model, temperature: 0.2, max_tokens: 400, messages: [{ role: 'system', content: 'You are a concise data analyst. Answer only from the provided summary. If the summary is insufficient, say so.' }, { role: 'user', content: prompt }] }),
        });
        if (!res.ok) throw new Error(`Provider returned HTTP ${res.status}`);
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) throw new Error('Provider returned an empty answer');
        return text.trim().slice(0, 4000);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export interface ContextPolicy {
  /** Redacted example values per text/id field (0 = none). Default 0. */
  samplesPerField?: number;
}

/** Mask a value so it shows shape but not content: "Stark Industries" → "S••••••••••••••s (16)". */
export function redactValue(v: unknown): string {
  if (v == null || v === '') return '(blank)';
  if (typeof v === 'number') return `~${Number(v.toPrecision(2))}`;
  const s = String(v);
  const email = /^([^@\s]+)@([^@\s]+)$/.exec(s);
  if (email) return `${email[1][0]}•••@${email[2].replace(/^[^.]+/, '•••')}`;
  if (s.length <= 2) return '••';
  return `${s[0]}${'•'.repeat(Math.min(12, s.length - 2))}${s[s.length - 1]} (${s.length})`;
}

/**
 * Compact summary sent to an external model: schema, aggregates and top category counts.
 * Raw rows are never included. Optional redacted samples show value shapes only.
 */
export function buildLlmContext(rows: Row[], schema = inferSchema(rows), policy: ContextPolicy = {}): string {
  const lines = [`Rows: ${rows.length}`];
  for (const f of schema.fields) {
    if (f.kind === 'number') lines.push(`- ${f.key} (number): sum ${fmt(f.sum ?? 0)}, mean ${fmt(f.mean ?? 0)}, min ${fmt(f.min ?? 0)}, max ${fmt(f.max ?? 0)}`);
    // category values are shared only when at least 3 rows share them (small groups are redacted)
    else if (f.topValues) lines.push(`- ${f.key} (category, ${f.distinct} values): ${f.topValues.map((t) => `${t.count >= 3 ? t.value : redactValue(t.value)}=${t.count}`).join(', ')}`);
    else lines.push(`- ${f.key} (${f.kind}, ${f.distinct} distinct)`);
  }
  const m = schema.measures[0];
  for (const d of schema.dimensions.slice(0, 3)) {
    if (!m) break;
    const g = groupAggregate(rows, d, m, 'sum').sort((a, b) => b.value - a.value).slice(0, 10);
    lines.push(`Sum of ${m} by ${d}: ${g.map((x) => `${x.count >= 3 ? x.key : redactValue(x.key)}=${fmt(x.value)}`).join(', ')}`);
  }
  const n = Math.max(0, Math.min(5, policy.samplesPerField ?? 0));
  if (n) {
    for (const f of schema.fields.filter((x) => x.kind === 'text' || x.kind === 'id')) {
      const samples = rows.slice(0, 200).map((r) => r[f.key]).filter((v) => !isBlank(v)).slice(0, n).map(redactValue);
      lines.push(`Redacted samples of ${f.key}: ${samples.join(', ')}`);
    }
  }
  return lines.join('\n');
}

export async function askWithProvider(provider: LlmProvider, question: string, rows: Row[], opts?: { signal?: AbortSignal }): Promise<Answer> {
  const q = sanitizeQuestion(question);
  if (!q) return { ok: false, text: 'Type a question first.', rationale: '', followUps: [], source: 'llm' };
  const offline = answerQuestion(q, rows);
  try {
    const text = await provider.complete(`Data summary:\n${buildLlmContext(rows)}\n\nQuestion: ${q}`, opts);
    return { ok: true, text, rationale: `Answered by ${provider.name} from an aggregate summary (no raw rows were sent).`, chart: offline.ok ? offline.chart : undefined, followUps: offline.followUps, source: 'llm' };
  } catch (err) {
    return { ...offline, text: `${err instanceof Error ? err.message : 'Provider failed'}. ${offline.ok ? 'Offline answer: ' + offline.text : ''}`.trim(), ok: offline.ok, source: 'offline' };
  }
}

/** Minimal CSV parser (RFC 4180 quotes) for loading datasets. */
export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.length > 1 || r[0] !== '');
  if (!header) return [];
  return body.map((r) => {
    const o: Row = {};
    header.forEach((h, i) => {
      const v = r[i] ?? '';
      o[h.replace(/^\ufeff/, '')] = v !== '' && !Number.isNaN(Number(v)) && /^-?[\d.]+(e[+-]?\d+)?$/i.test(v) ? Number(v) : v;
    });
    return o;
  });
}

export * from './commands.js';
export * from './cleaning.js';
export * from './copilot.js';
export * from './toolkit.js';
export * from './agent.js';
