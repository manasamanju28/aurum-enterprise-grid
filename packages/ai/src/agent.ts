/**
 * Agent harness: an LLM that can call tools (change the grid, query data, build dashboards).
 *
 *  - Provider-agnostic: you supply an adapter. createOpenAIChatAdapter() works with any
 *    OpenAI-compatible chat-completions endpoint that supports tool calls — ideally your own
 *    backend proxy so API keys never reach the browser. Nothing is sent to Aurum Grid.
 *  - Every tool call is validated against the tool's JSON Schema before it runs.
 *  - Optional approval step for tools that change things (`requiresApproval`).
 *  - Every step is emitted as an event so your UI can show exactly what the agent did.
 */
import { validateJson, getStructuredSchema, applyAiGridState, getAiGridState, type JsonSchema, type ToolkitGrid, type StructuredSchemaOptions } from './toolkit.js';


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

export interface AgentMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: AgentToolCall[];
  toolCallId?: string;
  name?: string;
}
export interface AgentToolCall { id: string; name: string; arguments: unknown }

export interface AgentTool {
  name: string;
  description: string;
  parameters: JsonSchema;
  /** Ask the user before running (for tools that change data or layout). */
  requiresApproval?: boolean;
  run(args: any): unknown | Promise<unknown>;
}

export interface LlmAdapter {
  readonly name: string;
  chat(req: { messages: AgentMessage[]; tools: Array<Pick<AgentTool, 'name' | 'description' | 'parameters'>>; model?: string; signal?: AbortSignal }): Promise<{ text?: string; toolCalls?: AgentToolCall[] }>;
}

export interface PromptStarter { label: string; prompt: string }
export interface AgentModel { id: string; label: string }

export type AgentEvent =
  | { type: 'user'; text: string }
  | { type: 'tool'; name: string; args: unknown; result?: unknown; error?: string; approved?: boolean }
  | { type: 'assistant'; text: string }
  | { type: 'error'; message: string };

export interface AgentOptions {
  adapter: LlmAdapter;
  tools: AgentTool[];
  instructions?: string;
  promptStarters?: PromptStarter[];
  /** First entry is the default. */
  models?: AgentModel[];
  /** Maximum model round-trips per user message (default 6). */
  maxTurns?: number;
  /** Limit on characters of each tool result sent back to the model (default 6000). */
  maxToolResultChars?: number;
  /** Limit on tool calls the model may make in one reply (default 8); extra calls are refused. */
  maxToolCallsPerTurn?: number;
  /** Messages kept in the conversation sent to the model (default 40); older turns are dropped. */
  maxHistory?: number;
  /** Limit on characters of the model's final answer (default 8000). */
  maxAnswerChars?: number;
  /**
   * Asked before any tool marked `requiresApproval` runs. If you don't provide it,
   * those tools are refused (fail closed), never run silently.
   */
  approve?: (call: { name: string; args: unknown; description: string }) => boolean | Promise<boolean>;
  onEvent?: (e: AgentEvent) => void;
}

export interface Agent {
  readonly promptStarters: PromptStarter[];
  readonly models: AgentModel[];
  send(text: string, opts?: { model?: string; signal?: AbortSignal }): Promise<string>;
  history(): AgentMessage[];
  reset(): void;
}

const DEFAULT_INSTRUCTIONS = 'You help users explore data in a data grid and dashboards. Use the tools to look at the data and to make changes; never invent column names or values — read the schema first. Keep answers short and say what you changed.';

export function createAgent(opts: AgentOptions): Agent {
  const byName = new Map(opts.tools.map((t) => [t.name, t]));
  const system: AgentMessage = { role: 'system', content: opts.instructions ?? DEFAULT_INSTRUCTIONS };
  let messages: AgentMessage[] = [system];
  const emit = (e: AgentEvent) => opts.onEvent?.(e);
  const clip = (v: unknown) => {
    const s = typeof v === 'string' ? v : JSON.stringify(v ?? null);
    const max = opts.maxToolResultChars ?? 6000;
    return s.length > max ? `${s.slice(0, max)}… (truncated)` : s;
  };

  const runTool = async (call: AgentToolCall): Promise<string> => {
    const tool = byName.get(call.name);
    let args = call.arguments;
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args || '{}');
      } catch {
        const error = 'Arguments are not valid JSON';
        emit({ type: 'tool', name: call.name, args: call.arguments, error });
        return JSON.stringify({ error });
      }
    }
    if (!tool) {
      const error = `Unknown tool "${call.name}". Available: ${[...byName.keys()].join(', ')}`;
      emit({ type: 'tool', name: call.name, args, error });
      return JSON.stringify({ error });
    }
    const problems = validateJson(args ?? {}, tool.parameters);
    if (problems.length) {
      emit({ type: 'tool', name: call.name, args, error: problems.join('; ') });
      return JSON.stringify({ error: 'Invalid arguments', problems: problems.slice(0, 10) });
    }
    if (tool.requiresApproval) {
      const ok = opts.approve ? await opts.approve({ name: tool.name, args, description: tool.description }) : false;
      if (!ok) {
        emit({ type: 'tool', name: call.name, args, approved: false, error: 'Declined by the user' });
        return JSON.stringify({ error: 'The user declined this action.' });
      }
    }
    try {
      const result = await tool.run(args);
      emit({ type: 'tool', name: call.name, args, result, approved: tool.requiresApproval ? true : undefined });
      return clip(result);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      emit({ type: 'tool', name: call.name, args, error });
      return JSON.stringify({ error });
    }
  };

  return {
    promptStarters: opts.promptStarters ?? [],
    models: opts.models ?? [],
    history: () => messages.slice(1),
    reset: () => { messages = [system]; },
    async send(text, sendOpts) {
      const q = text.trim().slice(0, 2000);
      if (!q) return '';
      messages.push({ role: 'user', content: q });
      emit({ type: 'user', text: q });
      const tools = opts.tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
      const maxCalls = opts.maxToolCallsPerTurn ?? 8;
      const maxHistory = Math.max(4, opts.maxHistory ?? 40);
      for (let turn = 0; turn < (opts.maxTurns ?? 6); turn++) {
        // Keep the conversation bounded; cut at a user message so tool calls and results stay paired.
        if (messages.length > maxHistory) {
          let cut = messages.length - maxHistory + 1;
          while (cut < messages.length - 1 && messages[cut].role !== 'user') cut++;
          if (messages[cut]?.role === 'user') messages = [system, ...messages.slice(cut)];
        }
        let reply: { text?: string; toolCalls?: AgentToolCall[] };
        try {
          reply = await opts.adapter.chat({ messages, tools, model: sendOpts?.model ?? opts.models?.[0]?.id, signal: sendOpts?.signal });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          emit({ type: 'error', message });
          return `Sorry — the AI service failed: ${message}`;
        }
        if (reply.toolCalls?.length) {
          messages.push({ role: 'assistant', content: clip(reply.text ?? ''), toolCalls: reply.toolCalls });
          for (const [i, call] of reply.toolCalls.entries()) {
            const content = i < maxCalls ? await runTool(call) : JSON.stringify({ error: `Too many tool calls in one reply (limit ${maxCalls}); this one was not run.` });
            messages.push({ role: 'tool', content, toolCallId: call.id, name: call.name });
          }
          continue;
        }
        const max = opts.maxAnswerChars ?? 8000;
        const raw = (reply.text ?? '').trim();
        const answer = (raw.length > max ? `${raw.slice(0, max)}…` : raw) || 'Done.';
        messages.push({ role: 'assistant', content: answer });
        emit({ type: 'assistant', text: answer });
        return answer;
      }
      const stop = 'I stopped after several steps without finishing — try a more specific request.';
      emit({ type: 'assistant', text: stop });
      return stop;
    },
  };
}

/* ------------------------------------------------------------------ *
 * OpenAI-compatible adapter (chat completions with tool calls)
 * ------------------------------------------------------------------ */

export interface OpenAIChatAdapterConfig {
  /** Full https chat-completions URL — ideally your backend proxy. */
  endpoint: string;
  /** Only for development; in production let your proxy add credentials. */
  apiKey?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  /** Upper bound on tokens the model may generate per reply (default 1024). */
  maxTokens?: number;
}

export function createOpenAIChatAdapter(cfg: OpenAIChatAdapterConfig): LlmAdapter {
  const url = new URL(cfg.endpoint);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('Endpoint must use https (localhost allowed for development)');
  return {
    name: url.hostname,
    async chat({ messages, tools, model, signal }) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs ?? 60_000);
      signal?.addEventListener('abort', () => ctrl.abort());
      try {
        const res = await fetch(url, {
          method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}), ...cfg.headers },
          body: JSON.stringify({
            model, temperature: 0.1, max_tokens: cfg.maxTokens ?? 1024,
            messages: messages.map((m) => (m.role === 'tool'
              ? { role: 'tool', tool_call_id: m.toolCallId, content: m.content }
              : m.toolCalls?.length
                ? { role: 'assistant', content: m.content || null, tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments) } })) }
                : { role: m.role, content: m.content })),
            tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const msg = json?.choices?.[0]?.message;
        const calls = Array.isArray(msg?.tool_calls) ? msg.tool_calls.map((c: { id: string; function: { name: string; arguments: string } }) => ({ id: c.id, name: c.function?.name, arguments: c.function?.arguments })) : undefined;
        return { text: typeof msg?.content === 'string' ? msg.content : undefined, toolCalls: calls };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/* ------------------------------------------------------------------ *
 * Grid tools
 * ------------------------------------------------------------------ */

type QueryGrid = ToolkitGrid & {
  getFilteredSortedLeaves?(): Array<{ data?: unknown }>;
  getCellValue?(node: unknown, colId: string): unknown;
};

/** Tools that let an agent read and change a grid. Masked (PII) columns are never queried. */
export function gridTools(grid: QueryGrid, opts: StructuredSchemaOptions & { name?: string; maxRows?: number } = {}): AgentTool[] {
  const label = opts.name ?? 'grid';
  return [
    {
      name: 'get_grid_schema',
      description: `Columns of the ${label} and the JSON Schema of state changes it accepts. Call this before changing the grid.`,
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      run: () => ({
        columns: grid.getColumns().map((c) => ({ colId: c.colId, header: c.headerName, numeric: !!c.isNumeric, masked: !!c.masked })),
        stateSchema: getStructuredSchema(grid, opts),
        currentState: getAiGridState(grid),
      }),
    },
    {
      name: 'set_grid_state',
      description: `Change the ${label}: sort, filter, group, totals, hide or resize columns. Arguments must follow the schema from get_grid_schema.`,
      parameters: { type: 'object', additionalProperties: false, required: ['state'], properties: { state: { type: 'object' } } },
      run: (a: { state: unknown }) => {
        const r = applyAiGridState(grid, a.state as never, opts);
        if (!r.ok) throw new Error(`Rejected: ${r.errors.slice(0, 6).join('; ')}`);
        return { applied: r.applied };
      },
    },
    {
      name: 'query_grid',
      description: `Aggregate the rows currently shown in the ${label} (after filters). Returns a small table.`,
      parameters: {
        type: 'object', additionalProperties: false, required: ['measure', 'agg'],
        properties: {
          groupBy: { type: 'string', description: 'colId to group by (optional)' },
          measure: { type: 'string', description: 'numeric colId, or "*" with agg count' },
          agg: { type: 'string', enum: ['sum', 'avg', 'min', 'max', 'count'] },
          limit: { type: 'integer', minimum: 1, maximum: 50 },
        },
      },
      run: (a: { groupBy?: string; measure: string; agg: 'sum' | 'avg' | 'min' | 'max' | 'count'; limit?: number }) => {
        const cols = new Map(grid.getColumns().map((c) => [c.colId, c]));
        for (const id of [a.groupBy, a.measure].filter((x): x is string => !!x && x !== '*')) {
          const c = cols.get(id);
          if (!c) throw new Error(`Unknown column "${id}"`);
          if (c.masked) throw new Error(`"${id}" is masked (personal data) and can't be queried`);
        }
        const leaves = grid.getFilteredSortedLeaves?.() ?? [];
        const get = (n: { data?: unknown }, id: string) => (grid.getCellValue ? grid.getCellValue(n, id) : (n.data as Record<string, unknown> | undefined)?.[id]);
        const groups = new Map<string, number[]>();
        for (const n of leaves) {
          const k = a.groupBy ? String(get(n, a.groupBy) ?? '(blank)') : 'All rows';
          const v = a.measure === '*' ? 1 : Number(get(n, a.measure));
          if (!groups.has(k)) groups.set(k, []);
          if (a.agg === 'count' || Number.isFinite(v)) groups.get(k)!.push(v);
        }
        const agg = (xs: number[]) => (a.agg === 'count' ? xs.length : !xs.length ? null : a.agg === 'sum' ? xs.reduce((s, x) => s + x, 0) : a.agg === 'avg' ? xs.reduce((s, x) => s + x, 0) / xs.length : a.agg === 'min' ? minOf(xs) : maxOf(xs));
        const rows = [...groups].map(([key, xs]) => ({ [a.groupBy ?? 'group']: key, [`${a.agg}_${a.measure === '*' ? 'rows' : a.measure}`]: agg(xs) }));
        rows.sort((x, y) => Number(Object.values(y)[1] ?? 0) - Number(Object.values(x)[1] ?? 0));
        return { rowsConsidered: leaves.length, table: rows.slice(0, Math.min(a.limit ?? 20, opts.maxRows ?? 50)) };
      },
    },
  ];
}
