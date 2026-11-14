import { describe, it, expect } from 'vitest';
import { createMcpServer, parseCsv } from '../src/index';

const rows = () => [
  { id: '1', desk: 'FX', pnl: 10 }, { id: '2', desk: 'FX', pnl: 30 }, { id: '3', desk: 'Rates', pnl: -5 },
];
const call = (s: ReturnType<typeof createMcpServer>, name: string, args: unknown = {}) => {
  const r: any = s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  return { isError: r.result.isError, data: r.result.isError ? r.result.content[0].text : JSON.parse(r.result.content[0].text) };
};

describe('MCP server', () => {
  it('initializes and lists read-only tools by default', () => {
    const s = createMcpServer({ rows: rows() });
    const init: any = s.handle({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} });
    expect(init.result.capabilities.tools).toBeDefined();
    expect(s.handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull();
    const list: any = s.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(list.result.tools.map((t: any) => t.name)).not.toContain('update_rows');
    expect(list.result.tools.every((t: any) => t.annotations.readOnlyHint)).toBe(true);
  });
  it('queries with validation and limits', () => {
    const s = createMcpServer({ rows: rows(), maxRows: 2 });
    const q = call(s, 'query_rows', { groupBy: ['desk'], measures: [{ field: 'pnl', agg: 'sum', as: 'pnl' }], sort: [{ field: 'pnl', dir: 'desc' }] });
    expect(q.data.rows).toEqual([{ desk: 'FX', pnl: 40 }, { desk: 'Rates', pnl: -5 }]);
    expect(call(s, 'query_rows', { limit: 999 }).data.returned).toBe(2);
    expect(call(s, 'query_rows', { filters: [{ field: 'secret', op: '=', value: 1 }] }).isError).toBe(true);
    expect(call(s, 'query_rows', { filters: [{ field: 'pnl', op: 'eval', value: 1 }] }).isError).toBe(true);
  });
  it('answers questions and reports quality', () => {
    const s = createMcpServer({ rows: rows() });
    expect(call(s, 'answer_question', { question: 'total pnl by desk' }).data.answer).toMatch(/FX 40/);
    expect(Array.isArray(call(s, 'data_quality').data)).toBe(true);
  });
  it('write tool is opt-in, capped and protects the key', () => {
    const data = rows();
    const s = createMcpServer({ rows: data, allowWrite: true });
    const r = call(s, 'update_rows', { updates: [{ id: '1', field: 'pnl', value: 99 }, { id: '2', field: 'id', value: 'x' }, { id: '9', field: 'pnl', value: 1 }] });
    expect(r.data.applied).toBe(1);
    expect(data[0].pnl).toBe(99);
    expect(data[1].id).toBe('2');
  });
  it('rejects unknown methods and tools', () => {
    const s = createMcpServer({ rows: rows() });
    expect((s.handle({ jsonrpc: '2.0', id: 5, method: 'shell/exec' }) as any).error.code).toBe(-32601);
    expect((s.handle({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'rm' } }) as any).error.code).toBe(-32602);
  });
  it('parses CSV with quotes', () => {
    expect(parseCsv('a,b\n"x, y",2\n"q""t",3\n')).toEqual([{ a: 'x, y', b: 2 }, { a: 'q"t', b: 3 }]);
  });
});

describe('MCP migration tools', () => {
  it('converts AG Grid code and writes the migration prompt', () => {
    const s = createMcpServer({ rows: rows() });
    const r = call(s, 'migrate_ag_grid_code', { code: "import { AgGridReact } from 'ag-grid-react';" });
    expect(r.isError).toBe(false);
    expect(r.data.code).toBe("import { AurumGrid } from '@aurum-grid/react';");
    expect(call(s, 'migrate_ag_grid_code', { code: 42 }).isError).toBe(true);
    const p = call(s, 'ag_grid_migration_prompt', { packageJson: { dependencies: { 'ag-grid-angular': '^33', '@angular/core': '^21' } }, packageManager: 'pnpm' });
    expect(p.data.prompt).toContain('pnpm add @aurum-grid/core @aurum-grid/angular');
  });
});
