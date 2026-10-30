/**
 * Built-in rules engine for the Studio demo — NOT a language model. It turns common requests
 * ("add a pie chart of notional by rating", "filter this page to EMEA", "which desk made the most?")
 * into the same tool calls an LLM would make, so the Studio works with no AI account.
 * Connect a real model in the Studio to handle anything beyond these patterns.
 */
import type { LlmAdapter, AgentToolCall, AgentMessage } from '@aurum-grid/ai';
import { datasetFields, type ReportStore } from '@aurum-grid/dashboard';

const CHART_WORDS: Array<[RegExp, string]> = [
  [/\bdonut|doughnut\b/, 'donut'], [/\bpie\b/, 'pie'], [/\bline|trend|over time\b/, 'line'], [/\barea\b/, 'area'],
  [/\btreemap\b/, 'treemap'], [/\bbar\b/, 'bar'], [/\bscatter\b/, 'scatter'], [/\bcolumn|chart|graph|plot\b/, 'column'],
];
const SYNONYMS: Record<string, string[]> = {
  pnl: ['pnl', 'p&l', 'p & l', 'profit', 'profits', 'money', 'made'], notional: ['notional', 'exposure', 'volume', 'size'], quantity: ['quantity', 'qty', 'units'],
  price: ['price'], desk: ['desk', 'desks'], region: ['region', 'regions'], trader: ['trader', 'traders'], status: ['status'], currency: ['currency', 'ccy'],
  counterparty: ['counterparty', 'counterparties', 'cpty', 'bank'], 'counterparties.rating': ['rating', 'credit rating', 'ratings'],
  'counterparties.sector': ['sector'], 'counterparties.country': ['country', 'countries'], result: ['result', 'outcome', 'profit or loss'], pnlPct: ['margin', 'return', 'pnl %', 'p&l %'],
};

export function createStudioRulesAdapter(store: ReportStore): LlmAdapter {
  let seq = 0;
  const call = (name: string, args: unknown): AgentToolCall => ({ id: `r${++seq}`, name, arguments: args });
  const fields = () => datasetFields(store.model(), store.get().base);
  const numeric = () => {
    const r = store.rows()[0] ?? {};
    return fields().filter((f) => typeof r[f] === 'number');
  };
  const findField = (text: string, onlyNumeric?: boolean): string | undefined => {
    const pool = onlyNumeric ? numeric() : fields();
    let best: { f: string; at: number } | undefined;
    for (const f of pool) {
      for (const w of [...(SYNONYMS[f] ?? []), f.toLowerCase()]) {
        const at = text.search(new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\b`));
        if (at >= 0 && (!best || at < best.at)) best = { f, at };
      }
    }
    return best?.f;
  };
  const values = () => {
    const out: Array<{ field: string; value: string }> = [];
    const rows = store.rows(store.get().pages[0]?.id);
    for (const f of fields().filter((x) => !numeric().includes(x))) {
      const set = new Set(rows.slice(0, 4000).map((r) => r[f]).filter((v) => typeof v === 'string' && v.length > 1) as string[]);
      if (set.size > 0 && set.size <= 40) for (const v of set) out.push({ field: f, value: v });
    }
    return out;
  };
  const plan = (raw: string): { calls: AgentToolCall[]; text?: string } => {
    const q = raw.toLowerCase();
    const titled = raw.match(/["“](.+?)["”]/)?.[1];
    if (/\b(add|new|create)\b.*\bpage\b/.test(q)) {
      const title = titled ?? raw.replace(/.*\bpage\b\s*(called|named)?\s*/i, '').trim() ?? 'New page';
      return { calls: [call('add_page', { title: (title || 'New page').slice(0, 60) })] };
    }
    if (/\b(go to|open|switch to|show)\b.*\bpage\b/.test(q)) {
      const page = store.get().pages.find((p) => q.includes(p.title.toLowerCase()));
      if (page) return { calls: [call('go_to_page', { pageId: page.id })] };
    }
    if (/\b(clear|remove|reset)\b.*\bfilters?\b/.test(q)) return { calls: [call('set_page_filters', { filters: [] })] };
    if (/\b(remove|delete)\b/.test(q)) {
      const w = store.page().widgets.find((x) => q.includes(x.title.toLowerCase()));
      if (w) return { calls: [call('remove_widget', { widgetId: w.id })] };
      return { calls: [], text: 'Tell me which widget to remove by its title.' };
    }
    if (/\b(filter|only|just|limit|restrict)\b/.test(q)) {
      const hits = values().filter((v) => new RegExp(`\\b${v.value.toLowerCase().replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\b`).test(q));
      if (hits.length) {
        const byField = new Map<string, string[]>();
        for (const h of hits) byField.set(h.field, [...(byField.get(h.field) ?? []), h.value]);
        const filters = [...byField].map(([field, vs]) => (vs.length === 1 ? { field, op: '=', value: vs[0] } : { field, op: 'in', value: vs }));
        const add = /\b(also|and also|plus)\b/.test(q) ? store.page().filters : [];
        return { calls: [call('set_page_filters', { filters: [...add, ...filters] })] };
      }
      return { calls: [], text: 'I couldn\'t find a value to filter on. Try e.g. "filter this page to EMEA" or "only rating A".' };
    }
    const by = q.split(/\bby\b|\bper\b|\bfor each\b/);
    const measure = findField(by[0], true) ?? (/\bhow many|count|number of\b/.test(q) ? '*' : undefined);
    const dimension = by.length > 1 ? findField(by.slice(1).join(' ')) : undefined;
    if (/\b(add|create|new|make|build|show me a|insert)\b/.test(q) || /\b(chart|graph|kpi|card|table|grid)\b/.test(q)) {
      if (/\b(kpi|card|tile|headline)\b/.test(q) || (/\btotal\b/.test(q) && !dimension && !/\b(chart|table)\b/.test(q))) {
        if (!measure || measure === '*') return { calls: [], text: 'Which number should the KPI show? e.g. "add a KPI of total notional".' };
        return { calls: [call('add_widget', { type: 'kpi', title: titled ?? `Total ${label(measure)}`, measure, agg: /\baverage|avg|mean\b/.test(q) ? 'avg' : 'sum' })] };
      }
      if (/\b(table|grid|list)\b/.test(q)) {
        const cols = fields().filter((f) => q.includes(f.toLowerCase()) || (SYNONYMS[f] ?? []).some((w) => q.includes(w))).slice(0, 8);
        return { calls: [call('add_widget', { type: 'grid', title: titled ?? 'Trades', ...(cols.length ? { columns: cols } : {}) })] };
      }
      if (measure && dimension) {
        const chartType = CHART_WORDS.find(([re]) => re.test(q))?.[1] ?? 'column';
        return { calls: [call('add_widget', { type: 'chart', chartType, title: titled ?? `${label(measure === '*' ? 'Trades' : measure)} by ${label(dimension)}`, measure: measure === '*' ? dimension : measure, dimension, agg: measure === '*' ? 'count' : /\baverage|avg|mean\b/.test(q) ? 'avg' : 'sum' })] };
      }
      return { calls: [], text: 'Tell me what to measure and how to split it, e.g. "add a donut of notional by rating".' };
    }
    if (measure || dimension) {
      const dim = dimension ?? findField(q.replace(measure ?? '', ''));
      return { calls: [call('query_data', { measure: measure ?? '*', agg: measure === '*' || !measure ? 'count' : /\baverage|avg|mean\b/.test(q) ? 'avg' : 'sum', ...(dim && dim !== measure ? { groupBy: dim } : {}), limit: 8 })] };
    }
    return { calls: [], text: 'I can add pages, KPIs, charts and tables, filter a page, or answer questions like "which desk made the most money?". Connect a language model for anything else.' };
  };

  return {
    name: 'Built-in rules (no LLM)',
    async chat({ messages }: { messages: AgentMessage[] }) {
      const last = messages[messages.length - 1];
      if (last.role === 'user') {
        const p = plan(last.content);
        return p.calls.length ? { toolCalls: p.calls } : { text: p.text };
      }
      // after tools ran: summarise their results
      const results: string[] = [];
      for (let i = messages.length - 1; i >= 0 && messages[i].role === 'tool'; i--) {
        const m = messages[i];
        let r: Record<string, unknown> = {};
        try { r = JSON.parse(m.content); } catch { /* keep empty */ }
        if (r.error) { results.unshift(`Couldn't do that: ${String(r.error)}${Array.isArray(r.problems) ? ` (${(r.problems as string[]).slice(0, 2).join('; ')})` : ''}`); continue; }
        if (m.name === 'query_data') {
          const rows = (r.rows as Array<Record<string, unknown>>) ?? [];
          const top = rows.slice(0, 5).map((x) => { const v = Object.values(x); return v.length > 1 ? `${v[0]}: ${fmt(v[1])}` : fmt(v[0]); });
          results.unshift(rows.length ? `Here's what I found — ${top.join(' · ')}.` : 'No rows match.');
        } else if (m.name === 'add_widget') results.unshift('Added the widget to the page.');
        else if (m.name === 'add_page') results.unshift('Added the page — ask me to add charts or KPIs to it.');
        else if (m.name === 'set_page_filters') results.unshift(r.filters ? `Filtered this page — ${fmt(r.rows)} rows now.` : 'Cleared the page filters.');
        else if (m.name === 'remove_widget') results.unshift('Removed it.');
        else if (m.name === 'go_to_page') results.unshift('Done.');
      }
      return { text: results.join(' ') || 'Done.' };
    },
  };
}

const fmt = (v: unknown) => (typeof v === 'number' ? new Intl.NumberFormat('en-GB', { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 }).format(v) : String(v ?? ''));
export const label = (f: string) => {
  const map: Record<string, string> = { pnl: 'P&L', pnlPct: 'P&L %', 'counterparties.rating': 'Rating', 'counterparties.sector': 'Sector', 'counterparties.country': 'Country' };
  return map[f] ?? f.replace(/^.*\./, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
};
