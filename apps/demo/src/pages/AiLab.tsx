import { useMemo, useRef, useState } from 'react';
import {
  inferSchema, dataQuality, generateInsights, suggestCharts, answerQuestion, askWithProvider, createOpenAICompatibleProvider,
  parseCsv, sanitizeQuestion, MAX_QUESTION_LENGTH, type Answer, type LlmProvider, type Row, type ChartSpec,
} from '@a-grid/ai';
import { formatKpi } from '@a-grid/dashboard';
import { PageHeader, Panel, Select, Btn, Field, ChartView, Empty } from '../components';
import { makeTrades, makePeople } from '../data';

type Mode = 'offline' | 'llm';
const MAX_UPLOAD = 5 * 1024 * 1024;

function dirtyTrades(): Row[] {
  const rows: Row[] = makeTrades(2000, 3).map((t) => ({ ...t, notional: t.quantity * t.price }));
  for (let i = 0; i < 60; i++) rows[i * 31].counterparty = '';
  for (let i = 0; i < 25; i++) rows[i * 7 + 3].pnl = null;
  rows.push({ ...rows[10] }, { ...rows[11] }, { ...rows[12] });
  rows[400].pnl = 92_000_000;
  rows[401].quantity = -5000;
  return rows;
}

function SpecChart({ spec, height = 220 }: { spec: ChartSpec; height?: number }) {
  return <ChartView options={{ type: spec.type, data: spec.data, categoryKey: spec.categoryKey, series: spec.series, height, legend: false, title: undefined, valueFormat: (n) => formatKpi(n, 'compact') }} />;
}

export default function AiLabPage() {
  const [dataset, setDataset] = useState('trades');
  const [upload, setUpload] = useState<{ name: string; rows: Row[] } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const rows: Row[] = useMemo(() => {
    if (dataset === 'upload' && upload) return upload.rows;
    if (dataset === 'people') return makePeople().map(({ path: _p, managerId: _m, ...p }) => p);
    if (dataset === 'dirty') return dirtyTrades();
    return makeTrades(2000, 3).map((t) => ({ ...t, notional: t.quantity * t.price }));
  }, [dataset, upload]);
  const schema = useMemo(() => inferSchema(rows), [rows]);
  const quality = useMemo(() => dataQuality(rows, schema), [rows, schema]);
  const insights = useMemo(() => generateInsights(rows, schema, 8), [rows, schema]);
  const suggestions = useMemo(() => suggestCharts(rows, schema).slice(0, 6), [rows, schema]);

  const [mode, setMode] = useState<Mode>('offline');
  const [endpoint, setEndpoint] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [provider, setProvider] = useState<LlmProvider | null>(null);
  const [providerError, setProviderError] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const connect = () => {
    setProviderError(null);
    try {
      if (!endpoint.trim() || !model.trim()) throw new Error('Enter an endpoint URL and a model name.');
      setProvider(createOpenAICompatibleProvider({ endpoint: endpoint.trim(), model: model.trim(), apiKey: apiKey || undefined, timeoutMs: 20_000 }));
    } catch (e) {
      setProvider(null);
      setProviderError((e as Error).message);
    }
  };
  const disconnect = () => {
    setProvider(null);
    setApiKey('');
  };

  const ask = async (q = question) => {
    const clean = sanitizeQuestion(q);
    if (!clean) return;
    setQuestion(clean);
    if (mode === 'llm' && provider) {
      abort.current?.abort();
      abort.current = new AbortController();
      setBusy(true);
      try {
        setAnswer(await askWithProvider(provider, clean, rows, { signal: abort.current.signal }));
      } finally {
        setBusy(false);
      }
    } else setAnswer(answerQuestion(clean, rows, schema));
  };

  const onFile = async (file: File | undefined) => {
    setUploadError(null);
    if (!file) return;
    if (file.size > MAX_UPLOAD) return setUploadError('That file is larger than 5 MB. Upload a smaller CSV or JSON file.');
    try {
      const text = await file.text();
      const parsed = file.name.toLowerCase().endsWith('.json') ? JSON.parse(text) : parseCsv(text);
      if (!Array.isArray(parsed) || !parsed.length || typeof parsed[0] !== 'object') throw new Error('Expected a CSV with a header row, or a JSON array of objects.');
      setUpload({ name: file.name, rows: parsed.slice(0, 50_000) });
      setDataset('upload');
      setAnswer(null);
    } catch (e) {
      setUploadError(`Couldn't read ${file.name}: ${(e as Error).message}`);
    }
  };

  const examples = answerQuestion('', rows, schema).followUps;

  return (
    <div className="stack">
      <PageHeader title="AI Lab" actions={
        <div className="mode-switch" role="group" aria-label="Analysis mode">
          <button type="button" aria-pressed={mode === 'offline'} onClick={() => setMode('offline')}>Offline analysis</button>
          <button type="button" aria-pressed={mode === 'llm'} onClick={() => setMode('llm')}>External LLM</button>
        </div>
      }>
        Profiling, data-quality checks, insights and chart suggestions run in your browser. An external model is optional and only ever receives aggregates.
      </PageHeader>

      <div className="toolbar">
        <Select label="Dataset:" value={dataset} onChange={(e) => { setDataset(e.target.value); setAnswer(null); }} options={[
          { value: 'trades', label: 'Trades (2,000 rows)' }, { value: 'dirty', label: 'Trades with data issues' }, { value: 'people', label: 'People' },
          ...(upload ? [{ value: 'upload', label: `Uploaded: ${upload.name}` }] : []),
        ]} />
        <Field label="Upload:">{(id) => <input id={id} className="control" type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => void onFile(e.target.files?.[0])} />}</Field>
        <span className="hint" style={{ margin: 0 }}>{rows.length.toLocaleString()} rows · {schema.measures.length} measures · {schema.dimensions.length} dimensions{schema.dates.length ? ' · dated' : ''}</span>
      </div>
      {uploadError && <p className="notice" role="alert">{uploadError}</p>}

      {mode === 'llm' && (
        <Panel title="External LLM provider" id="llm">
          <p className="notice notice-info" style={{ marginTop: 0 }}>
            Any OpenAI-compatible chat-completions endpoint works. The key stays in this tab's memory and is never saved. In production, point the endpoint at your own backend so keys never reach the browser. Only a summary of field statistics and group totals is sent — never raw rows.
          </p>
          {provider ? (
            <div className="toolbar"><span className="pill pill-ok"><span className="pill-dot" />Connected: {provider.name}</span><Btn onClick={disconnect}>Disconnect</Btn></div>
          ) : (
            <form className="form-grid" onSubmit={(e) => { e.preventDefault(); connect(); }}>
              <Field label="Endpoint:">{(id) => <input id={id} className="control" type="url" placeholder="https://your-proxy.example.com/v1/chat/completions" value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />}</Field>
              <Field label="Model:">{(id) => <input id={id} className="control" placeholder="model name" value={model} onChange={(e) => setModel(e.target.value)} />}</Field>
              <Field label="API key:">{(id) => <input id={id} className="control" type="password" autoComplete="off" placeholder="Optional when using a proxy" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />}</Field>
              <div><Btn type="submit" variant="primary">Use this provider</Btn></div>
            </form>
          )}
          {providerError && <p className="notice" role="alert">{providerError}</p>}
          {!provider && <p className="hint">No provider is configured, so questions are answered offline.</p>}
        </Panel>
      )}

      <Panel title="Ask about this data" id="ask">
        <form className="ask" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <label htmlFor="ai-q" className="field-label">Question:</label>
          <input id="ai-q" className="control" maxLength={MAX_QUESTION_LENGTH} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={examples[0] ? `e.g. ${examples[0]}` : 'Ask a question'} />
          <Btn type="submit" variant="primary" disabled={busy || !question.trim()}>{busy ? 'Asking…' : 'Ask'}</Btn>
          {busy && <Btn onClick={() => abort.current?.abort()}>Cancel</Btn>}
        </form>
        <div className="chip-row" style={{ marginTop: 8 }}>
          {examples.map((x) => <button key={x} type="button" className="chip" onClick={() => void ask(x)}>{x}</button>)}
        </div>
        {answer && (
          <div className="stack" style={{ marginTop: 12, gap: 10 }} aria-live="polite">
            <p className={`ask-result ${answer.ok ? '' : 'is-error'}`} style={{ margin: 0 }}>
              <strong>{answer.source === 'llm' ? 'Model answer: ' : 'Offline answer: '}</strong>{answer.text}
            </p>
            {answer.rationale && <p className="hint" style={{ margin: 0 }}>How: {answer.rationale}</p>}
            {answer.chart && <SpecChart spec={answer.chart} height={260} />}
            {answer.followUps.length > 0 && (
              <div className="chip-row" aria-label="Follow-up questions">
                {answer.followUps.map((f) => <button key={f} type="button" className="chip" onClick={() => void ask(f)}>{f}</button>)}
              </div>
            )}
          </div>
        )}
      </Panel>

      <div className="cols-2">
        <Panel title={`Data quality (${quality.filter((q) => q.severity !== 'info').length} to review)`} id="dq">
          <div role="list">
            {quality.map((q) => (
              <div className="issue" role="listitem" key={q.title}>
                <span className={`sev sev-${q.severity}`}>{q.severity}</span>
                <strong>{q.title}</strong>
                <span className="issue-detail">{q.detail}</span>
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Insights" id="ins">
          {insights.length ? (
            <ul className="insight-list">
              {insights.map((i) => <li key={i.title}><strong>{i.title}</strong><span>{i.detail}</span></li>)}
            </ul>
          ) : <Empty>Not enough data for insights.</Empty>}
        </Panel>
      </div>

      <Panel title="Suggested charts" id="sug">
        {suggestions.length ? (
          <div className="suggestions">
            {suggestions.map((s) => (
              <article className="suggestion" key={s.title}>
                <h3>{s.title}</h3>
                <p>{s.rationale}</p>
                <SpecChart spec={s} />
              </article>
            ))}
          </div>
        ) : <Empty>No numeric or categorical fields to chart.</Empty>}
      </Panel>

      <Panel title="Field profile" id="schema">
        <div style={{ overflowX: 'auto' }}>
          <table className="detail-table">
            <thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Distinct</th><th scope="col">Missing</th><th scope="col">Range / top values</th></tr></thead>
            <tbody>
              {schema.fields.map((f) => (
                <tr key={f.key}>
                  <td>{f.key}</td><td>{f.kind}</td><td>{f.distinct.toLocaleString()}</td><td>{(f.missingPct * 100).toFixed(1)}%</td>
                  <td>{f.kind === 'number' ? `${formatKpi(f.min ?? 0, 'compact')} – ${formatKpi(f.max ?? 0, 'compact')}` : (f.topValues ?? []).slice(0, 4).map((t) => `${t.value} (${t.count})`).join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
