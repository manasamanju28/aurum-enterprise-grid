/**
 * AI Copilot engine: agents, slash commands and structured replies.
 * Runs deterministic local rules by default. When a provider (secure gateway or
 * OpenAI-compatible endpoint) is supplied, free-form questions that local rules
 * can't answer are sent with an aggregate summary only — never raw rows — and the
 * reply says exactly what was shared.
 */
import { holtForecast, nextLabels, CHART_TYPES, type ChartType } from '@aurum-grid/charts';
import {
  inferSchema, dataQuality, generateInsights, suggestCharts, answerQuestion, sanitizeQuestion, timeSeries, matchField, groupAggregate,
  buildLlmContext, type Row, type Schema, type ChartSpec, type LlmProvider, type ContextPolicy,
} from './index.js';
import { planCleaning, type CleaningPlan, type CleaningRule } from './cleaning.js';
import { fmt, prettify } from './util.js';

export type AgentId = 'general' | 'analyst' | 'quality';

export interface AgentInfo {
  id: AgentId;
  name: string;
  description: string;
}

export const AGENTS: AgentInfo[] = [
  { id: 'general', name: 'Copilot', description: 'Answers questions about the data and the grid, and hands off to specialists.' },
  { id: 'analyst', name: 'Analyst', description: 'Summaries, breakdowns, trends, forecasts, anomalies and chart suggestions.' },
  { id: 'quality', name: 'Data quality', description: 'Finds and fixes missing values, duplicates, inconsistent spellings and bad types.' },
];

export type ReplyBlock =
  | { kind: 'text'; text: string }
  | { kind: 'cards'; cards: Array<{ title: string; detail: string; tone?: 'info' | 'good' | 'warn' | 'error'; prompt?: string }> }
  | { kind: 'table'; caption?: string; columns: string[]; rows: Array<Array<string | number>> }
  | { kind: 'chart'; spec: ChartSpec & { forecast?: number; trendline?: boolean; highlights?: boolean } }
  | { kind: 'proposal'; plan: CleaningPlan; title: string }
  | { kind: 'suggestions'; prompts: string[] }
  | { kind: 'error'; text: string };

export type ReplyEffect = { type: 'switchAgent'; agent: AgentId } | { type: 'clear' } | { type: 'showPrompts' } | { type: 'none' };

export interface CopilotReply {
  agent: AgentId;
  blocks: ReplyBlock[];
  source: 'local' | 'provider';
  /** What left the browser, if anything. */
  disclosure?: string;
  effect?: ReplyEffect;
}

export interface SlashCommand {
  name: string;
  args?: string;
  description: string;
}

export const SLASH_COMMANDS: SlashCommand[] = [
  { name: 'insights', description: 'Key findings about the current rows' },
  { name: 'quality', description: 'Check data quality' },
  { name: 'clean', args: '[rule]', description: 'Propose fixes (trim, numeric, spelling, fill, duplicates) for approval' },
  { name: 'summary', description: 'Summarise the dataset' },
  { name: 'chart', args: '[question]', description: 'Suggest charts, or chart an answer' },
  { name: 'forecast', args: '[measure]', description: 'Forecast the next 3 months' },
  { name: 'anomalies', args: '[measure]', description: 'Find unusual values' },
  { name: 'agent', args: '<copilot|analyst|quality>', description: 'Switch agent' },
  { name: 'prompts', description: 'Show quick prompts' },
  { name: 'clear', description: 'Start a new conversation' },
  { name: 'help', description: 'List commands' },
];

export interface CopilotOptions {
  getRows: () => Row[];
  provider?: LlmProvider | null;
  policy?: ContextPolicy;
  /** Short description of the data, used in replies ("trades", "orders"). */
  noun?: string;
}

export interface AskOptions {
  agent?: AgentId;
  signal?: AbortSignal;
}

const QUALITY_RE = /\b(quality|clean|fix|duplicate|dupes?|missing|blank|gap|spelling|typo|inconsistent|trim|spaces?|bad types?|stored as text|validate)\b/;
const FORECAST_RE = /\b(forecast|predict|projection|project|next (month|quarter|period)s?|outlook)\b/;
const ANOMALY_RE = /\b(anomal\w*|outliers?|unusual|spikes?|odd values)\b/;
const SUMMARY_RE = /\b(summar\w+|overview|describe|profile|what('s| is) in)\b/;
const CHART_RE = /\b(chart|plot|graph|visuali[sz]e|visual)\b/;

/** Words people use for chart types, most specific first. */
const TYPE_WORDS: Array<[RegExp, ChartType]> = [
  [/\b100\s*%?\s*stacked (column|columns)\b/, 'normalizedColumn'], [/\b100\s*%?\s*stacked bars?\b/, 'normalizedBar'], [/\b100\s*%?\s*stacked area\b/, 'normalizedArea'],
  [/\bstacked bars?\b/, 'stackedBar'], [/\bstacked area\b/, 'stackedArea'], [/\bstacked( column)?s?\b/, 'stackedColumn'],
  [/\b(doughnut|donut)\b/, 'donut'], [/\b(nightingale|rose)\b/, 'nightingale'], [/\bpie\b/, 'pie'],
  [/\bsunburst\b/, 'sunburst'], [/\btree\s?map\b/, 'treemap'], [/\bheat\s?map\b/, 'heatmap'],
  [/\bwaterfall|bridge\b/, 'waterfall'], [/\bpyramid\b/, 'pyramid'], [/\bfunnel\b/, 'funnel'],
  [/\bradar area\b/, 'radarArea'], [/\b(radar|spider)\b/, 'radar'], [/\bradial\b/, 'radialBar'],
  [/\bbox\s?(plot|and whisker)s?\b/, 'boxPlot'], [/\brange bar\b/, 'rangeBar'], [/\bhistogram|distribution\b/, 'histogram'],
  [/\bbubble\b/, 'bubble'], [/\bscatter\b/, 'scatter'], [/\bgauge\b/, 'gauge'], [/\bcombo\b/, 'combo'],
  [/\barea\b/, 'area'], [/\b(line|trend)\b/, 'line'], [/\bbar\b/, 'bar'], [/\bcolumns?\b/, 'column'],
];
export function chartTypeFromText(q: string): ChartType | null {
  for (const [re, t] of TYPE_WORDS) if (re.test(q)) return t;
  return null;
}
const chartLabel = (t: ChartType) => CHART_TYPES.find((x) => x.value === t)?.label ?? t;
const INSIGHT_RE = /\b(insights?|findings|what stands out|interesting)\b/;
const HELP_RE = /\b(how do i|how to|shortcut|keyboard|export|undo|group|pivot|filter)\b/;

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
}

export class Copilot {
  constructor(private opts: CopilotOptions) {}

  setProvider(p: LlmProvider | null): void {
    this.opts.provider = p;
  }

  setPolicy(policy: ContextPolicy): void {
    this.opts.policy = policy;
  }

  async ask(input: string, ask: AskOptions = {}): Promise<CopilotReply> {
    const agent = ask.agent ?? 'general';
    throwIfAborted(ask.signal);
    const text = sanitizeQuestion(input);
    if (!text) return { agent, source: 'local', blocks: [{ kind: 'error', text: 'Type a question, pick a quick prompt, or type / to see commands.' }] };
    // let the UI paint a loading state before heavy local work
    await new Promise((r) => setTimeout(r, 0));
    throwIfAborted(ask.signal);
    const rows = this.opts.getRows();
    if (text.startsWith('/')) return this.slash(text, agent, rows, ask);
    const q = text.toLowerCase();
    if (!rows.length && !HELP_RE.test(q)) return { agent, source: 'local', blocks: [{ kind: 'text', text: 'There are no rows to analyse. Clear filters or load data, then ask again.' }] };
    const schema = inferSchema(rows);
    if (agent === 'quality' || QUALITY_RE.test(q)) {
      if (/\b(fix|clean|remove|apply|unify|convert|trim|fill)\b/.test(q)) return this.clean(rows, agent, ruleFrom(q));
      return this.quality(rows, schema, agent);
    }
    if (FORECAST_RE.test(q)) return this.forecast(rows, schema, agent, q);
    if (ANOMALY_RE.test(q)) return this.anomalies(rows, schema, agent, q);
    if (SUMMARY_RE.test(q)) return this.summary(rows, schema, agent);
    if (INSIGHT_RE.test(q)) return this.insights(rows, schema, agent);
    const wantedType = chartTypeFromText(q);
    if ((CHART_RE.test(q) || wantedType) && /\b(by|over time|per|across)\b/.test(q)) {
      const built = this.buildChart(text, rows, schema, agent, wantedType);
      if (built) return built;
    }
    if (CHART_RE.test(q) && !/\bby\b/.test(q)) return this.charts(rows, schema, agent);
    const ans = answerQuestion(text, rows, schema);
    if (ans.ok) {
      const blocks: ReplyBlock[] = [{ kind: 'text', text: ans.text }];
      if (ans.table?.length) {
        blocks.push({ kind: 'table', columns: ['Group', 'Value'], rows: ans.table.slice(0, 12).map((r) => [r.key, Number(r.value.toFixed(2))]) });
      }
      if (ans.chart) blocks.push({ kind: 'chart', spec: ans.chart });
      blocks.push({ kind: 'text', text: `How: ${ans.rationale}` });
      if (ans.followUps.length) blocks.push({ kind: 'suggestions', prompts: ans.followUps.slice(0, 3) });
      return { agent, source: 'local', blocks };
    }
    if (agent === 'general' && HELP_RE.test(q)) return { agent, source: 'local', blocks: [{ kind: 'text', text: gridHelp(q) }] };
    if (this.opts.provider) return this.viaProvider(text, rows, schema, agent, ask.signal, ans.text);
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `I couldn't answer that with local rules. ${ans.rationale}` },
        { kind: 'text', text: 'Try one of these, or choose a secure AI gateway in AI Options for free-form questions.' },
        { kind: 'suggestions', prompts: ans.followUps.slice(0, 4) },
      ],
    };
  }

  /** First message when a panel opens: a few things worth knowing. */
  greet(agent: AgentId): CopilotReply {
    const rows = this.opts.getRows();
    const info = AGENTS.find((a) => a.id === agent)!;
    const blocks: ReplyBlock[] = [{ kind: 'text', text: `Hi! I'm your ${info.name} agent. ${info.description} Ask in plain English, pick a quick prompt, or type / for commands.` }];
    if (!rows.length) return { agent, source: 'local', blocks };
    const schema = inferSchema(rows);
    if (agent === 'quality') {
      const plan = planCleaning(rows);
      const cards = [
        ...plan.summary.map((s) => ({ title: `${s.count} ${s.rule === 'duplicates' ? 'duplicate rows' : s.label.toLowerCase()}`, detail: s.examples[0] ?? s.label, tone: (s.rule === 'duplicates' ? 'error' : 'warn') as 'warn' | 'error', prompt: `Explain the ${s.rule} issues` })),
        ...plan.unfixable.slice(0, 2).map((u) => ({ title: u.message.split(' — ')[0], detail: 'Needs a person to decide.', tone: 'info' as const })),
      ];
      if (cards.length) blocks.push({ kind: 'text', text: 'A few things I noticed:' }, { kind: 'cards', cards: cards.slice(0, 4) });
      else blocks.push({ kind: 'text', text: 'No quality issues found in the current rows.' });
    } else {
      const ins = generateInsights(rows, schema, 4).filter((i) => i.kind !== 'kpi').slice(0, 2);
      if (ins.length) blocks.push({ kind: 'cards', cards: ins.map((i) => ({ title: i.title, detail: i.detail, tone: 'info' as const })) });
    }
    return { agent, source: 'local', blocks };
  }

  private slash(text: string, agent: AgentId, rows: Row[], ask: AskOptions): Promise<CopilotReply> | CopilotReply {
    const [cmd, ...rest] = text.slice(1).split(/\s+/);
    const arg = rest.join(' ');
    const schema = inferSchema(rows);
    switch (cmd.toLowerCase()) {
      case 'help':
        return { agent, source: 'local', blocks: [{ kind: 'table', caption: 'Commands', columns: ['Command', 'What it does'], rows: SLASH_COMMANDS.map((c) => [`/${c.name}${c.args ? ` ${c.args}` : ''}`, c.description]) }] };
      case 'insights':
        return this.insights(rows, schema, agent);
      case 'quality':
        return this.quality(rows, schema, agent);
      case 'clean':
        return this.clean(rows, agent, ruleFrom(arg.toLowerCase()));
      case 'summary':
        return this.summary(rows, schema, agent);
      case 'chart':
        return arg ? this.ask(arg, { ...ask, agent: 'analyst' }) : this.charts(rows, schema, agent);
      case 'forecast':
        return this.forecast(rows, schema, agent, arg.toLowerCase());
      case 'anomalies':
        return this.anomalies(rows, schema, agent, arg.toLowerCase());
      case 'agent': {
        const a = arg.toLowerCase();
        const target: AgentId | null = /quality|clean/.test(a) ? 'quality' : /analy/.test(a) ? 'analyst' : /copilot|general/.test(a) ? 'general' : null;
        if (!target) return { agent, source: 'local', blocks: [{ kind: 'error', text: 'Unknown agent. Use /agent copilot, /agent analyst or /agent quality.' }] };
        return { agent: target, source: 'local', effect: { type: 'switchAgent', agent: target }, blocks: [{ kind: 'text', text: `Switched to the ${AGENTS.find((x) => x.id === target)!.name} agent.` }] };
      }
      case 'prompts':
        return { agent, source: 'local', effect: { type: 'showPrompts' }, blocks: [{ kind: 'suggestions', prompts: suggestPrompts(schema).flatMap((g) => g.prompts).slice(0, 8) }] };
      case 'clear':
        return { agent, source: 'local', effect: { type: 'clear' }, blocks: [] };
      default:
        return { agent, source: 'local', blocks: [{ kind: 'error', text: `Unknown command /${cmd}. Type /help to see commands.` }] };
    }
  }

  private quality(rows: Row[], schema: Schema, agent: AgentId): CopilotReply {
    const issues = dataQuality(rows, schema);
    const plan = planCleaning(rows);
    const blocks: ReplyBlock[] = [{
      kind: 'cards',
      cards: issues.slice(0, 6).map((i) => ({ title: i.title, detail: i.detail, tone: i.severity === 'error' ? 'error' : i.severity === 'warning' ? 'warn' : 'info' })),
    }];
    const fixable = plan.fixes.length + plan.removals.length;
    if (fixable) {
      blocks.push({ kind: 'text', text: `${fixable} change${fixable === 1 ? '' : 's'} can be fixed automatically. Review the proposal before anything changes.` });
      blocks.push({ kind: 'proposal', plan, title: 'Proposed fixes' });
    } else blocks.push({ kind: 'text', text: 'Nothing can be fixed automatically.' });
    return { agent, source: 'local', blocks };
  }

  private clean(rows: Row[], agent: AgentId, rule: CleaningRule | null): CopilotReply {
    const plan = planCleaning(rows, rule ? { rules: [rule] } : {});
    const n = plan.fixes.length + plan.removals.length;
    if (!n) return { agent, source: 'local', blocks: [{ kind: 'text', text: rule ? `No ${rule} issues to fix.` : 'There is nothing to fix automatically.' }, ...(plan.unfixable.length ? [{ kind: 'cards' as const, cards: plan.unfixable.slice(0, 4).map((u) => ({ title: u.message, detail: `Rows ${u.rows.slice(0, 6).map((r) => r + 1).join(', ')}${u.rows.length > 6 ? '…' : ''}`, tone: 'info' as const })) }] : [])] };
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `Here's what I'd change. Nothing is applied until you approve, and you can undo afterwards.` },
        { kind: 'proposal', plan, title: rule ? `Proposed ${rule} fixes` : 'Proposed fixes' },
      ],
    };
  }

  private summary(rows: Row[], schema: Schema, agent: AgentId): CopilotReply {
    const noun = this.opts.noun ?? 'rows';
    const lines = [`${rows.length.toLocaleString()} ${noun} with ${schema.fields.length} fields.`];
    const m = schema.measures[0];
    if (m) {
      const f = schema.fields.find((x) => x.key === m)!;
      lines.push(`${prettify(m)} totals ${fmt(f.sum ?? 0)} (average ${fmt(f.mean ?? 0)}, range ${fmt(f.min ?? 0)} to ${fmt(f.max ?? 0)}).`);
    }
    for (const d of schema.dimensions.slice(0, 2)) {
      const f = schema.fields.find((x) => x.key === d)!;
      lines.push(`${prettify(d)} has ${f.distinct} values; most common is ${f.topValues?.[0]?.value} (${f.topValues?.[0]?.count}).`);
    }
    if (schema.dates[0]) {
      const ds = rows.map((r) => String(r[schema.dates[0]] ?? '')).filter(Boolean).sort();
      lines.push(`Dates run from ${ds[0]} to ${ds[ds.length - 1]}.`);
    }
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: lines.join(' ') },
        { kind: 'table', caption: 'Fields', columns: ['Field', 'Type', 'Distinct', 'Missing'], rows: schema.fields.slice(0, 14).map((f) => [prettify(f.key), f.kind, f.distinct, `${(f.missingPct * 100).toFixed(1)}%`]) },
      ],
    };
  }

  private insights(rows: Row[], schema: Schema, agent: AgentId): CopilotReply {
    const ins = generateInsights(rows, schema, 6);
    const chart = ins.find((i) => i.chart)?.chart;
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'cards', cards: ins.map((i) => ({ title: i.title, detail: i.detail, tone: i.kind === 'concentration' ? 'warn' : 'info' })) },
        ...(chart ? [{ kind: 'chart' as const, spec: chart }] : []),
      ],
    };
  }

  /**
   * "Show P&L by desk as a donut", "heatmap of notional by desk and region", "box plot of salary by department".
   * Picks the measure, one or two dimensions and the aggregation from the text, then shapes the data
   * for the requested chart type (raw rows for statistical charts, a pivot for two dimensions).
   */
  private buildChart(text: string, rows: Row[], schema: Schema, agent: AgentId, wanted: ChartType | null): CopilotReply | null {
    const q = text.toLowerCase();
    const dimKeys = [...schema.dimensions, ...schema.fields.filter((f) => f.kind === 'text' && f.distinct < 200).map((f) => f.key)];
    const measure = matchField(q, schema.measures) ?? (/\b(count|how many|number of)\b/.test(q) ? undefined : schema.measures[0]);
    const byPart = q.split(/\bby\b/).slice(1).join(' by ');
    const parts = byPart.split(/\band\b|,|\bthen\b/);
    const dim1 = matchField(parts[0] ?? '', dimKeys.filter((k) => k !== measure));
    const dim2 = parts[1] ? matchField(parts[1], dimKeys.filter((k) => k !== dim1 && k !== measure)) : undefined;
    const agg: 'sum' | 'avg' | 'count' | 'min' | 'max' = /\b(average|avg|mean)\b/.test(q) ? 'avg' : /\b(count|how many|number of)\b/.test(q) || !measure ? 'count' : /\b(min|minimum|lowest)\b/.test(q) ? 'min' : /\b(max|maximum|highest)\b/.test(q) ? 'max' : 'sum';
    const timeWanted = /\b(over time|by month|monthly|trend|timeline)\b/.test(q) && schema.dates[0];
    const mLabel = measure ? prettify(measure) : 'Count';
    const aggLabel = agg === 'sum' ? 'Total ' : agg === 'avg' ? 'Average ' : agg === 'count' ? '' : `${agg[0].toUpperCase()}${agg.slice(1)} `;
    let type: ChartType = wanted ?? (timeWanted ? 'line' : dim2 ? 'stackedColumn' : 'column');
    let spec: ChartSpec & { forecast?: number; trendline?: boolean };
    if (timeWanted && !dim1) {
      const ts = timeSeries(rows, schema.dates[0], (measure ?? null) as string, agg === 'count' ? 'count' : agg === 'avg' ? 'avg' : 'sum');
      if (!ts.length) return null;
      const key = measure ?? 'count';
      if (!wanted) type = 'line';
      spec = { type, title: `${aggLabel}${mLabel} by month`, categoryKey: 'month', series: [{ key, name: mLabel }], data: ts.map((t) => ({ month: t.key, [key]: t.value })), rationale: 'Monthly totals in date order.' };
    } else if (!dim1) {
      return null;
    } else if (['boxPlot', 'rangeBar', 'histogram'].includes(type) && measure) {
      spec = { type, title: `${mLabel} distribution by ${prettify(dim1)}`, categoryKey: dim1, series: [{ key: measure, name: mLabel }], data: rows.map((r) => ({ [dim1]: String(r[dim1] ?? '(blank)'), [measure]: r[measure] })), rationale: 'Uses every row, so you see the spread, not just a total.' };
    } else if (type === 'scatter' || type === 'bubble') {
      const ms = schema.measures.filter((m) => q.includes(prettify(m).toLowerCase()) || q.includes(m.toLowerCase()));
      const [x, y] = ms.length >= 2 ? ms : schema.measures;
      if (!x || !y) return null;
      spec = { type, title: `${prettify(y)} vs ${prettify(x)}`, categoryKey: dim1, series: [{ key: x, name: prettify(x) }, { key: y, name: prettify(y) }], data: rows.slice(0, 2000), rationale: 'Each point is one row.' };
    } else if (dim2) {
      const values = [...new Set(rows.map((r) => String(r[dim2] ?? '(blank)')))].slice(0, 12);
      const groups = new Map<string, Row>();
      const counts = new Map<string, number>();
      for (const r of rows) {
        const a = String(r[dim1] ?? '(blank)');
        const b = String(r[dim2] ?? '(blank)');
        if (!values.includes(b)) continue;
        const g = groups.get(a) ?? { [dim1]: a, ...Object.fromEntries(values.map((v) => [v, 0])) };
        const v = measure ? Number(r[measure]) || 0 : 1;
        const k = `${a}\u0000${b}`;
        counts.set(k, (counts.get(k) ?? 0) + 1);
        const cur = Number(g[b]) || 0;
        g[b] = agg === 'max' ? Math.max(counts.get(k) === 1 ? -Infinity : cur, v) : agg === 'min' ? Math.min(counts.get(k) === 1 ? Infinity : cur, v) : cur + (agg === 'count' ? 1 : v);
        groups.set(a, g);
      }
      if (agg === 'avg') for (const [a, g] of groups) for (const b of values) g[b] = (Number(g[b]) || 0) / (counts.get(`${a}\u0000${b}`) || 1);
      if (!wanted || ['column', 'bar', 'pie', 'donut'].includes(type)) type = wanted === 'bar' ? 'stackedBar' : wanted === 'pie' || wanted === 'donut' ? 'sunburst' : wanted && wanted !== 'column' ? wanted : 'stackedColumn';
      spec = { type, title: `${aggLabel}${mLabel} by ${prettify(dim1)} and ${prettify(dim2)}`, categoryKey: dim1, series: values.map((v) => ({ key: v, name: v })), data: [...groups.values()], rationale: `Rows grouped by ${prettify(dim1)}, split by ${prettify(dim2)}.` };
    } else {
      const g = groupAggregate(rows, dim1, measure ?? null, agg).sort((a, b) => b.value - a.value).slice(0, 30);
      const key = measure ?? 'count';
      if (type === 'gauge') {
        const total = g.reduce((s2, x) => s2 + x.value, 0);
        spec = { type, title: `${aggLabel}${mLabel}`, categoryKey: 'label', series: [{ key, name: mLabel }], data: [{ label: 'Total', [key]: total }], rationale: 'One number on a dial.' };
      } else {
        spec = { type, title: `${aggLabel}${mLabel} by ${prettify(dim1)}`, categoryKey: dim1, series: [{ key, name: mLabel }], data: g.map((x) => ({ [dim1]: x.key, [key]: x.value })), rationale: `Rows grouped by ${prettify(dim1)}${measure ? ` with the ${agg} of ${mLabel}` : ' and counted'}.` };
      }
    }
    const alt = ((spec.series.length > 1 ? ['stackedColumn', 'heatmap', 'stackedBar', 'radar', 'normalizedColumn'] : spec.categoryKey === 'month' ? ['area', 'column', 'line'] : ['column', 'donut', 'treemap', 'bar', 'funnel']) as ChartType[]).filter((t) => t !== spec.type);
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `Here's a ${chartLabel(spec.type).toLowerCase()} chart of ${spec.title.charAt(0).toLowerCase()}${spec.title.slice(1)}${wanted && wanted !== spec.type ? ` (${chartLabel(wanted).toLowerCase()} needs a single breakdown, so I used ${chartLabel(spec.type).toLowerCase()})` : ''}. Change the type with the picker on the chart.` },
        { kind: 'chart', spec },
        { kind: 'text', text: `How: ${spec.rationale} Built locally from ${rows.length.toLocaleString()} ${this.opts.noun ?? 'rows'}.` },
        { kind: 'suggestions', prompts: alt.slice(0, 3).map((t) => `Show ${spec.title.charAt(0).toLowerCase()}${spec.title.slice(1)} as a ${chartLabel(t).toLowerCase()}`) },
      ],
    };
  }

  private charts(rows: Row[], schema: Schema, agent: AgentId): CopilotReply {
    const specs = suggestCharts(rows, schema).slice(0, 3);
    if (!specs.length) return { agent, source: 'local', blocks: [{ kind: 'text', text: 'There are no numeric or categorical fields to chart.' }] };
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `I'd start with ${specs.map((s) => s.title.toLowerCase()).join(', ')}.` },
        ...specs.flatMap((s) => [{ kind: 'chart' as const, spec: s }, { kind: 'text' as const, text: `Why: ${s.rationale}` }]),
      ],
    };
  }

  private forecast(rows: Row[], schema: Schema, agent: AgentId, q: string): CopilotReply {
    const date = schema.dates[0];
    const measure = schema.measures.find((m) => q.includes(m.toLowerCase()) || q.includes(prettify(m).toLowerCase())) ?? schema.measures.find((m) => /pnl|revenue|sales|amount/i.test(m)) ?? schema.measures[0];
    if (!date || !measure) return { agent, source: 'local', blocks: [{ kind: 'text', text: 'A forecast needs a date field and a numeric field. This data has neither pair.' }] };
    const ts = timeSeries(rows, date, measure);
    if (ts.length < 3) return { agent, source: 'local', blocks: [{ kind: 'text', text: `There are only ${ts.length} months of ${prettify(measure)} — at least 3 are needed to forecast.` }] };
    const fc = holtForecast(ts.map((t) => t.value), 3);
    const labels = nextLabels(ts.map((t) => t.key), 3);
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `${prettify(measure)} forecast for ${labels.join(', ')}: ${fc.map((p) => fmt(p.value)).join(', ')}. The shaded band is an approximate 95% range from Holt's linear method; treat it as a guide, not a prediction of record.` },
        { kind: 'chart', spec: { type: 'line', title: `${prettify(measure)} with 3-month forecast`, categoryKey: 'month', series: [{ key: measure, name: prettify(measure) }], data: ts.map((t) => ({ month: t.key, [measure]: t.value })), rationale: 'Monthly totals with a 3-month projection.', forecast: 3, trendline: true } },
        { kind: 'table', caption: 'Forecast', columns: ['Month', 'Forecast', 'Low', 'High'], rows: fc.map((p, i) => [labels[i], fmt(p.value), fmt(p.low), fmt(p.high)]) },
      ],
    };
  }

  private anomalies(rows: Row[], schema: Schema, agent: AgentId, q: string): CopilotReply {
    const measure = schema.measures.find((m) => q.includes(m.toLowerCase()) || q.includes(prettify(m).toLowerCase())) ?? schema.measures[0];
    if (!measure) return { agent, source: 'local', blocks: [{ kind: 'text', text: 'There is no numeric field to scan for anomalies.' }] };
    const vals = rows.map((r, i) => ({ i, v: Number(r[measure]) })).filter((x) => Number.isFinite(x.v));
    const sorted = vals.map((x) => x.v).sort((a, b) => a - b);
    const qq = (p: number) => sorted[Math.floor((sorted.length - 1) * p)];
    const q1 = qq(0.25);
    const q3 = qq(0.75);
    const iqr = q3 - q1;
    const lo = q1 - 3 * iqr;
    const hi = q3 + 3 * iqr;
    const out = vals.filter((x) => x.v < lo || x.v > hi).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const idField = schema.fields.find((f) => f.kind === 'id')?.key;
    if (!out.length) return { agent, source: 'local', blocks: [{ kind: 'text', text: `No extreme ${prettify(measure)} values: everything sits between ${fmt(lo)} and ${fmt(hi)} (3×IQR).` }] };
    return {
      agent,
      source: 'local',
      blocks: [
        { kind: 'text', text: `${out.length} ${prettify(measure)} value${out.length === 1 ? '' : 's'} fall outside ${fmt(lo)} … ${fmt(hi)} (3× the interquartile range).` },
        { kind: 'table', caption: 'Most extreme', columns: [idField ? prettify(idField) : 'Row', prettify(measure), ...schema.dimensions.slice(0, 2).map(prettify)], rows: out.slice(0, 8).map((x) => [idField ? String(rows[x.i][idField]) : x.i + 1, fmt(x.v), ...schema.dimensions.slice(0, 2).map((d) => String(rows[x.i][d] ?? ''))]) },
      ],
    };
  }

  private async viaProvider(text: string, rows: Row[], schema: Schema, agent: AgentId, signal: AbortSignal | undefined, offlineNote: string): Promise<CopilotReply> {
    const p = this.opts.provider!;
    const policy = this.opts.policy ?? {};
    const context = buildLlmContext(rows, schema, policy);
    const disclosure = `Sent to ${p.name}: field names, totals and category counts${policy.samplesPerField ? `, plus ${policy.samplesPerField} redacted sample value(s) per text field` : ''}. No raw rows were sent.`;
    try {
      const answer = await p.complete(`Data summary:\n${context}\n\nQuestion: ${text}`, { signal });
      return { agent, source: 'provider', disclosure, blocks: [{ kind: 'text', text: answer }] };
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      return { agent, source: 'local', blocks: [{ kind: 'error', text: `${p.name} didn't answer: ${(err as Error).message}. Local rules said: ${offlineNote}` }] };
    }
  }
}

function ruleFrom(q: string): CleaningRule | null {
  if (/\bduplicat|dupes?\b/.test(q)) return 'duplicates';
  if (/\bspelling|typo|inconsistent|case\b/.test(q)) return 'spelling';
  if (/\bspaces?|trim|whitespace\b/.test(q)) return 'trim';
  if (/\bnumber|numeric|stored as text|types?\b/.test(q)) return 'numeric';
  if (/\bfill|gaps?|blanks?|missing\b/.test(q)) return 'fill';
  return null;
}

function gridHelp(q: string): string {
  if (/export/.test(q)) return 'Use Export CSV or Export Excel in the toolbar, or right-click a cell and choose Export. Exports follow the current filters, sort and visible columns.';
  if (/undo/.test(q)) return 'Ctrl+Z undoes the last cell edit (Ctrl+Y redoes). In "Ask the grid", Undo reverts the last AI-applied view change.';
  if (/pivot/.test(q)) return 'Open the Columns panel on the right of the grid and switch on Pivot mode.';
  if (/group/.test(q)) return 'Drag a column header into the bar above the grid, or type "group by desk" in Ask the grid.';
  if (/filter/.test(q)) return 'Type in a column\'s floating filter, open its header menu, use Advanced filter, or type "only EMEA" in Ask the grid.';
  return 'Arrow keys move between cells, Enter edits, Space selects, Ctrl+C/V copy and paste, Alt+↓ on a header opens its menu, and Ctrl/Cmd+I opens this panel.';
}

/* ------------------------------------------------------------------ *
 * Providers
 * ------------------------------------------------------------------ */

export interface GatewayConfig {
  name: string;
  /** Your server endpoint. It holds any model credentials; the browser never sees them. */
  endpoint: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export function validateEndpoint(raw: string, kind: 'http' | 'ws' = 'http'): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(raw.trim(), typeof location !== 'undefined' ? location.href : undefined);
  } catch {
    return { ok: false, error: 'That is not a valid URL.' };
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password) return { ok: false, error: 'Remove credentials from the URL; send them from your server instead.' };
  if (kind === 'ws') {
    if (url.protocol === 'ws:' && !local) return { ok: false, error: 'Use wss:// — ws:// is unencrypted and is only allowed for localhost.' };
    if (url.protocol !== 'wss:' && url.protocol !== 'ws:') return { ok: false, error: 'WebSocket URLs must start with wss://.' };
  } else {
    if (url.protocol === 'http:' && !local) return { ok: false, error: 'Use https:// — plain http is only allowed for localhost.' };
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, error: 'Endpoints must use https://.' };
  }
  return { ok: true, url };
}

/**
 * A "secure gateway": your own server receives `{ question, context, policy }` and returns
 * `{ answer }`. Keys and model choice live on the server. The policy tells the server
 * exactly what the browser shared so it can log and enforce it.
 */
export function createGatewayProvider(cfg: GatewayConfig, policy: ContextPolicy = {}): LlmProvider {
  const v = validateEndpoint(cfg.endpoint);
  if (!v.ok) throw new Error(v.error);
  const url = v.url;
  return {
    name: cfg.name || url.hostname,
    async complete(prompt, opts) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? 30_000);
      opts?.signal?.addEventListener('abort', () => ctrl.abort());
      try {
        const [context, question] = prompt.split(/\n\nQuestion: /);
        const res = await fetch(url, {
          method: 'POST',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          signal: ctrl.signal,
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', ...cfg.headers },
          body: JSON.stringify({ question: question ?? prompt, context: context.replace(/^Data summary:\n/, ''), policy: { rawRows: false, samplesPerField: policy.samplesPerField ?? 0, redacted: true } }),
        });
        if (!res.ok) throw new Error(`Gateway returned HTTP ${res.status}`);
        const json = await res.json().catch(() => null);
        const answer = json?.answer;
        if (typeof answer !== 'string' || !answer.trim()) throw new Error('Gateway returned no answer');
        return answer.trim().slice(0, 4000);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/* ------------------------------------------------------------------ *
 * Quick prompts & saved prompts
 * ------------------------------------------------------------------ */

export interface PromptGroup {
  category: string;
  prompts: string[];
}

export function suggestPrompts(schema: Schema): PromptGroup[] {
  const m = schema.measures.find((x) => /pnl|revenue|sales|amount|salary/i.test(x)) ?? schema.measures[0];
  const d = schema.dimensions[0];
  const d2 = schema.dimensions[1];
  const M = m ? prettify(m).toLowerCase() : 'values';
  const D = d ? prettify(d).toLowerCase() : 'category';
  const groups: PromptGroup[] = [
    { category: 'Insights', prompts: ['Summarize this data', 'What stands out?', ...(m && d ? [`Which ${D} has the highest ${M}?`, `Average ${M} by ${D}`] : [])] },
    { category: 'Data quality', prompts: ['Check data quality', 'Fix all fixable issues', 'Remove duplicates', 'Unify inconsistent spellings'] },
    { category: 'Charts', prompts: ['Suggest charts', ...(m && d ? [`Show ${M} by ${D} as a donut`, `Box plot of ${M} by ${D}`] : []), ...(m && d && d2 ? [`Heatmap of ${M} by ${D} and ${prettify(d2).toLowerCase()}`] : []), ...(m && d2 ? [`${M} by ${prettify(d2).toLowerCase()} as a treemap`] : [])] },
  ];
  if (schema.dates[0] && m) groups.push({ category: 'Forecasts & anomalies', prompts: [`Forecast ${M}`, `${prettify(m)} over time`, `Find unusual ${M} values`] });
  else if (m) groups.push({ category: 'Anomalies', prompts: [`Find unusual ${M} values`] });
  return groups;
}

export interface PromptStore {
  list(): string[];
  add(prompt: string): string[];
  remove(prompt: string): string[];
  readonly persistent: boolean;
}

/** Saved prompts kept in this browser (localStorage). Falls back to memory when storage is blocked. */
export function createPromptStore(key: string, storage?: Pick<Storage, 'getItem' | 'setItem'> | null): PromptStore {
  let mem: string[] = [];
  let store: Pick<Storage, 'getItem' | 'setItem'> | null = null;
  try {
    store = storage === undefined ? globalThis.localStorage ?? null : storage;
    store?.getItem('__probe__');
  } catch {
    store = null;
  }
  const k = `aurum-grid.prompts.${key}`;
  const read = (): string[] => {
    if (!store) return mem;
    try {
      const v = JSON.parse(store.getItem(k) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 30) : [];
    } catch {
      return [];
    }
  };
  const write = (list: string[]) => {
    mem = list;
    try {
      store?.setItem(k, JSON.stringify(list));
    } catch {
      /* quota or blocked: keep in memory */
    }
    return list;
  };
  return {
    persistent: !!store,
    list: read,
    add(prompt) {
      const p = sanitizeQuestion(prompt);
      if (!p) return read();
      return write([p, ...read().filter((x) => x.toLowerCase() !== p.toLowerCase())].slice(0, 30));
    },
    remove(prompt) {
      return write(read().filter((x) => x !== prompt));
    },
  };
}

/** Markdown export of a reply, for copying into notes or another tool. */
export function replyToMarkdown(r: CopilotReply): string {
  const out: string[] = [];
  for (const b of r.blocks) {
    if (b.kind === 'text' || b.kind === 'error') out.push(b.text);
    if (b.kind === 'cards') out.push(b.cards.map((c) => `- **${c.title}** — ${c.detail}`).join('\n'));
    if (b.kind === 'table') out.push([`| ${b.columns.join(' | ')} |`, `| ${b.columns.map(() => '---').join(' | ')} |`, ...b.rows.map((row) => `| ${row.join(' | ')} |`)].join('\n'));
    if (b.kind === 'chart') out.push(`_Chart: ${b.spec.title}_`);
    if (b.kind === 'proposal') out.push(b.plan.summary.map((s) => `- ${s.label}: ${s.count}`).join('\n'));
  }
  return out.filter(Boolean).join('\n\n');
}

