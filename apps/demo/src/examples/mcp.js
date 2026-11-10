import { createMcpServer } from '@aurum-grid/mcp';
import { makeTrades } from './data.js';

// The Aurum Grid MCP server, running right here so you can see exactly what an AI assistant sees.
// In real use you don't write this code: you add the server to your AI app's settings (see the
// Preview tab) and it runs on your computer, reading one data file. This shows the same server
// answering the same JSON-RPC messages an assistant such as Claude Desktop or Cursor sends.
export default function example(container) {
  // Show the conversation in the preview area.
  const out = document.createElement('pre');
  out.className = 'pre';
  out.tabIndex = 0;
  out.setAttribute('aria-label', 'MCP messages');
  out.style.cssText = 'margin:0;height:100%;overflow:auto;white-space:pre-wrap;font-size:12px';
  container.append(out);
  const log = (line) => { out.textContent += line + '\n\n'; };

  const server = createMcpServer({ rows: makeTrades(2000, 3), datasetName: 'trades' });
  let id = 0;
  const call = (method, params) => {
    const request = { jsonrpc: '2.0', id: ++id, method, params };
    const response = server.handle(request);
    log(`→ ${method}${params?.name ? ` ${params.name}` : ''}`);
    log(`← ${JSON.stringify(response?.result ?? response?.error).slice(0, 600)}`);
    return response;
  };

  call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'example', version: '1' } });
  call('tools/list');
  // "What's our total P&L by desk?" — the assistant turns that into a query:
  call('tools/call', { name: 'query_rows', arguments: { groupBy: ['desk'], measures: [{ field: 'pnl', agg: 'sum', as: 'total_pnl' }], sort: [{ field: 'total_pnl', dir: 'desc' }] } });
  // Anything outside the rules is refused, not guessed:
  call('tools/call', { name: 'query_rows', arguments: { filters: [{ field: 'salary', op: '>', value: 1 }] } });

  // Each → is a request from the AI app, each ← is what the server sends back.
}
