import { useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef } from '@aurum-grid/core';
import { createAgent, createOpenAIChatAdapter, type AgentEvent, type LlmAdapter } from '@aurum-grid/ai';
import {
  createReportStore, reportTools, runQuery, formatKpi, validateReport, compileCalc, datasetFields, FormulaSyntaxError,
  type DataModel, type ReportState, type QueryFilter, type WidgetConfig, type LayoutItem, type Agg,
} from '@aurum-grid/dashboard';
import type { ChartType } from '@aurum-grid/charts';
import { PageHeader, Panel, GridView, Btn, Toggle, ChartView, Kpi, Icon, Empty } from '../components';
import { BoardGrid, type Board } from '../board';
import { makeTrades, CPTYS } from '../data';
import { createStudioRulesAdapter, label } from '../studio-rules';
import { useToast } from '../toast';

/** Joined lookup table. Countries are each bank's headquarters; tier and limit are illustrative demo values. */
const HQ: Record<string, string> = { Barclays: 'GB', HSBC: 'GB', JPMorgan: 'US', 'BNP Paribas': 'FR', Nomura: 'JP', UBS: 'CH', Citi: 'US', 'Société Générale': 'FR' };
const COUNTERPARTIES = CPTYS.map((name, i) => ({ name, country: HQ[name] ?? '—', tier: `Tier ${1 + (i % 3)}`, limit: (i % 3 === 0 ? 250 : i % 3 === 1 ? 150 : 80) * 1_000_000 }));
const BASE_CALC = [
  { name: 'notional', formula: 'quantity * price', description: 'Quantity × price' },
  { name: 'pnlPct', formula: 'ROUND(DIVIDE(pnl, notional, 0) * 100, 2)', description: 'P&L as % of notional' },
  { name: 'result', formula: 'IF(pnl < 0, "Loss", "Profit")' },
];

const DEFAULT_REPORT: ReportState = {
  version: 2, title: 'Trading book', base: 'trades', activePage: 'overview',
  pages: [
    {
      id: 'overview', title: 'Overview', filters: [],
      widgets: [
        { id: 'k1', type: 'kpi', title: 'Total notional', props: { measure: 'notional', agg: 'sum' } },
        { id: 'k2', type: 'kpi', title: 'Total P&L', props: { measure: 'pnl', agg: 'sum' } },
        { id: 'k3', type: 'kpi', title: 'Average P&L %', props: { measure: 'pnlPct', agg: 'avg' } },
        { id: 'k4', type: 'kpi', title: 'Trades', props: { measure: 'tradeId', agg: 'count' } },
        { id: 'c1', type: 'chart', title: 'P&L by desk', props: { chartType: 'column', dimension: 'desk', measure: 'pnl', agg: 'sum' } },
        { id: 'c2', type: 'chart', title: 'Notional by counterparty tier', props: { chartType: 'donut', dimension: 'counterparties.tier', measure: 'notional', agg: 'sum' } },
      ],
      layout: [
        { i: 'k1', x: 0, y: 0, w: 3, h: 2 }, { i: 'k2', x: 3, y: 0, w: 3, h: 2 }, { i: 'k3', x: 6, y: 0, w: 3, h: 2 }, { i: 'k4', x: 9, y: 0, w: 3, h: 2 },
        { i: 'c1', x: 0, y: 2, w: 7, h: 5 }, { i: 'c2', x: 7, y: 2, w: 5, h: 5 },
      ],
    },
    {
      id: 'cpty', title: 'Counterparty exposure', filters: [{ field: 'status', op: '!=', value: 'Cancelled' }],
      widgets: [
        { id: 'c3', type: 'chart', title: 'Notional by counterparty', props: { chartType: 'bar', dimension: 'counterparty', measure: 'notional', agg: 'sum' } },
        { id: 'c4', type: 'chart', title: 'Trades by HQ country', props: { chartType: 'pie', dimension: 'counterparties.country', measure: 'tradeId', agg: 'count' } },
        { id: 't1', type: 'grid', title: 'Trades', props: { columns: ['tradeId', 'counterparty', 'counterparties.tier', 'desk', 'notional', 'pnl', 'result'] } },
      ],
      layout: [{ i: 'c3', x: 0, y: 0, w: 7, h: 5 }, { i: 'c4', x: 7, y: 0, w: 5, h: 5 }, { i: 't1', x: 0, y: 5, w: 12, h: 6 }],
    },
  ],
};
const STORE_KEY = 'aurum-demo.studio.v2';
const loadReport = (): ReportState => {
  try { return validateReport(JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null')) ?? DEFAULT_REPORT; } catch { return DEFAULT_REPORT; }
};
const loadCalc = () => {
  try { const v = JSON.parse(localStorage.getItem(`${STORE_KEY}.calc`) ?? 'null'); return Array.isArray(v) ? v as typeof BASE_CALC : BASE_CALC; } catch { return BASE_CALC; }
};

const STARTERS = [
  { label: 'Which desk made the most?', prompt: 'Which desk made the most money?' },
  { label: 'Donut of P&L by region', prompt: 'Add a donut chart of pnl by region' },
  { label: 'Filter to Tier 1', prompt: 'Filter this page to Tier 1' },
  { label: 'New risk page', prompt: 'Add a page called "Risk"' },
  { label: 'KPI: total quantity', prompt: 'Add a KPI of total quantity' },
];
const fmt = (n: unknown) => (typeof n === 'number' ? formatKpi(n, Math.abs(n) >= 1e5 ? 'compact' : 'number', { decimals: Math.abs(n) < 100 ? 2 : 0 }) : String(n ?? '—'));

interface ChatItem { role: 'user' | 'assistant' | 'tool' | 'error'; text: string; detail?: string }

export default function StudioPage() {
  const toast = useToast();
  const trades = useMemo(() => makeTrades(3000, 11), []);
  const [calc, setCalc] = useState(loadCalc);
  const model = useMemo<DataModel>(() => ({
    sources: [{ name: 'trades', rows: trades as never }, { name: 'counterparties', rows: COUNTERPARTIES }],
    relationships: [{ from: { source: 'trades', field: 'counterparty' }, to: { source: 'counterparties', field: 'name' } }],
    calculated: calc,
  }), [trades, calc]);
  const [report, setReport] = useState<ReportState>(loadReport);
  const store = useMemo(() => createReportStore(model, report), [model]);
  useEffect(() => store.subscribe(setReport), [store]);
  useEffect(() => { if (store.get() !== report) store.set(report); }, [report, store]);
  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(report)); localStorage.setItem(`${STORE_KEY}.calc`, JSON.stringify(calc)); } catch { /* storage blocked */ } }, 300);
    return () => clearTimeout(t);
  }, [report, calc]);

  const page = report.pages.find((p) => p.id === report.activePage) ?? report.pages[0];
  const rows = useMemo(() => store.rows(page.id), [store, page.id, page.filters, report]);
  const fields = useMemo(() => datasetFields(model, 'trades'), [model]);
  const [editing, setEditing] = useState(false);

  const updatePage = (fn: (p: typeof page) => typeof page) => setReport((r) => ({ ...r, pages: r.pages.map((p) => (p.id === page.id ? fn(p) : p)) }));
  const board = {
    widgets: page.widgets, layout: page.layout,
    setLayout: (fn: (l: LayoutItem[]) => LayoutItem[]) => updatePage((p) => ({ ...p, layout: fn(p.layout) })),
    removeWidget: (id: string) => updatePage((p) => ({ ...p, widgets: p.widgets.filter((w) => w.id !== id), layout: p.layout.filter((l) => l.i !== id) })),
  } as unknown as Board;
  const tools = useMemo(() => Object.fromEntries(reportTools(store).map((t) => [t.name, t])), [store]);
  const addFromGallery = (type: 'kpi' | 'chart' | 'grid' | 'text') => {
    const args = type === 'kpi' ? { type, title: 'Total notional', measure: 'notional', agg: 'sum' }
      : type === 'chart' ? { type, title: 'P&L by region', chartType: 'column', dimension: 'region', measure: 'pnl', agg: 'sum' }
        : type === 'grid' ? { type, title: 'Trades', columns: ['tradeId', 'desk', 'counterparty', 'notional', 'pnl'] }
          : { type, title: 'Note', text: 'Add commentary for readers of this page.' };
    tools.add_widget.run(args);
  };

  // ---------- page filters ----------
  const catFields = useMemo(() => fields.filter((f) => typeof rows[0]?.[f] === 'string' && new Set(trades.slice(0, 500).map((t) => String((store.rows('overview').find((r) => r.tradeId === t.tradeId) ?? {})[f]))).size <= 40), [fields]);
  const [fField, setFField] = useState('region');
  const fValues = useMemo(() => [...new Set(store.rows('overview').map((r) => String(r[fField] ?? '')))].filter(Boolean).sort(), [store, fField]);
  const [fValue, setFValue] = useState('');
  const addFilter = () => {
    const v = fValue || fValues[0];
    if (!v) return;
    updatePage((p) => ({ ...p, filters: [...p.filters.filter((f) => f.field !== fField), { field: fField, op: '=', value: v }] }));
  };

  // ---------- calculated fields ----------
  const [calcName, setCalcName] = useState('');
  const [calcFormula, setCalcFormula] = useState('');
  const [calcErr, setCalcErr] = useState<string | null>(null);
  const addCalc = () => {
    const name = calcName.trim();
    if (!/^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(name)) { setCalcErr('Name: letters, digits and _ only, starting with a letter.'); return; }
    if (fields.includes(name)) { setCalcErr(`"${name}" already exists.`); return; }
    try {
      compileCalc(calcFormula, fields);
    } catch (e) {
      setCalcErr(e instanceof FormulaSyntaxError ? e.message : 'That formula is not valid.');
      return;
    }
    setCalc((c) => [...c, { name, formula: calcFormula.trim(), description: '' }]);
    setCalcErr(null); setCalcName(''); setCalcFormula('');
    toast(`Calculated field "${name}" added — use it in any widget or ask the AI.`, 'success');
  };

  // ---------- AI agent ----------
  const [endpoint, setEndpoint] = useState('');
  const [modelId, setModelId] = useState('');
  const [connected, setConnected] = useState<{ endpoint: string; model: string } | null>(null);
  const [useModel, setUseModel] = useState('rules');
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState<{ text: string; resolve: (ok: boolean) => void } | null>(null);
  const adapter: LlmAdapter = useMemo(() => {
    if (useModel !== 'rules' && connected) return createOpenAIChatAdapter({ endpoint: connected.endpoint });
    return createStudioRulesAdapter(store);
  }, [useModel, connected, store]);
  const agent = useMemo(() => createAgent({
    adapter, tools: reportTools(store) as never, promptStarters: STARTERS,
    models: [{ id: connected?.model ?? 'rules', label: connected ? connected.model : 'Built-in rules' }],
    instructions: 'You build and explain dashboards for a trading book. Call describe_report first. Field names include joined fields like counterparties.tier and calculated fields. Never invent fields. Keep replies to one or two sentences.',
    approve: ({ name, args }) => new Promise<boolean>((resolve) => setApproval({ text: `${name} ${JSON.stringify(args)}`, resolve })),
    onEvent: (e: AgentEvent) => {
      if (e.type === 'tool') setChat((c) => [...c, { role: e.error ? 'error' : 'tool', text: `${e.name}`, detail: e.error ? e.error : JSON.stringify(e.args) }]);
      if (e.type === 'error') setChat((c) => [...c, { role: 'error', text: e.message }]);
    },
  }), [adapter, store, connected]);
  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    setInput('');
    setChat((c) => [...c, { role: 'user', text: q }]);
    setBusy(true);
    try {
      const answer = await agent.send(q, { model: connected?.model });
      setChat((c) => [...c, { role: 'assistant', text: answer }]);
    } finally {
      setBusy(false);
    }
  };
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [chat, approval]);
  const connect = () => {
    try {
      const u = new URL(endpoint);
      if (u.protocol !== 'https:' && u.hostname !== 'localhost') throw new Error('Use an https URL.');
      if (!modelId.trim()) throw new Error('Enter the model id your endpoint expects.');
      setConnected({ endpoint: u.toString(), model: modelId.trim() });
      setUseModel('llm');
      toast('Model connected. Requests go straight from this browser to your endpoint.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Invalid endpoint', 'error');
    }
  };

  // ---------- widgets ----------
  const renderWidget = (w: WidgetConfig) => {
    const p = (w.props ?? {}) as { chartType?: ChartType; dimension?: string; measure?: string; agg?: Agg; text?: string; columns?: string[] };
    if (w.type === 'kpi') {
      const q = runQuery(rows, { measures: [{ field: p.measure ?? 'notional', agg: p.agg ?? 'sum', as: 'v' }] });
      const aggName: Record<string, string> = { sum: 'Sum', avg: 'Average', min: 'Minimum', max: 'Maximum', count: 'Count', distinct: 'Distinct' };
      return <Kpi bare label={p.agg === 'count' ? 'Count of rows' : `${aggName[p.agg ?? 'sum']} of ${label(p.measure ?? '')}`} value={fmt(q[0]?.v)} />;
    }
    if (w.type === 'chart' && p.dimension && p.measure) {
      const data = runQuery(rows, { groupBy: [p.dimension], measures: [{ field: p.measure, agg: p.agg ?? 'sum', as: 'value' }], sort: [{ field: 'value', dir: 'desc' }], limit: 14 });
      if (!data.length) return <Empty>No rows on this page.</Empty>;
      return <ChartView options={{ type: (p.chartType ?? 'column') as ChartType, data: data as never, categoryKey: p.dimension, series: [{ key: 'value', name: label(p.measure) }], height: 'fill', legend: ['pie', 'donut'].includes(String(p.chartType)), valueFormat: (v) => fmt(v) }} />;
    }
    if (w.type === 'grid') {
      const cols = (p.columns?.length ? p.columns : ['tradeId', 'desk', 'counterparty', 'notional', 'pnl']).filter((c) => fields.includes(c));
      const defs: ColDef[] = cols.map((c) => ({ colId: c, headerName: label(c), valueGetter: (v) => (v.data as Record<string, unknown>)?.[c], type: typeof rows[0]?.[c] === 'number' ? 'numericColumn' : undefined, valueFormatter: typeof rows[0]?.[c] === 'number' ? (v) => fmt(v.value) : undefined, filter: true, sortable: true }));
      return <GridView height="100%" rowData={rows.slice(0, 2000)} columnDefs={defs} ariaLabel={w.title} />;
    }
    if (w.type === 'text') return <p className="studio-text">{p.text}</p>;
    return <Empty>This widget needs a dimension and a measure.</Empty>;
  };

  return (
    <div className="stack">
      <PageHeader title="AI Studio" actions={<>
        <Toggle pressed={editing} onChange={setEditing} data-testid="studio-edit">{editing ? 'Editing' : 'Edit layout'}</Toggle>
        <Btn variant="ghost" onClick={() => { setReport(DEFAULT_REPORT); setCalc(BASE_CALC); setChat([]); agent.reset(); }}>Reset</Btn>
      </>}>
        Self-service reports: several pages, page filters, joined data and calculated fields — build them by hand or ask the AI.
      </PageHeader>

      <div className="studio-shell">
        <div className="stack studio-main">
          <div className="studio-pages" role="tablist" aria-label="Report pages">
            {report.pages.map((p) => (
              <button key={p.id} type="button" role="tab" aria-selected={p.id === page.id} className={`studio-tab ${p.id === page.id ? 'is-on' : ''}`}
                onClick={() => setReport((r) => ({ ...r, activePage: p.id }))} data-testid={`studio-page-${p.id}`}>{p.title} <span className="count-pill">{p.widgets.length}</span></button>
            ))}
            {editing && <Btn className="btn-sm" onClick={() => tools.add_page.run({ title: `Page ${report.pages.length + 1}` })}><Icon name="plus" />Page</Btn>}
          </div>

          <div className="studio-filters" aria-label="Page filters">
            <span className="ctl-label">Page filters</span>
            {page.filters.length === 0 && <span className="hint-line" style={{ margin: 0 }}>None — every widget on this page uses all {rows.length.toLocaleString()} rows.</span>}
            {page.filters.map((f: QueryFilter, i) => (
              <span key={`${f.field}-${i}`} className="chip chip-active" data-testid="studio-filter-chip">
                {label(f.field)} {f.op} {Array.isArray(f.value) ? f.value.join(', ') : String(f.value)}
                <button type="button" className="chip-x" aria-label={`Remove filter ${label(f.field)}`} onClick={() => updatePage((p) => ({ ...p, filters: p.filters.filter((_, j) => j !== i) }))}>×</button>
              </span>
            ))}
            <span className="spacer" />
            <select className="control" aria-label="Filter field" value={fField} onChange={(e) => { setFField(e.target.value); setFValue(''); }}>
              {catFields.map((f) => <option key={f} value={f}>{label(f)}</option>)}
            </select>
            <select className="control" aria-label="Filter value" value={fValue} onChange={(e) => setFValue(e.target.value)}>
              {fValues.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
            <Btn className="btn-sm" onClick={addFilter} data-testid="studio-add-filter">Add filter</Btn>
            {page.filters.length > 0 && <span className="hint-line" style={{ margin: 0 }}>{rows.length.toLocaleString()} rows</span>}
          </div>

          {editing && (
            <div className="studio-gallery" aria-label="Widget gallery">
              <span className="ctl-label">Add widget</span>
              <Btn className="btn-sm" onClick={() => addFromGallery('kpi')}>KPI</Btn>
              <Btn className="btn-sm" onClick={() => addFromGallery('chart')}>Chart</Btn>
              <Btn className="btn-sm" onClick={() => addFromGallery('grid')}>Table</Btn>
              <Btn className="btn-sm" onClick={() => addFromGallery('text')}>Text</Btn>
              <span className="hint-line" style={{ margin: 0 }}>Drag a widget's header to move it, its corner to resize.</span>
            </div>
          )}
          {page.widgets.length ? <BoardGrid board={board} editing={editing} render={(w) => renderWidget(w)} />
            : <Empty action={<Btn onClick={() => setEditing(true)}>Edit layout</Btn>}>This page is empty. Add widgets, or ask the AI: “add a column chart of notional by desk”.</Empty>}

          <Panel id="studio-model" title={<><Icon name="sliders" />Data model</>} description="Trades joined to counterparties, plus calculated fields you can use anywhere.">
            <div className="cols-2">
              <div>
                <p className="hint-line"><strong>trades</strong> ({trades.length.toLocaleString()} rows) → <strong>counterparties</strong> on <code>counterparty = name</code>. Joined fields: <code>counterparties.country</code> (HQ), <code>counterparties.tier</code>, <code>counterparties.limit</code> — tier and limit are illustrative demo values.</p>
                <ul className="calc-list" data-testid="calc-list">{calc.map((c) => <li key={c.name}><code className="calc-name">{c.name}</code><code className="calc-formula">= {c.formula}</code>{c.description ? <span className="hint-line">{c.description}</span> : null}</li>)}</ul>
              </div>
              <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); addCalc(); }}>
                <span className="ctl-label">Add a calculated field</span>
                <input className="control" placeholder="Name, e.g. limitUsage" value={calcName} onChange={(e) => setCalcName(e.target.value)} aria-label="Calculated field name" data-testid="calc-name" />
                <input className="control" placeholder='Formula, e.g. ROUND(notional / [counterparties.limit] * 100, 2)' value={calcFormula} onChange={(e) => setCalcFormula(e.target.value)} aria-label="Formula" data-testid="calc-formula" />
                {calcErr && <p className="field-error" role="alert" data-testid="calc-error">{calcErr}</p>}
                <div><Btn type="submit" variant="primary" data-testid="calc-add">Add field</Btn></div>
                <p className="hint-line">Functions: IF, ROUND, ABS, MIN, MAX, DIVIDE, COALESCE, UPPER, LOWER, CONCAT, LEN, YEAR, MONTH · operators + − × ÷ % &amp; = != &lt; &gt; AND OR NOT. No code is executed.</p>
              </form>
            </div>
          </Panel>
        </div>

        <aside className="studio-agent panel" aria-label="AI agent">
          <div className="panel-head"><div className="panel-head-text"><h2><Icon name="sparkle" />AI agent</h2><p className="panel-desc">Builds pages and widgets, filters pages and answers questions using tools you can see.</p></div></div>
          <div className="studio-model-row">
            <select className="control" aria-label="Model" value={useModel} onChange={(e) => setUseModel(e.target.value)} data-testid="studio-model">
              <option value="rules">Built-in rules (no LLM)</option>
              {connected && <option value="llm">{connected.model}</option>}
            </select>
          </div>
          <div className="studio-log" ref={log} aria-live="polite" data-testid="studio-log">
            {chat.length === 0 && (
              <div className="studio-starters">
                <span className="ctl-label">Try</span>
                {STARTERS.map((s) => <button key={s.label} type="button" className="chip" onClick={() => void send(s.prompt)}>{s.label}</button>)}
              </div>
            )}
            {chat.map((m, i) => (
              <div key={i} className={`studio-msg is-${m.role}`} data-testid={`studio-msg-${m.role}`}>
                {m.role === 'tool' ? <><span className="tool-badge">tool</span> <code>{m.text}</code> <span className="tool-args">{m.detail}</span></>
                  : m.role === 'error' ? <><span className="tool-badge is-err">{m.detail ? m.text : 'error'}</span> {m.detail ?? m.text}</> : m.text}
              </div>
            ))}
            {approval && (
              <div className="studio-msg is-approval" role="alertdialog" aria-label="Approve AI action">
                <p>The agent wants to run <code>{approval.text}</code>. Allow it?</p>
                <div className="toolbar">
                  <Btn className="btn-sm" variant="ghost" onClick={() => { approval.resolve(false); setApproval(null); }}>Deny</Btn>
                  <Btn className="btn-sm" variant="primary" onClick={() => { approval.resolve(true); setApproval(null); }} data-testid="studio-approve">Allow</Btn>
                </div>
              </div>
            )}
            {busy && <div className="studio-msg is-assistant">…</div>}
          </div>
          <form className="studio-input" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
            <input className="control" value={input} onChange={(e) => setInput(e.target.value)} placeholder='e.g. "add a pie of notional by tier"' aria-label="Message the AI agent" maxLength={500} data-testid="studio-input" />
            <Btn type="submit" variant="primary" disabled={busy || !input.trim()} data-testid="studio-send">Send</Btn>
          </form>
          <details className="studio-connect">
            <summary>Connect your own model</summary>
            <p className="hint-line">Any OpenAI-compatible chat-completions endpoint that supports tool calls — ideally your backend proxy, so keys stay on the server. Nothing is sent to Aurum Grid.</p>
            <input id="studio-endpoint" className="control" placeholder="https://your-proxy.example.com/v1/chat/completions" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} aria-label="Endpoint URL" />
            <input className="control" placeholder="Model id, e.g. the model name your endpoint expects" value={modelId} onChange={(e) => setModelId(e.target.value)} aria-label="Model id" />
            <Btn className="btn-sm" onClick={connect}>Connect</Btn>
          </details>
        </aside>
      </div>
    </div>
  );
}
