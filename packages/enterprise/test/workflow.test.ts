import { describe, it, expect, afterEach } from 'vitest';
import { createGrid, type Grid } from '@aurum-grid/core';
import { registerEnterprise, createApprovalWorkflow, createExportPolicy, createCellComments, createUsageTracker, createAuditTrail } from '../src/index';

interface Row { id: string; desk: string; amount: number }
let grid: Grid<Row> | null = null;
let host: HTMLElement | null = null;
afterEach(() => { grid?.destroy(); host?.remove(); });
const make = () => {
  registerEnterprise();
  host = document.createElement('div');
  host.style.height = '300px';
  document.body.append(host);
  grid = createGrid<Row>(host, {
    rowData: [{ id: 'A', desk: 'FX', amount: 10 }, { id: 'B', desk: 'Rates', amount: 20 }],
    getRowId: ({ data }) => data.id,
    columnDefs: [{ field: 'id' }, { field: 'desk', editable: true }, { field: 'amount', type: 'numericColumn', editable: true }],
  });
  return grid;
};

describe('maker–checker approvals', () => {
  it('holds edits until a different user approves; maker cannot approve own change', async () => {
    const g = make();
    let user = 'maker';
    const audit = createAuditTrail(g, { user: () => user });
    const wf = createApprovalWorkflow(g, { user: () => user, canApprove: (u) => u === 'checker' });
    g.setCellValue(g.getRowNode('A')!, 'amount', 99, 'edit');
    expect(g.getRowNode('A')!.data.amount).toBe(10); // pending, not applied
    const req = wf.submit('Correct booking');
    expect(req.changes[0]).toMatchObject({ rowId: 'A', column: 'Amount', from: '10', to: '99' });
    expect(() => wf.approve(req.id)).toThrow(/Four-eyes/);
    user = 'someone';
    expect(() => wf.approve(req.id)).toThrow(/approval rights/);
    user = 'checker';
    wf.approve(req.id);
    expect(g.getRowNode('A')!.data.amount).toBe(99);
    expect(wf.requests()[0]).toMatchObject({ status: 'approved', checker: 'checker', maker: 'maker' });
    await audit.flush();
    const actions = audit.records().map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['submit', 'edit', 'commit', 'approve']));
    expect(audit.records().find((r) => r.action === 'edit')).toMatchObject({ oldValue: '10', newValue: '99', user: 'checker' });
  });

  it('rejection reverts the pending edits and needs a reason', () => {
    const g = make();
    let user = 'maker';
    const wf = createApprovalWorkflow(g, { user: () => user });
    g.setCellValue(g.getRowNode('B')!, 'desk', 'Credit', 'edit');
    const req = wf.submit();
    user = 'checker';
    expect(() => wf.reject(req.id, ' ')).toThrow(/reason/);
    wf.reject(req.id, 'Wrong desk');
    expect(g.getPendingEdits()).toHaveLength(0);
    expect(g.getRowNode('B')!.data.desk).toBe('Rates');
  });
});

describe('export policy', () => {
  it('stamps CSV exports, audits them and blocks disallowed users', async () => {
    const g = make();
    let user = 'analyst';
    const audit = createAuditTrail(g, { user: () => user });
    const blocked: string[] = [];
    createExportPolicy(g, { user: () => user, allow: (u, f) => !(u === 'intern' && f === 'csv'), onBlocked: (u) => blocked.push(u) });
    const csv = g.exportDataAsCsv({ returnOnly: true } as never);
    expect(csv).toMatch(/Exported by analyst on \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC — Confidential/);
    user = 'intern';
    expect(g.exportDataAsCsv({ returnOnly: true } as never)).toBe('');
    expect(blocked).toEqual(['intern']);
    await audit.flush();
    expect(audit.records().filter((r) => r.action === 'export').map((r) => r.detail)).toEqual(['CSV export of 2 rows by analyst', 'BLOCKED csv export for intern']);
  });
});

describe('cell comments', () => {
  it('adds comments and data-issue flags, marks cells and resolves', () => {
    const g = make();
    const comments = createCellComments(g, { user: () => 'ops', prompt: () => 'Looks wrong' });
    comments.add('A', 'amount', 'Check with desk', 'issue');
    expect(host!.querySelector('.agr-cell-issue')).toBeTruthy();
    expect(comments.forCell('A', 'amount')[0]).toMatchObject({ kind: 'issue', author: 'ops', column: 'Amount' });
    comments.resolve(comments.list()[0].id);
    expect(host!.querySelector('.agr-cell-issue')).toBeNull();
    expect(() => comments.add('A', 'desk', '   ')).toThrow();
  });
});

describe('usage tracker', () => {
  it('records feature usage without any cell values', () => {
    const g = make();
    const events: Array<{ type: string; columns?: string[] }> = [];
    const t = createUsageTracker(g, { name: 'test', onEvent: (e) => events.push(e) });
    g.setSortModel([{ colId: 'amount', sort: 'desc' }]);
    g.setColumnFilterModel('desk', { filterType: 'set', values: ['FX'] });
    g.setCellValue(g.getRowNode('A')!, 'amount', 12345, 'edit');
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['sort', 'filter', 'edit']));
    expect(JSON.stringify(events)).not.toContain('12345');
    expect(JSON.stringify(events)).not.toContain('FX');
    expect(t.counts().sort).toBe(1);
  });
});
