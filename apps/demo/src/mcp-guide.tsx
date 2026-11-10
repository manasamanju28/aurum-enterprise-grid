import { useMemo, useState } from 'react';
import { createMcpServer } from '@aurum-grid/mcp';
import { Panel, Btn, Icon } from './components';
import { CodeBlock } from './playground';
import { makeTrades } from './examples/data.js';

const CLIENT_CONFIG = `{
  "mcpServers": {
    "trades": {
      "command": "npx",
      "args": ["-y", "@aurum-grid/mcp", "--data", "/full/path/to/trades.json"]
    }
  }
}`;

const TOOLS: Array<[string, string]> = [
  ['describe_dataset', 'Lists the columns, which are numbers, categories or dates, and the row count.'],
  ['query_rows', 'Filter, group, total, sort and limit rows. Every field and operator is checked; at most 200 rows come back.'],
  ['answer_question', 'Answers a plain-English question about the data, e.g. "Which desk made the most P&L?"'],
  ['data_quality', 'Finds gaps, duplicates and odd values.'],
  ['suggest_charts', 'Proposes charts that suit the data.'],
  ['update_rows', 'Edits rows in memory. Only present with --allow-write; the id column can never change.'],
];

/** Ready-made requests for the live console: what an AI app would send for each question. */
const SAMPLES: Array<{ label: string; tool: string; args: Record<string, unknown> }> = [
  { label: 'What data is this?', tool: 'describe_dataset', args: {} },
  { label: 'Total P&L by desk', tool: 'query_rows', args: { groupBy: ['desk'], measures: [{ field: 'pnl', agg: 'sum', as: 'total_pnl' }], sort: [{ field: 'total_pnl', dir: 'desc' }] } },
  { label: 'Biggest EMEA losses', tool: 'query_rows', args: { filters: [{ field: 'region', op: '=', value: 'EMEA' }, { field: 'pnl', op: '<', value: 0 }], sort: [{ field: 'pnl', dir: 'asc' }], limit: 5 } },
  { label: 'Which desk made the most?', tool: 'answer_question', args: { question: 'Which desk has the highest total pnl?' } },
  { label: 'Check data quality', tool: 'data_quality', args: {} },
  { label: 'A field that doesn\'t exist', tool: 'query_rows', args: { filters: [{ field: 'salary', op: '>', value: 1 }] } },
];

export function McpGuide() {
  const server = useMemo(() => createMcpServer({ rows: makeTrades(2000, 3), datasetName: 'trades' }), []);
  const [args, setArgs] = useState(JSON.stringify(SAMPLES[1].args, null, 2));
  const [tool, setTool] = useState(SAMPLES[1].tool);
  const [reply, setReply] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  let nextId = 1;

  const run = (t = tool, a = args) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(a || '{}');
    } catch {
      setError('The arguments are not valid JSON.');
      return;
    }
    setError(null);
    const res = server.handle({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name: t, arguments: parsed } }) as { result?: { content?: Array<{ text: string }>; isError?: boolean }; error?: { message: string } } | null;
    const text = res?.result?.content?.[0]?.text ?? res?.error?.message ?? '';
    try {
      setReply(JSON.stringify(JSON.parse(text), null, 2).slice(0, 6000));
    } catch {
      setReply(text);
    }
    if (res?.result?.isError || res?.error) setError('The server refused this request, as it should. The reason is shown below.');
  };

  return (
    <div className="stack">
      <Panel title="MCP server: let AI assistants query your data" description="MCP (Model Context Protocol) is the standard way AI apps such as Claude Desktop and Cursor connect to tools. The Aurum Grid MCP server lets them answer questions about a data file, safely and read-only by default.">
        <ol className="howto-steps" aria-label="Set up the MCP server">
          <li><b>Export your data</b> to a JSON or CSV file (any grid: <i>Export → JSON</i>).</li>
          <li><b>Add the server</b> to your AI app's MCP settings (below).</li>
          <li><b>Restart the app</b> and ask, e.g. "What's our total P&amp;L by desk?"</li>
        </ol>
        <div className="cols-2">
          <div>
            <h3 className="mini-head">Settings to add</h3>
            <CodeBlock label="MCP client configuration" code={CLIENT_CONFIG} />
            <p className="hint">
              <b>Claude Desktop:</b> <code>claude_desktop_config.json</code>. <b>Cursor:</b> <code>.cursor/mcp.json</code> in your project. Other MCP apps use the same
              <code> command</code> and <code>args</code>; check your app's MCP documentation for where its settings file lives. Needs Node.js 20 or later.
            </p>
          </div>
          <div>
            <h3 className="mini-head">Options</h3>
            <table className="mini-table">
              <tbody>
                <tr><th scope="row"><code>--data &lt;file&gt;</code></th><td>The JSON or CSV file to serve. Required. Fixed at start-up.</td></tr>
                <tr><th scope="row"><code>--name &lt;name&gt;</code></th><td>The dataset's name, as the assistant sees it.</td></tr>
                <tr><th scope="row"><code>--max-rows &lt;n&gt;</code></th><td>Most rows one answer can return (1–1,000; default 200).</td></tr>
                <tr><th scope="row"><code>--allow-write</code></th><td>Adds <code>update_rows</code>. Edits stay in memory; the file is never changed.</td></tr>
              </tbody>
            </table>
            <h3 className="mini-head">Built for banks</h3>
            <ul className="tight-list">
              <li>Runs on your computer; your data is not uploaded anywhere by the server.</li>
              <li>No tool can read other files, the network or environment variables.</li>
              <li>Every request is validated; unknown fields and operators are refused, not guessed.</li>
            </ul>
          </div>
        </div>
      </Panel>

      <Panel title="Tools the assistant gets">
        <table className="mini-table">
          <thead><tr><th scope="col">Tool</th><th scope="col">What it does</th></tr></thead>
          <tbody>{TOOLS.map(([n, d]) => <tr key={n}><th scope="row"><code>{n}</code></th><td>{d}</td></tr>)}</tbody>
        </table>
      </Panel>

      <Panel title={<><Icon name="sparkle" />Try it: the real server, running in this page</>} description="Pick a request an AI app would send for a question. The reply is exactly what the assistant receives. Sample data: 2,000 trades.">
        <div className="chip-row" role="group" aria-label="Sample requests">
          {SAMPLES.map((s) => (
            <button key={s.label} type="button" className="chip" data-testid="mcp-sample"
              onClick={() => { const a = JSON.stringify(s.args, null, 2); setTool(s.tool); setArgs(a); run(s.tool, a); }}>{s.label}</button>
          ))}
        </div>
        <div className="cols-2 mcp-console">
          <div className="stack-sm">
            <label className="field-label" htmlFor="mcp-tool">Tool</label>
            <select id="mcp-tool" className="control" value={tool} onChange={(e) => setTool(e.target.value)}>
              {TOOLS.filter(([n]) => n !== 'update_rows').map(([n]) => <option key={n}>{n}</option>)}
            </select>
            <label className="field-label" htmlFor="mcp-args">Arguments (JSON)</label>
            <textarea id="mcp-args" className="control code-input" rows={10} spellCheck={false} value={args} onChange={(e) => setArgs(e.target.value)} />
            <Btn variant="primary" onClick={() => run()} data-testid="mcp-run">Send request</Btn>
          </div>
          <div className="stack-sm">
            <span className="field-label" id="mcp-reply-label">Server reply</span>
            {error && <p className="fail" role="alert">{error}</p>}
            <pre className="pre mcp-reply" tabIndex={0} aria-labelledby="mcp-reply-label" data-testid="mcp-reply">{reply || 'Press a sample request or "Send request".'}</pre>
          </div>
        </div>
      </Panel>
    </div>
  );
}
