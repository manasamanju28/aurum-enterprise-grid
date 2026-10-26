import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import {
  Copilot, AGENTS, SLASH_COMMANDS, suggestPrompts, createPromptStore, inferSchema, RULE_LABELS,
  type AgentId, type CopilotReply, type ReplyBlock, type CleaningPlan, type CleaningRule, type Row,
} from '@aurum-grid/ai';
import { formatKpi } from '@aurum-grid/dashboard';
import { CHART_TYPES, type ChartType } from '@aurum-grid/charts';
import { ChartView } from './components';
import { useAi } from './ai-context';

interface Message {
  id: number;
  role: 'user' | 'assistant';
  text?: string;
  reply?: CopilotReply;
  state?: 'loading' | 'cancelled' | 'error';
}

export interface CleaningApplied {
  undo: () => void;
  summary: string;
}

export interface CopilotPanelProps {
  title?: string;
  getRows: () => Row[];
  agents?: AgentId[];
  initialAgent?: AgentId;
  onClose?: () => void;
  /** Apply an approved cleaning plan; return how to undo it. */
  onApplyCleaning?: (plan: CleaningPlan, rules: CleaningRule[]) => CleaningApplied | null;
  /** A question routed from elsewhere (e.g. "Ask the grid"). Each new object is sent once. */
  incoming?: { text: string; seq: number } | null;
  variant?: 'drawer' | 'inline';
  noun?: string;
  promptKey: string;
  /** Bump to re-read rows for the greeting (e.g. after data changes). */
  dataVersion?: number;
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
};

function speechCtor(): SpeechCtor | null {
  const w = globalThis as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

let seq = 0;

export function CopilotPanel(p: CopilotPanelProps) {
  const ai = useAi();
  const agents = p.agents ?? ['general', 'analyst', 'quality'];
  const [agent, setAgent] = useState<AgentId>(p.initialAgent ?? agents[0]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [promptsOpen, setPromptsOpen] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const recog = useRef<InstanceType<SpeechCtor> | null>(null);
  const id = useId();
  const store = useMemo(() => createPromptStore(p.promptKey), [p.promptKey]);
  // keep one Copilot per panel; rows are read through a ref so new data never resets the chat
  const rowsRef = useRef(p.getRows);
  rowsRef.current = p.getRows;
  const getRows = useCallback(() => rowsRef.current(), []);
  const copilot = useMemo(() => new Copilot({ getRows, noun: p.noun }), [getRows, p.noun]);
  copilot.setProvider(ai.provider);
  copilot.setPolicy(ai.policy);
  const Speech = speechCtor();
  const agentInfo = AGENTS.find((a) => a.id === agent)!;

  useEffect(() => setSaved(store.list()), [store]);

  // greeting
  useEffect(() => {
    setMessages([{ id: ++seq, role: 'assistant', reply: copilot.greet(agent) }]);
  }, [copilot, agent]);
  // refresh the greeting when data changes, but never wipe a conversation in progress
  useEffect(() => {
    setMessages((m) => (m.length === 1 && m[0].role === 'assistant' && m[0].reply ? [{ ...m[0], reply: copilot.greet(agent) }] : m));
  }, [p.dataVersion]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  const send = useCallback(async (raw: string, asAgent: AgentId = agent) => {
    const text = raw.trim();
    if (!text || busy) return;
    setInput('');
    setPromptsOpen(false);
    const userMsg: Message = { id: ++seq, role: 'user', text };
    const pending: Message = { id: ++seq, role: 'assistant', state: 'loading' };
    setMessages((m) => [...m, userMsg, pending]);
    setBusy(true);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const reply = await copilot.ask(text, { agent: asAgent, signal: ctrl.signal });
      if (reply.effect?.type === 'clear') {
        setMessages([{ id: ++seq, role: 'assistant', reply: copilot.greet(asAgent) }]);
        return;
      }
      if (reply.effect?.type === 'switchAgent') setAgent(reply.effect.agent);
      if (reply.effect?.type === 'showPrompts') setPromptsOpen(true);
      setMessages((m) => m.map((x) => (x.id === pending.id ? { ...x, state: undefined, reply } : x)));
    } catch (err) {
      const cancelled = (err as Error).name === 'AbortError';
      setMessages((m) => m.map((x) => (x.id === pending.id ? { ...x, state: cancelled ? 'cancelled' : 'error', text: cancelled ? 'Stopped. Ask again whenever you like.' : `Something went wrong: ${(err as Error).message}` } : x)));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  }, [agent, busy, copilot]);

  // questions routed from Ask the grid
  const lastIncoming = useRef(0);
  useEffect(() => {
    if (p.incoming && p.incoming.seq !== lastIncoming.current) {
      lastIncoming.current = p.incoming.seq;
      void send(p.incoming.text);
    }
  }, [p.incoming, send]);

  useEffect(() => inputRef.current?.focus(), []);

  const schema = useMemo(() => inferSchema(getRows().slice(0, 3000)), [getRows, p.dataVersion]);
  const groups = useMemo(() => suggestPrompts(schema), [schema]);
  const quick = agent === 'quality'
    ? ['Summarize this data', 'Check data quality', 'Fix all fixable issues', 'Remove duplicates']
    : groups.flatMap((g) => g.prompts).slice(0, 4);
  const slashMatches = input.startsWith('/') && !input.includes(' ')
    ? SLASH_COMMANDS.filter((c) => `/${c.name}`.startsWith(input.toLowerCase()))
    : [];

  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (slashMatches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + slashMatches.length) % slashMatches.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && input !== `/${slashMatches[slashIndex]?.name}`)) {
        e.preventDefault();
        const c = slashMatches[Math.min(slashIndex, slashMatches.length - 1)];
        setInput(`/${c.name}${c.args ? ' ' : ''}`);
        setSlashIndex(0);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
    if (e.key === 'Escape' && p.variant === 'drawer') {
      e.preventDefault();
      p.onClose?.();
    }
  };

  const voice = () => {
    if (!Speech) return;
    if (listening) {
      recog.current?.stop();
      return;
    }
    try {
      const r = new Speech();
      r.lang = navigator.language || 'en-GB';
      r.interimResults = false;
      r.onresult = (e) => {
        const t = Array.from(e.results).map((x) => x[0].transcript).join(' ');
        setInput((v) => (v ? `${v} ${t}` : t));
      };
      r.onerror = (e) => setVoiceError(e.error === 'not-allowed' ? 'Microphone access was blocked. Type your question instead.' : `Voice input stopped: ${e.error}.`);
      r.onend = () => setListening(false);
      recog.current = r;
      setVoiceError(null);
      setListening(true);
      r.start();
    } catch {
      setListening(false);
      setVoiceError('Voice input is not available here. Type your question instead.');
    }
  };

  const savePrompt = () => {
    const t = input.trim();
    if (!t) return;
    setSaved(store.add(t));
  };

  return (
    <section className={`copilot copilot-${p.variant ?? 'inline'}`} aria-labelledby={`${id}-title`} data-testid="copilot">
      <header className="copilot-head">
        <span className="copilot-spark" aria-hidden="true">✦</span>
        <h2 id={`${id}-title`}>{p.title ?? `${agentInfo.name} agent`}</h2>
        {agents.length > 1 && (
          <select className="control control-sm" aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value as AgentId)}>
            {agents.map((a) => <option key={a} value={a}>{AGENTS.find((x) => x.id === a)!.name}</option>)}
          </select>
        )}
        <button type="button" className="icon-btn" aria-label="New conversation" title="New conversation" onClick={() => { abort.current?.abort(); setMessages([{ id: ++seq, role: 'assistant', reply: copilot.greet(agent) }]); }}>↺</button>
        {p.onClose && <button type="button" className="icon-btn" aria-label="Close AI panel" title="Close (Esc)" onClick={p.onClose}>×</button>}
      </header>
      <div className="copilot-prompts">
        <button type="button" className="chip" aria-expanded={promptsOpen} aria-controls={`${id}-qp`} onClick={() => setPromptsOpen((o) => !o)}>
          <span aria-hidden="true">⚡</span> Quick prompts <span aria-hidden="true">▾</span>
        </button>
        {promptsOpen && (
          <div id={`${id}-qp`} className="qp-menu" role="group" aria-label="Quick prompts">
            {groups.map((g) => (
              <div key={g.category} className="qp-group">
                <div className="qp-title">{g.category}</div>
                {g.prompts.map((q) => <button key={q} type="button" className="qp-item" onClick={() => void send(q)}>{q}</button>)}
              </div>
            ))}
            <div className="qp-group">
              <div className="qp-title">Saved prompts</div>
              {saved.length === 0 && <p className="hint qp-empty">Type a prompt and press ☆ to save it in this browser.</p>}
              {saved.map((q) => (
                <div key={q} className="qp-saved">
                  <button type="button" className="qp-item" onClick={() => void send(q)}>{q}</button>
                  <button type="button" className="icon-btn icon-btn-sm" aria-label={`Remove saved prompt ${q}`} onClick={() => setSaved(store.remove(q))}>×</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div ref={logRef} className="copilot-log" role="log" aria-live="polite" aria-label="Conversation">
        {messages.map((m) => (
          <div key={m.id} className={`msg msg-${m.role} ${m.state ? `msg-${m.state}` : ''}`}>
            {m.role === 'user' && <p>{m.text}</p>}
            {m.state === 'loading' && <p className="typing" aria-label="Thinking"><span /><span /><span /></p>}
            {(m.state === 'cancelled' || m.state === 'error') && <p>{m.text}</p>}
            {m.reply && <ReplyView reply={m.reply} onPrompt={(q) => void send(q)} onApplyCleaning={p.onApplyCleaning} />}
          </div>
        ))}
      </div>
      {quick.length > 0 && (
        <div className="copilot-chips" aria-label="Suggested prompts">
          {quick.map((q) => <button key={q} type="button" className="chip chip-sm" onClick={() => void send(q)} disabled={busy}>{q}</button>)}
        </div>
      )}
      <form className="copilot-compose" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
        <label htmlFor={`${id}-in`} className="sr">Message</label>
        <textarea ref={inputRef} id={`${id}-in`} className="control" rows={2} maxLength={300} value={input} placeholder="Ask about your data…  ( / for commands )"
          onChange={(e) => { setInput(e.target.value); setSlashIndex(0); }} onKeyDown={onKey} aria-autocomplete="list" aria-controls={slashMatches.length ? `${id}-slash` : undefined} />
        {slashMatches.length > 0 && (
          <ul id={`${id}-slash`} className="slash-list" role="listbox" aria-label="Commands">
            {slashMatches.map((c, i) => (
              <li key={c.name} role="option" aria-selected={i === slashIndex} className={i === slashIndex ? 'is-active' : ''}
                onMouseDown={(e) => { e.preventDefault(); setInput(`/${c.name}${c.args ? ' ' : ''}`); inputRef.current?.focus(); }}>
                <code>/{c.name}{c.args ? ` ${c.args}` : ''}</code> <span>{c.description}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="compose-actions">
          <button type="button" className="icon-btn" aria-label="Save this prompt" title="Save prompt" onClick={savePrompt} disabled={!input.trim()}>☆</button>
          {Speech && (
            <button type="button" className={`icon-btn ${listening ? 'is-on' : ''}`} aria-pressed={listening} aria-label={listening ? 'Stop voice input' : 'Voice input'} title="Voice input" onClick={voice}>🎙</button>
          )}
          {busy
            ? <button type="button" className="btn btn-sm" onClick={() => abort.current?.abort()}>Stop</button>
            : <button type="submit" className="btn btn-sm btn-primary" aria-label="Send" disabled={!input.trim()}>Send</button>}
        </div>
      </form>
      {voiceError && <p className="hint copilot-voice-error" role="alert">{voiceError}</p>}
      <p className="copilot-foot">
        {agentInfo.name} · {ai.provider ? `local rules first; free-form questions go to ${ai.provider.name} as aggregates only` : 'runs locally, no data leaves the browser'} · Ctrl+I
      </p>
    </section>
  );
}

function ReplyView({ reply, onPrompt, onApplyCleaning }: { reply: CopilotReply; onPrompt: (q: string) => void; onApplyCleaning?: CopilotPanelProps['onApplyCleaning'] }) {
  return (
    <div className="reply">
      {reply.blocks.map((b, i) => <Block key={i} b={b} onPrompt={onPrompt} onApplyCleaning={onApplyCleaning} />)}
      {reply.disclosure && <p className="disclosure">🔒 {reply.disclosure}</p>}
    </div>
  );
}

function Block({ b, onPrompt, onApplyCleaning }: { b: ReplyBlock; onPrompt: (q: string) => void; onApplyCleaning?: CopilotPanelProps['onApplyCleaning'] }) {
  switch (b.kind) {
    case 'text':
      return <p>{b.text}</p>;
    case 'error':
      return <p className="reply-error" role="alert">{b.text}</p>;
    case 'cards':
      return (
        <div className="insight-cards">
          {b.cards.map((c) => (
            <div key={c.title} className={`insight-card tone-${c.tone ?? 'info'}`}>
              <strong>{c.title}</strong>
              <span>{c.detail}</span>
              {c.prompt && <button type="button" className="btn btn-sm btn-outline" onClick={() => onPrompt(c.prompt!)}>Dig deeper</button>}
            </div>
          ))}
        </div>
      );
    case 'table':
      return (
        <div className="reply-table">
          <table className="detail-table">
            {b.caption && <caption>{b.caption}</caption>}
            <thead><tr>{b.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{b.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{typeof v === 'number' ? formatKpi(v, 'number') : v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    case 'chart':
      return <ReplyChart spec={b.spec} />;
    case 'suggestions':
      return <div className="chip-row">{b.prompts.map((q) => <button key={q} type="button" className="chip chip-sm" onClick={() => onPrompt(q)}>{q}</button>)}</div>;
    case 'proposal':
      return <Proposal plan={b.plan} title={b.title} onApply={onApplyCleaning} />;
  }
}

const RAW_ONLY = new Set(['boxPlot', 'rangeBar', 'histogram', 'scatter', 'bubble']);

/** A chart in a Copilot reply, with a type picker so the user can re-shape it in place. */
function ReplyChart({ spec }: { spec: Extract<ReplyBlock, { kind: 'chart' }>['spec'] }) {
  const [type, setType] = useState<ChartType>(spec.type);
  const raw = RAW_ONLY.has(spec.type);
  const options = CHART_TYPES.filter((t) => (raw ? RAW_ONLY.has(t.value) : !RAW_ONLY.has(t.value)) && (spec.series.length > 1 || !['heatmap', 'stackedColumn', 'stackedBar', 'normalizedColumn', 'normalizedBar', 'stackedArea', 'normalizedArea'].includes(t.value) || t.value === spec.type));
  const id = useId();
  return (
    <figure className="reply-chart" data-chart-type={type}>
      <figcaption>
        <span>{spec.title}</span>
        <label className="sr" htmlFor={`${id}-t`}>Chart type</label>
        <select id={`${id}-t`} className="control control-sm" value={type} onChange={(e) => setType(e.target.value as ChartType)}>
          {options.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
      </figcaption>
      <ChartView options={{
        type, data: spec.data, categoryKey: spec.categoryKey, series: spec.series, height: 220, legend: spec.series.length > 1 || ['pie', 'donut', 'nightingale', 'sunburst', 'radialBar'].includes(type),
        forecast: spec.forecast, trendline: spec.trendline, highlights: spec.highlights, valueFormat: (n) => formatKpi(n, 'compact'),
        ...(type === 'gauge' ? { data: spec.data.slice(0, 1) } : {}),
      }} />
    </figure>
  );
}

function Proposal({ plan, title, onApply }: { plan: CleaningPlan; title: string; onApply?: CopilotPanelProps['onApplyCleaning'] }) {
  const [rules, setRules] = useState<Set<CleaningRule>>(() => new Set(plan.summary.map((s) => s.rule)));
  const [state, setState] = useState<'review' | 'applied' | 'cancelled' | 'undone'>('review');
  const [applied, setApplied] = useState<CleaningApplied | null>(null);
  const total = plan.summary.filter((s) => rules.has(s.rule)).reduce((n, s) => n + s.count, 0);
  return (
    <div className="proposal" role="group" aria-label={title}>
      <strong>{title}</strong>
      <ul className="proposal-list">
        {plan.summary.map((s) => (
          <li key={s.rule}>
            <label className="check">
              <input type="checkbox" checked={rules.has(s.rule)} disabled={state !== 'review'} onChange={(e) => {
                const next = new Set(rules);
                if (e.target.checked) next.add(s.rule);
                else next.delete(s.rule);
                setRules(next);
              }} />
              <span><b>{RULE_LABELS[s.rule]}</b> · {s.count} change{s.count === 1 ? '' : 's'}</span>
            </label>
            {s.examples.length > 0 && <span className="proposal-ex">{s.examples.join(' · ')}</span>}
          </li>
        ))}
      </ul>
      {plan.unfixable.length > 0 && <p className="hint">Needs review: {plan.unfixable.slice(0, 3).map((u) => u.message).join(' ')}</p>}
      {state === 'review' && (
        <div className="toolbar">
          <button type="button" className="btn btn-sm btn-primary" disabled={!total || !onApply} onClick={() => {
            const res = onApply?.(plan, [...rules]);
            if (res) {
              setApplied(res);
              setState('applied');
            }
          }}>Approve {total} change{total === 1 ? '' : 's'}</button>
          <button type="button" className="btn btn-sm" onClick={() => setState('cancelled')}>Cancel</button>
          {!onApply && <span className="hint">Fixes can't be applied to this data.</span>}
        </div>
      )}
      {state === 'applied' && applied && (
        <div className="toolbar" role="status">
          <span className="ok-text">✓ {applied.summary}</span>
          <button type="button" className="btn btn-sm" onClick={() => { applied.undo(); setState('undone'); }}>Undo fixes</button>
        </div>
      )}
      {state === 'cancelled' && <p className="hint" role="status">Cancelled — nothing was changed.</p>}
      {state === 'undone' && <p className="hint" role="status">Undone — the original data is back.</p>}
    </div>
  );
}
