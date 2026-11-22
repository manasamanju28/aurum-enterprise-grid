/**
 * Aurum Grid MCP server — exposes a dataset to AI assistants through the Model
 * Context Protocol (JSON-RPC 2.0 over stdio).
 *
 * Safety model:
 *  - The dataset is loaded once at start-up from a path chosen by the operator.
 *    No tool can read files, the network, or the environment.
 *  - Tools are read-only by default. `update_rows` exists only when the server
 *    is started with allowWrite, edits in memory only, and is capped per call.
 *  - All tool arguments are validated; results are size-limited.
 */
import { migrateSource, buildMigrationPrompt, reportFromPackageJson } from '@aurum-grid/migrate';
import { inferSchema, dataQuality, suggestCharts, answerQuestion, sanitizeQuestion, type Row } from '@aurum-grid/ai';
import { runQuery, type Query, type QueryFilter, type Agg } from '@aurum-grid/dashboard';

export const PROTOCOL_VERSION = '2024-11-05';

export interface McpServerOptions {
  rows: Row[];
  datasetName?: string;
  idField?: string;
  allowWrite?: boolean;
  maxRows?: number;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: any;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: any) => unknown;
  write?: boolean;
}

const OPS = ['=', '!=', '>', '>=', '<', '<=', 'in', 'contains', 'between'];
const AGGS = ['sum', 'avg', 'count', 'min', 'max', 'distinct'];

class ToolError extends Error {}

export function createMcpServer(opts: McpServerOptions) {
  const rows = opts.rows;
  // A missing, non-numeric or out-of-range limit falls back to safe bounds (1–1000, default 200).
  const maxRows = Number.isFinite(opts.maxRows) && (opts.maxRows as number) >= 1 ? Math.min(Math.floor(opts.maxRows as number), 1000) : 200;
  const fields = () => new Set(rows.slice(0, 500).flatMap((r) => Object.keys(r)));
  const idField = opts.idField ?? (fields().has('id') ? 'id' : undefined);
  const requireField = (f: unknown, label: string): string => {
    if (typeof f !== 'string' || !fields().has(f)) throw new ToolError(`${label}: unknown field "${String(f)}". Known fields: ${[...fields()].join(', ')}`);
    return f;
  };

  const tools: ToolDef[] = [
    {
      name: 'describe_dataset',
      description: 'Describe the dataset: row count, fields, inferred types, ranges and top category values.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => {
        const s = inferSchema(rows);
        return { dataset: opts.datasetName ?? 'dataset', rowCount: s.rowCount, measures: s.measures, dimensions: s.dimensions, dates: s.dates, fields: s.fields };
      },
    },
    {
      name: 'query_rows',
      description: `Filter, group, aggregate, sort and limit rows. Returns at most ${maxRows} rows.`,
      inputSchema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          filters: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, op: { type: 'string', enum: OPS }, value: {} }, required: ['field', 'op', 'value'] } },
          groupBy: { type: 'array', items: { type: 'string' } },
          measures: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, agg: { type: 'string', enum: AGGS }, as: { type: 'string' } }, required: ['field', 'agg'] } },
          sort: { type: 'array', items: { type: 'object', properties: { field: { type: 'string' }, dir: { type: 'string', enum: ['asc', 'desc'] } }, required: ['field', 'dir'] } },
          limit: { type: 'integer', minimum: 1, maximum: maxRows },
        },
      },
      run: (a) => {
        const q: Query = {};
        if (a.filters != null) {
          if (!Array.isArray(a.filters) || a.filters.length > 20) throw new ToolError('filters must be an array of at most 20 items');
          q.filters = a.filters.map((f: QueryFilter) => {
            if (!OPS.includes(f?.op)) throw new ToolError(`Unsupported op "${f?.op}"`);
            return { field: requireField(f.field, 'filter'), op: f.op, value: f.value };
          });
        }
        if (a.groupBy != null) q.groupBy = (Array.isArray(a.groupBy) ? a.groupBy : []).slice(0, 4).map((g: unknown) => requireField(g, 'groupBy'));
        if (a.measures != null) {
          q.measures = (Array.isArray(a.measures) ? a.measures : []).slice(0, 8).map((m: { field: string; agg: Agg; as?: string }) => {
            if (!AGGS.includes(m?.agg)) throw new ToolError(`Unsupported agg "${m?.agg}"`);
            return { field: m.agg === 'count' && !m.field ? [...fields()][0] : requireField(m.field, 'measure'), agg: m.agg, as: typeof m.as === 'string' ? m.as.slice(0, 40) : undefined };
          });
        }
        if (a.sort != null) q.sort = (Array.isArray(a.sort) ? a.sort : []).slice(0, 4).map((s: { field: string; dir: 'asc' | 'desc' }) => ({ field: String(s.field), dir: s.dir === 'desc' ? 'desc' : 'asc' }));
        const limit = Math.max(1, Math.min(maxRows, Number(a.limit ?? 50) || 50));
        const all = runQuery(rows, q);
        return { totalMatched: all.length, returned: Math.min(limit, all.length), truncated: all.length > limit, rows: all.slice(0, limit) };
      },
    },
    {
      name: 'data_quality',
      description: 'Report missing values, duplicate keys, constant fields and extreme outliers.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => dataQuality(rows, undefined, idField),
    },
    {
      name: 'suggest_charts',
      description: 'Suggest charts (type, fields, rationale) that suit this data.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      run: () => suggestCharts(rows).map((c) => ({ ...c, data: c.data.length > 50 ? `${c.data.length} points (omitted)` : c.data })),
    },
    {
      name: 'answer_question',
      description: 'Answer a plain-language question about the data using offline analysis (e.g. "total pnl by desk", "top 5 region by notional", "pnl over time").',
      inputSchema: { type: 'object', properties: { question: { type: 'string', maxLength: 300 } }, required: ['question'], additionalProperties: false },
      run: (a) => {
        const q = sanitizeQuestion(String(a.question ?? ''));
        if (!q) throw new ToolError('question is required');
        const ans = answerQuestion(q, rows);
        return { ok: ans.ok, answer: ans.text, rationale: ans.rationale, table: ans.table?.slice(0, 50), followUps: ans.followUps };
      },
    },
    {
      name: 'migrate_ag_grid_code',
      description: 'Convert AG Grid source code (one file: TS/JS/JSX/Vue/Angular template/CSS) to Aurum Grid. Returns the converted code, each change, and warnings for anything that needs a person. Does not touch the disk.',
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['code'],
        properties: { code: { type: 'string', maxLength: 200000, description: 'The file contents' } },
      },
      run: (a) => {
        if (typeof a.code !== 'string' || a.code.length > 200_000) throw new ToolError('code must be a string of at most 200,000 characters');
        const r = migrateSource(a.code);
        return { changed: r.changed, code: r.code, changes: r.changes, warnings: r.warnings };
      },
    },
    {
      name: 'ag_grid_migration_prompt',
      description: 'Step-by-step instructions to migrate a whole project from AG Grid to Aurum Grid. Pass the project package.json (as an object) and, optionally, the warnings from migrate_ag_grid_code per file.',
      inputSchema: {
        type: 'object', additionalProperties: false,
        properties: {
          packageJson: { type: 'object', description: 'The project package.json' },
          packageManager: { type: 'string', enum: ['npm', 'pnpm', 'yarn'] },
          files: {
            type: 'array', maxItems: 500,
            items: { type: 'object', required: ['path'], properties: { path: { type: 'string' }, changes: { type: 'number' }, warnings: { type: 'array', items: { type: 'object', properties: { line: { type: 'number' }, message: { type: 'string' } } } } } },
          },
        },
      },
      run: (a) => {
        const info = reportFromPackageJson(a.packageJson && typeof a.packageJson === 'object' ? a.packageJson : {});
        const files = Array.isArray(a.files) ? a.files.slice(0, 500).map((f: any) => ({ path: String(f.path), changes: Number(f.changes) || 0, warnings: Array.isArray(f.warnings) ? f.warnings.map((w: any) => ({ line: Number(w.line) || 0, message: String(w.message ?? '') })) : [] })) : [];
        return { prompt: buildMigrationPrompt({ ...info, files, wrote: false }, ['npm', 'pnpm', 'yarn'].includes(a.packageManager) ? a.packageManager : 'npm') };
      },
    },
  ];

  if (opts.allowWrite && idField) {
    tools.push({
      name: 'update_rows',
      write: true,
      description: `Edit field values in memory (max 100 edits per call). Rows are matched by "${idField}"; the key field itself cannot be changed. Changes are not persisted to disk.`,
      inputSchema: {
        type: 'object', additionalProperties: false, required: ['updates'],
        properties: { updates: { type: 'array', maxItems: 100, items: { type: 'object', required: ['id', 'field', 'value'], properties: { id: { type: 'string' }, field: { type: 'string' }, value: { type: ['string', 'number', 'boolean', 'null'] } } } } },
      },
      run: (a) => {
        if (!Array.isArray(a.updates) || a.updates.length > 100) throw new ToolError('updates must be an array of at most 100 items');
        const index = new Map(rows.map((r) => [String(r[idField]), r]));
        const results = a.updates.map((u: { id: string; field: string; value: unknown }) => {
          const field = requireField(u.field, 'update');
          if (field === idField || ['__proto__', 'constructor', 'prototype'].includes(field)) return { id: u.id, ok: false, error: 'field is read-only' };
          if (u.value !== null && !['string', 'number', 'boolean'].includes(typeof u.value)) return { id: u.id, ok: false, error: 'value must be a scalar' };
          const row = index.get(String(u.id));
          if (!row) return { id: u.id, ok: false, error: 'not found' };
          const old = row[field];
          row[field] = u.value;
          return { id: u.id, ok: true, field, old, new: u.value };
        });
        return { applied: results.filter((r: { ok: boolean }) => r.ok).length, results };
      },
    });
  }

  const ok = (id: JsonRpcRequest['id'], result: unknown) => ({ jsonrpc: '2.0' as const, id: id ?? null, result });
  const fail = (id: JsonRpcRequest['id'], code: number, message: string) => ({ jsonrpc: '2.0' as const, id: id ?? null, error: { code, message } });

  function handle(msg: JsonRpcRequest): object | null {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id, -32600, 'Invalid request');
    const isNotification = msg.id === undefined;
    switch (msg.method) {
      case 'initialize':
        return ok(msg.id, {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'aurum-grid-mcp', version: '0.8.0' },
          instructions: `Read-only analytics over "${opts.datasetName ?? 'dataset'}" (${rows.length} rows).${opts.allowWrite ? ' update_rows edits are in-memory only.' : ''}`,
        });
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return null;
      case 'ping':
        return ok(msg.id, {});
      case 'tools/list':
        return ok(msg.id, { tools: tools.map(({ name, description, inputSchema, write }) => ({ name, description, inputSchema, annotations: { readOnlyHint: !write, destructiveHint: false } })) });
      case 'tools/call': {
        const name = msg.params?.name;
        const tool = tools.find((t) => t.name === name);
        if (!tool) return fail(msg.id, -32602, `Unknown tool "${String(name)}"`);
        try {
          const result = tool.run(msg.params?.arguments ?? {});
          let text = JSON.stringify(result, null, 2);
          if (text.length > 200_000) text = text.slice(0, 200_000) + '\n…(truncated)';
          return ok(msg.id, { content: [{ type: 'text', text }], isError: false });
        } catch (err) {
          return ok(msg.id, { content: [{ type: 'text', text: err instanceof Error ? err.message : 'Tool failed' }], isError: true });
        }
      }
      default:
        return isNotification ? null : fail(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  }

  return { handle, tools: () => tools.map((t) => t.name) };
}

export { parseCsv } from '@aurum-grid/ai';
