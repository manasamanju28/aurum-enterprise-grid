import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef, Grid } from '@aurum-grid/core';
import { downloadText } from '@aurum-grid/core';
import {
  createAuditTrail, verifyAuditChain, takeSnapshot, highlightChanges, highlightAnomalies,
  createApprovalWorkflow, createCellComments, createExportPolicy, createScreenWatermark, createPrivacyScreen,
  type ApprovalWorkflow, type ChangeRequest, type CellComments, type CellComment,
  type AuditRecord, type AuditTrail, type ChangeHighlighter, type AnomalyHighlighter, type Anomaly, type Snapshot,
} from '@aurum-grid/enterprise';
import { PageHeader, Panel, GridView, Btn, StatusPill, Ctl, Icon, Menu, SearchField } from '../components';
import { useToast } from '../toast';
import { usePageMarkdown } from '../ai-context';
import { rng } from '../data';

interface Account { id: string; customer: string; email: string; iban: string; card: string; balance: number; lastTxn: number; risk: number; status: string; country: string }

const FIRST = ['Ada', 'Alan', 'Grace', 'Linus', 'Katherine', 'Tim', 'Margaret', 'Dennis', 'Barbara', 'Ken', 'Radia', 'Edsger'];
const LAST = ['Lovelace', 'Turing', 'Hopper', 'Torvalds', 'Johnson', 'Berners-Lee', 'Hamilton', 'Ritchie', 'Liskov', 'Thompson', 'Perlman', 'Dijkstra'];
const COUNTRIES = ['GB', 'DE', 'FR', 'NL', 'IE', 'ES'];
const STATUS = ['Active', 'Active', 'Active', 'Review', 'Dormant'];

/** Luhn-valid test card numbers on the 400000 test BIN — never real cards. */
function testCard(r: () => number): string {
  const d = [4, 0, 0, 0, 0, 0, ...Array.from({ length: 9 }, () => Math.floor(r() * 10))];
  const sum = d.reduceRight((acc, v, i) => { const pos = d.length - i; const x = pos % 2 === 1 ? v * 2 : v; return acc + (x > 9 ? x - 9 : x); }, 0);
  return [...d, (10 - (sum % 10)) % 10].join('').replace(/(.{4})/g, '$1 ').trim();
}
function makeAccounts(n = 400): Account[] {
  const r = rng(7);
  const cards = rng(99);
  return Array.from({ length: n }, (_, i) => {
    const f = FIRST[Math.floor(r() * FIRST.length)];
    const l = LAST[Math.floor(r() * LAST.length)];
    const c = COUNTRIES[Math.floor(r() * COUNTRIES.length)];
    const digits = Array.from({ length: 18 }, () => Math.floor(r() * 10)).join('');
    const typical = 200 + r() * 1800;
    // a handful of genuinely unusual transactions for the anomaly detector to find
    const lastTxn = i % 97 === 13 ? Math.round(typical * 60) : Math.round(typical * (0.6 + r() * 0.8));
    return {
      id: `AC-${String(10000 + i)}`, customer: `${f} ${l}`, email: `${f}.${l}`.toLowerCase().replace(/[^a-z.]/g, '') + `@mail${i % 7}.example`,
      iban: `${c}${String(10 + Math.floor(r() * 89))}${digits}`, card: testCard(cards), balance: Math.round((500 + r() * 90_000) * 100) / 100, lastTxn,
      risk: Math.round(r() * 100), status: STATUS[Math.floor(r() * STATUS.length)], country: c,
    };
  });
}

const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const ROLES = {
  viewer: { label: 'Analyst (maker)', user: 'j.smith' },
  compliance: { label: 'Compliance officer (checker)', user: 'c.officer' },
  auditor: { label: 'Auditor (read-only)', user: 'a.auditor' },
} as const;
type Role = keyof typeof ROLES;
/** Read by column definitions: auditors can't edit. */
let currentRole: Role = 'viewer';
const canEdit = () => currentRole !== 'auditor';
const MASKED = ['customer', 'email', 'iban', 'card'];

const columnDefs: ColDef<Account>[] = [
  { field: 'id', headerName: 'Account', width: 140, pinned: 'left', filter: 'text', checkboxSelection: true, headerCheckboxSelection: true },
  { field: 'customer', width: 170, mask: 'initials' },
  { field: 'email', width: 230, mask: 'email' },
  { field: 'iban', headerName: 'IBAN', width: 220, mask: 'last4' },
  { field: 'card', headerName: 'Card (test)', width: 190, mask: 'pan', headerTooltip: 'Card numbers show only the first 6 and last 4 digits (PCI DSS 3.4.1)' },
  { field: 'country', width: 118, filter: 'set' },
  { field: 'balance', type: 'numericColumn', width: 140, editable: canEdit, valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : String(p.value ?? '')) },
  { field: 'lastTxn', headerName: 'Last transaction', type: 'numericColumn', width: 160, editable: canEdit, valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : String(p.value ?? '')) },
  { field: 'risk', headerName: 'Risk score', type: 'numericColumn', width: 120, editable: canEdit, validator: (v) => (typeof v !== 'number' || v < 0 || v > 100 ? 'Risk score must be 0–100' : null) },
  { field: 'status', width: 120, editable: canEdit, filter: 'set', cellEditor: 'select', cellEditorParams: { values: ['Active', 'Review', 'Dormant', 'Frozen'] } },
];

const short = (h: string) => `${h.slice(0, 10)}…`;
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function GovernancePage() {
  const rows = useMemo(() => makeAccounts(), []);
  const [api, setApi] = useState<Grid<Account> | null>(null);
  const [role, setRole] = useState<Role>('viewer');
  const roleRef = useRef(role);
  roleRef.current = role;
  const audit = useRef<AuditTrail | null>(null);
  const [records, setRecords] = useState<AuditRecord[]>([]);
  const [verified, setVerified] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ cell: string; records: AuditRecord[] } | null>(null);
  const changes = useRef<ChangeHighlighter | null>(null);
  const snapOffs = useRef<Array<() => void>>([]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [diff, setDiff] = useState<{ cells: number; added: number; removed: number } | null>(null);
  const anomalies = useRef<AnomalyHighlighter | null>(null);
  const [found, setFound] = useState<Anomaly[] | null>(null);
  const [search, setSearch] = useState('');
  const toast = useToast();
  currentRole = role;
  // bulk update of selected accounts
  const [selected, setSelected] = useState(0);
  const [bulkCol, setBulkCol] = useState<'status' | 'risk'>('status');
  const [bulkValue, setBulkValue] = useState('Review');
  // four-eyes approvals
  const workflow = useRef<ApprovalWorkflow | null>(null);
  const [approvals, setApprovals] = useState(false);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [drafts, setDrafts] = useState(0);
  const [submitNote, setSubmitNote] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [wfError, setWfError] = useState<string | null>(null);
  // comments & issues
  const comments = useRef<CellComments | null>(null);
  const [notes, setNotes] = useState<CellComment[]>([]);
  const [ask, setAsk] = useState<{ column: string; rowId: string; kind: 'comment' | 'issue'; resolve: (v: string | null) => void } | null>(null);
  const [askText, setAskText] = useState('');

  // audit trail: records every edit with the signed-in user, chained with SHA-256
  useEffect(() => {
    if (!api) return;
    const trail = createAuditTrail(api, {
      user: () => ROLES[roleRef.current].user,
      onRecord: () => setRecords(trail.records().slice(-200).reverse()),
      onShowHistory: (recs, cell) => setHistory({ cell: `${cell.rowId} · ${api.getColumn(cell.colId)?.headerName ?? cell.colId}`, records: recs }),
    });
    audit.current = trail;
    return () => trail.dispose();
  }, [api]);

  // role-based reveal of masked columns
  useEffect(() => {
    api?.setColumnsUnmasked(MASKED, role === 'compliance');
    api?.refreshCells({ force: true });
  }, [api, role]);
  useEffect(() => api?.setQuickFilter(search), [api, search]);
  useEffect(() => api?.addEventListener('selectionChanged', () => setSelected(api.getSelectedNodes().length)), [api]);
  const applyBulk = () => {
    if (!api) return;
    // Goes through the column's parser, validator and editable rule; with "Require approval" on, the changes wait as drafts.
    const res = api.bulkUpdate({ colId: bulkCol, value: bulkValue });
    const extra = [res.unchanged && `${res.unchanged} already had that value`, res.skipped && `${res.skipped} not editable`, res.rejected.length && `${res.rejected.length} rejected: ${res.rejected[0].message}`].filter(Boolean).join(' · ');
    toast(`${res.updated} account${res.updated === 1 ? '' : 's'} ${approvals ? 'drafted for approval' : 'updated'}${extra ? ` (${extra})` : ''}.`, res.rejected.length ? 'error' : 'success');
  };

  // comments / data-issue flags (right-click a cell) and export controls
  useEffect(() => {
    if (!api) return;
    const c = createCellComments(api, {
      user: () => ROLES[roleRef.current].user,
      prompt: (ctx) => new Promise<string | null>((resolve) => { setAskText(''); setAsk({ column: ctx.column, rowId: ctx.rowId, kind: ctx.kind, resolve }); }),
      onChange: setNotes,
      onShow: (list, cell) => setHistory({ cell: `${cell.rowId} · comments`, records: list.map((n, i) => ({ seq: i + 1, at: n.at, user: n.author, action: 'comment', oldValue: n.kind === 'issue' ? 'Data issue' : 'Comment', newValue: n.text } as unknown as AuditRecord)) }),
    });
    comments.current = c;
    const policy = createExportPolicy(api, {
      user: () => ROLES[roleRef.current].user,
      allow: () => roleRef.current !== 'auditor',
      onBlocked: (_u, f) => toast(f === 'copy' ? 'Your role is not allowed to copy data. The attempt was recorded in the audit trail.' : 'Your role is not allowed to export data. The attempt was recorded in the audit trail.', 'error'),
    });
    return () => { c.dispose(); policy.dispose(); };
  }, [api, toast]);

  // optional on-screen controls (both off by default — the developer chooses)
  const [watermark, setWatermark] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  useEffect(() => {
    if (!api || !watermark) return;
    const w = createScreenWatermark(api, { text: () => `${ROLES[roleRef.current].user} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, refreshMs: 30_000 });
    return () => w.dispose();
  }, [api, watermark, role]);
  useEffect(() => {
    if (!api || !privacy) return;
    const ps = createPrivacyScreen(api, { idleMs: 20_000, lockWhenHidden: true, message: 'Data hidden after 20 seconds without activity (demo setting — banks typically use 15 minutes).' });
    return () => ps.dispose();
  }, [api, privacy]);

  useEffect(() => {
    if (!api) return;
    if (!approvals) {
      if (workflow.current) {
        api.cancelPendingEdits();
        workflow.current.dispose();
        workflow.current = null;
        api.setGridOption('batchEditing', false);
      }
      setDrafts(0);
      return;
    }
    const wf = createApprovalWorkflow(api, {
      user: () => ROLES[roleRef.current].user,
      canApprove: (u) => u === ROLES.compliance.user,
      onChange: (r) => { setRequests(r); setDrafts(api.getPendingEdits().length); },
    });
    workflow.current = wf;
    setDrafts(api.getPendingEdits().length);
  }, [api, approvals]);
  const runWf = (fn: () => void) => {
    setWfError(null);
    try { fn(); } catch (e) { setWfError((e as Error).message); }
  };
  const openReq = requests.find((r) => r.status === 'pending') ?? null;

  const verify = useCallback(async () => {
    const t = audit.current;
    if (!t) return;
    const res = await t.verify();
    setVerified(res.ok ? { ok: true, text: `Intact · ${res.checked} records verified` } : { ok: false, text: `Tampered at record #${res.brokenAt}` });
  }, []);
  const tamperTest = useCallback(async () => {
    const t = audit.current;
    if (!t || !t.records().length) return;
    const copy = JSON.parse(t.toJson()) as AuditRecord[];
    copy[0] = { ...copy[0], newValue: '0' };
    const res = await verifyAuditChain(copy);
    setVerified({ ok: res.ok, text: res.ok ? 'Unexpected: tampering not detected' : `Tamper test: altering record #${res.brokenAt} was detected` });
  }, []);

  const toggleSnapshot = () => {
    if (!api) return;
    if (changes.current) {
      changes.current.dispose();
      changes.current = null;
      snapOffs.current.forEach((f) => f());
      snapOffs.current = [];
      setSnapshot(null);
      setDiff(null);
      return;
    }
    const s = takeSnapshot(api, ['customer', 'balance', 'lastTxn', 'risk', 'status']);
    setSnapshot(s);
    const hl = highlightChanges(api, s);
    changes.current = hl;
    const upd = () => { const d = hl.diff(); setDiff({ cells: d.changedCells, added: d.added.length, removed: d.removed.length }); };
    upd();
    snapOffs.current = [api.addEventListener('cellValueChanged' as never, upd), api.addEventListener('rowDataUpdated' as never, upd)];
  };
  const simulate = () => {
    if (!api) return;
    const r = rng(Date.now() % 9999);
    const leaves = api.getRowData();
    for (let i = 0; i < 6; i++) {
      const acc = leaves[Math.floor(r() * leaves.length)];
      const node = api.getRowNode(acc.id);
      if (node) api.setCellValue(node, i % 2 ? 'balance' : 'risk', i % 2 ? Math.round(acc.balance * (0.8 + r() * 0.4)) : Math.round(r() * 100), 'feed');
    }
    const n = api.getRowData().length;
    api.applyTransaction({ add: [{ ...makeAccounts(1)[0], id: `AC-N${n}`, status: 'Review' }] });
    changes.current?.refresh();
  };
  const toggleAnomalies = () => {
    if (!api) return;
    if (anomalies.current) {
      anomalies.current.dispose();
      anomalies.current = null;
      setFound(null);
      return;
    }
    anomalies.current = highlightAnomalies(api, { columns: ['balance', 'lastTxn'] });
    setFound(anomalies.current.anomalies());
  };
  const goTo = (a: Anomaly) => {
    if (!api) return;
    let idx = -1;
    api.forEachNodeAfterFilterAndSort((n, i) => { if (n.id === a.rowId) idx = i; });
    if (idx >= 0) {
      api.ensureIndexVisible(idx, 'middle');
      api.setFocusedCell(idx, a.colId);
    }
  };

  usePageMarkdown(() => `Governance demo: ${rows.length} customer accounts. Role: ${ROLES[role].label}. Masked columns: ${role === 'compliance' ? 'none (revealed)' : MASKED.join(', ')}. Audit records: ${records.length}. Anomalies flagged: ${found?.length ?? 'not scanned'}.`);

  return (
    <div className="stack">
      <PageHeader title="Governance & compliance" actions={<StatusPill tone={role === 'compliance' ? 'warn' : 'ok'}>{role === 'compliance' ? 'PII revealed for this role' : 'PII masked'}</StatusPill>}>
        Built for banks and regulated teams: data masking, a tamper-evident audit trail, change tracking and AI anomaly detection.
      </PageHeader>

      <Panel id="gov-grid" flush title="Customer accounts" count={`${rows.length} accounts`}
        description="Names, emails and IBANs are masked for analysts. Edit a balance, risk score or status — every change is audited. Right-click a cell for its history."
        actions={
          <>
            <SearchField label="Search accounts" placeholder="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} width={210} />
            <span className="vsep" aria-hidden="true" />
            <Ctl label="Signed in as">{(id) => (
              <select id={id} className="control" value={role} onChange={(e) => setRole(e.target.value as Role)} data-testid="gov-role">
                {(Object.keys(ROLES) as Role[]).map((k) => <option key={k} value={k}>{ROLES[k].label}</option>)}
              </select>
            )}</Ctl>
            <span className="vsep" aria-hidden="true" />
            <Btn onClick={toggleSnapshot} aria-pressed={!!snapshot} className={snapshot ? 'btn-toggle is-on' : ''} data-testid="gov-snapshot"><Icon name="diff" />{snapshot ? 'Stop comparing' : 'Track changes'}</Btn>
            <Btn onClick={toggleAnomalies} aria-pressed={!!found} className={found ? 'btn-toggle is-on' : ''} data-testid="gov-anomalies"><Icon name="sparkle" />{found ? 'Hide anomalies' : 'Find anomalies'}</Btn>
            <Menu label="Controls" icon="shield" testId="gov-controls" entries={[
              { kind: 'head', label: 'On-screen protection' },
              { label: 'Watermark with my name and time', checked: watermark, onSelect: () => setWatermark(!watermark), testId: 'gov-watermark' },
              { label: 'Hide data when idle (20 s demo)', checked: privacy, onSelect: () => setPrivacy(!privacy), testId: 'gov-privacy' },
            ]} />
            <Menu label="Export" icon="download" entries={[
              { label: 'Excel (masked as shown)', icon: 'download', onSelect: () => (api as unknown as { exportDataAsExcel?: (p: object) => void })?.exportDataAsExcel?.({ fileName: 'accounts.xlsx', sheetName: 'Accounts' }) },
              { label: 'CSV (masked as shown)', icon: 'download', onSelect: () => api?.exportDataAsCsv({ fileName: 'accounts.csv' }) },
            ]} />
          </>
        }>
        {(snapshot || found) && (
          <div className="gov-banner" role="status">
            {snapshot && diff && (
              <span><Icon name="diff" /> Since {time(snapshot.takenAt)}: <strong>{diff.cells}</strong> changed cells · <strong>{diff.added}</strong> new · <strong>{diff.removed}</strong> removed
                <Btn className="btn-sm" variant="ghost" onClick={simulate} data-testid="gov-simulate">Simulate a feed update</Btn>
                <Btn className="btn-sm" variant="ghost" onClick={() => changes.current?.rebase()}>Accept changes</Btn>
              </span>
            )}
            {found && <span><Icon name="sparkle" /> <strong>{found.length}</strong> unusual values flagged in red</span>}
          </div>
        )}
        <div className="bulk-bar" role="group" aria-label="Bulk update" data-testid="gov-bulk">
          <strong className="bulk-count">{selected ? `${selected} selected` : 'Tick accounts to update them together'}</strong>
          <Ctl label="Set">{(id) => (
            <select id={id} className="control" value={bulkCol} disabled={!selected || role === 'auditor'} onChange={(e) => { const c = e.target.value as 'status' | 'risk'; setBulkCol(c); setBulkValue(c === 'status' ? 'Review' : '50'); }}>
              <option value="status">Status</option>
              <option value="risk">Risk score</option>
            </select>
          )}</Ctl>
          <Ctl label="To">{(id) => bulkCol === 'status' ? (
            <select id={id} className="control" value={bulkValue} disabled={!selected || role === 'auditor'} onChange={(e) => setBulkValue(e.target.value)} data-testid="gov-bulk-value">
              {['Active', 'Review', 'Dormant', 'Frozen'].map((v) => <option key={v}>{v}</option>)}
            </select>
          ) : (
            <input id={id} className="control" type="number" min={0} max={100} style={{ width: 90 }} value={bulkValue} disabled={!selected || role === 'auditor'} onChange={(e) => setBulkValue(e.target.value)} data-testid="gov-bulk-value" />
          )}</Ctl>
          <Btn variant="primary" disabled={!selected || role === 'auditor'} onClick={applyBulk} data-testid="gov-bulk-apply">
            {approvals ? 'Draft for approval' : selected ? `Apply to ${selected} account${selected === 1 ? '' : 's'}` : 'Apply'}
          </Btn>
          {selected > 0 && <Btn variant="ghost" onClick={() => api?.deselectAll()}>Clear selection</Btn>}
        </div>
        <div className="grid-frame" style={{ height: 520 }}>
          <GridView<Account> height="100%" onReady={setApi} rowData={rows} columnDefs={columnDefs} getRowId={({ data }) => data.id}
            rowSelection="multiple" suppressRowClickSelection
            defaultColDef={{ sortable: true, resizable: true }} statusBar undoRedoCellEditing ariaLabel="Customer accounts" />
        </div>
      </Panel>

      <div className="cols-2">
        <Panel id="gov-approvals" title={<><Icon name="check" />Four-eyes approval</>}
          description="Edits wait as highlighted drafts until a second person — the compliance officer — approves them. Nobody can approve their own change."
          actions={<Btn onClick={() => setApprovals(!approvals)} aria-pressed={approvals} className={approvals ? 'btn-toggle is-on' : ''} data-testid="gov-approvals">{approvals ? 'Approval required: On' : 'Require approval'}</Btn>}>
          {!approvals ? (
            <div className="empty-state"><strong>Edits apply immediately.</strong><span>Turn on "Require approval" to route every change through a checker, as most banks require for static and reference data.</span></div>
          ) : (
            <div className="stack" style={{ gap: 12 }}>
              {!openReq && (
                <div className="wf-step">
                  <span className="wf-num">1</span>
                  <div className="grow">
                    <strong>Make changes, then submit</strong>
                    <p className="hint-line">{drafts ? `${drafts} draft change${drafts === 1 ? '' : 's'} highlighted in the grid.` : 'Double-click a balance, risk score or status to make a draft change.'}</p>
                    <div className="toolbar" style={{ marginTop: 8 }}>
                      <input className="control grow" placeholder="Reason for the change (optional)" value={submitNote} onChange={(e) => setSubmitNote(e.target.value)} maxLength={200} aria-label="Reason for the change" />
                      <Btn variant="primary" disabled={!drafts} onClick={() => runWf(() => { workflow.current?.submit(submitNote); setSubmitNote(''); })} data-testid="gov-submit">Submit for approval</Btn>
                      <Btn variant="ghost" disabled={!drafts} onClick={() => api?.cancelPendingEdits()}>Discard drafts</Btn>
                    </div>
                  </div>
                </div>
              )}
              {openReq && (
                <div className="wf-request" data-testid="gov-request">
                  <div className="wf-request-head"><strong>{openReq.id}</strong><span className="pill pill-warn"><span className="pill-dot" />Waiting for approval</span></div>
                  <p className="hint-line">Submitted by <strong>{openReq.maker}</strong> at {time(openReq.submittedAt)}{openReq.comment ? ` — “${openReq.comment}”` : ''}</p>
                  <ul className="wf-changes">{openReq.changes.map((c) => <li key={`${c.rowId}-${c.colId}`}><span>{c.rowId} · {c.column}</span><span><s>{c.from}</s> → <strong>{c.to}</strong></span></li>)}</ul>
                  <div className="toolbar">
                    <input className="control grow" placeholder="Reason (required to reject)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} maxLength={200} aria-label="Reason for rejecting" />
                    <Btn variant="ghost" onClick={() => runWf(() => { workflow.current?.reject(openReq.id, rejectReason); setRejectReason(''); })} data-testid="gov-reject">Reject</Btn>
                    <Btn variant="primary" onClick={() => runWf(() => workflow.current?.approve(openReq.id))} data-testid="gov-approve"><Icon name="check" />Approve</Btn>
                  </div>
                  {role !== 'compliance' && <p className="hint-line">Switch “Signed in as” to Compliance officer to approve.</p>}
                </div>
              )}
              {wfError && <p className="field-error" role="alert" data-testid="gov-wf-error">{wfError}</p>}
              {requests.filter((r) => r.status !== 'pending').slice(0, 3).map((r) => (
                <p key={r.id} className="hint-line"><Icon name={r.status === 'approved' ? 'check' : 'x'} /> {r.id}: {r.changes.length} change(s) by {r.maker} — <strong>{r.status}</strong> by {r.checker}{r.reason ? ` (“${r.reason}”)` : ''}</p>
              ))}
            </div>
          )}
        </Panel>

        <Panel id="gov-notes" title={<><Icon name="note" />Comments & data issues</>} count={notes.filter((n) => !n.resolved).length || undefined}
          description="Right-click any cell to add a comment or flag a data issue. Blue corner = comment, red = open issue.">
          {notes.length === 0 ? (
            <div className="empty-state"><strong>No comments yet.</strong><span>Right-click a cell → “Flag data issue…” to report a wrong value to the data owner.</span></div>
          ) : (
            <ul className="note-list">
              {notes.slice().reverse().slice(0, 8).map((n) => (
                <li key={n.id} className={n.resolved ? 'is-resolved' : ''}>
                  <span className={`note-kind ${n.kind}`}>{n.kind === 'issue' ? 'Issue' : 'Comment'}</span>
                  <div className="grow">
                    <strong>{n.rowId} · {n.column}</strong> <span className="hint-line" style={{ display: 'inline' }}>by {n.author}, {time(n.at)}</span>
                    <p>{n.text}</p>
                    {n.resolved && <span className="hint-line">Resolved by {n.resolved.by}</span>}
                  </div>
                  {!n.resolved && <Btn className="btn-sm" variant="ghost" onClick={() => comments.current?.resolve(n.id)}>Resolve</Btn>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="cols-2">
        <Panel id="gov-audit" title={<><Icon name="history" />Audit trail</>} count={records.length}
          description="Every change with who, when and old → new. Each record is chained to the previous one with SHA-256, so any later edit to the log is detectable."
          actions={
            <>
              <Btn onClick={() => void verify()} data-testid="gov-verify"><Icon name="shield" />Verify integrity</Btn>
              <Menu label="More" entries={[
                { label: 'Run a tamper test', onSelect: () => void tamperTest() },
                { kind: 'sep' },
                { label: 'Download JSON (for archive)', icon: 'download', onSelect: () => audit.current && downloadText('audit-trail.json', audit.current.toJson(), 'application/json') },
                { label: 'Download CSV', icon: 'download', onSelect: () => audit.current && downloadText('audit-trail.csv', audit.current.toCsv(), 'text/csv') },
              ]} />
            </>
          }>
          {verified && <p className={`ask-result ${verified.ok ? '' : 'is-error'}`} role="status" data-testid="gov-verified"><Icon name={verified.ok ? 'check' : 'x'} /> {verified.text}</p>}
          {records.length === 0 ? (
            <div className="empty-state"><strong>No changes yet.</strong><span>Double-click a balance, risk score or status in the grid and change it.</span></div>
          ) : (
            <div className="table-wrap" tabIndex={0} aria-label="Audit records">
              <table className="audit-table">
                <thead><tr><th>#</th><th>Time</th><th>User</th><th>Cell</th><th>Change</th><th>Hash</th></tr></thead>
                <tbody>
                  {records.slice(0, 50).map((r) => (
                    <tr key={r.seq}>
                      <td>{r.seq}</td><td>{time(r.at)}</td><td>{r.user}</td>
                      <td>{r.rowId ? `${r.rowId} · ${r.column}` : r.action}</td>
                      <td>{r.action === 'edit' || r.action === 'undo' || r.action === 'redo' ? <><s>{r.oldValue}</s> → <strong>{r.newValue}</strong>{r.action !== 'edit' && <em> ({r.action})</em>}</> : r.detail}</td>
                      <td><code title={r.hash}>{short(r.hash)}</code></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel id="gov-anoms" title={<><Icon name="sparkle" />Anomalies</>} count={found?.length}
          description="Robust statistics (median absolute deviation) flag values far outside the normal range — no data leaves the browser.">
          {!found ? (
            <div className="empty-state"><strong>Not scanned yet.</strong><span>Click "Find anomalies" to scan balances and transactions.</span>
              <Btn variant="primary" onClick={toggleAnomalies}><Icon name="sparkle" />Find anomalies</Btn></div>
          ) : found.length === 0 ? <p className="hint-line">Nothing unusual found.</p> : (
            <ul className="anomaly-list">
              {found.slice(0, 12).map((a) => (
                <li key={`${a.rowId}-${a.colId}`}>
                  <button type="button" className="anomaly-item" onClick={() => goTo(a)}>
                    <span className={`anomaly-score ${a.direction}`}>{a.score}×</span>
                    <span><strong>{a.rowId}</strong> — {a.reason}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {ask && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ask-t">
            <div className="panel-head">
              <div className="panel-head-text"><h2 id="ask-t"><Icon name="note" />{ask.kind === 'issue' ? 'Flag a data issue' : 'Add a comment'}</h2><p className="panel-desc">{ask.rowId} · {ask.column}</p></div>
            </div>
            <form className="fb-body" onSubmit={(e) => { e.preventDefault(); ask.resolve(askText.trim() || null); setAsk(null); }}>
              <textarea className="control" rows={3} autoFocus maxLength={1000} value={askText} onChange={(e) => setAskText(e.target.value)} aria-label="Comment text" data-testid="gov-comment-text"
                placeholder={ask.kind === 'issue' ? 'What looks wrong? e.g. “Balance doesn’t match the ledger”' : 'Your comment'} />
              <div className="form-actions">
                <Btn type="submit" variant="primary" disabled={!askText.trim()} data-testid="gov-comment-save">Save</Btn>
                <Btn variant="ghost" onClick={() => { ask.resolve(null); setAsk(null); }}>Cancel</Btn>
              </div>
            </form>
          </div>
        </div>
      )}

      {history && (
        <div className="modal-backdrop" role="presentation" onClick={() => setHistory(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="hist-t" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setHistory(null)}>
            <div className="panel-head">
              <div className="panel-head-text"><h2 id="hist-t"><Icon name="history" />Cell history</h2><p className="panel-desc">{history.cell}</p></div>
              <button type="button" className="icon-btn" aria-label="Close" autoFocus onClick={() => setHistory(null)}>×</button>
            </div>
            {history.records.length === 0 ? <p className="hint-line" style={{ padding: '0 18px 18px' }}>This cell hasn't been changed in this session.</p> : (
              <ol className="history-list">
                {history.records.map((r) => <li key={r.seq}><span>{time(r.at)} · {r.user}</span><span><s>{r.oldValue}</s> → <strong>{r.newValue}</strong></span></li>)}
              </ol>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
