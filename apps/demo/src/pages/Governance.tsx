import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef, Grid } from '@aurum-grid/core';
import { downloadText } from '@aurum-grid/core';
import {
  createAuditTrail, verifyAuditChain, takeSnapshot, highlightChanges, highlightAnomalies,
  type AuditRecord, type AuditTrail, type ChangeHighlighter, type AnomalyHighlighter, type Anomaly, type Snapshot,
} from '@aurum-grid/enterprise';
import { PageHeader, Panel, GridView, Btn, StatusPill, Ctl, Icon, Menu, SearchField } from '../components';
import { usePageMarkdown } from '../ai-context';
import { rng } from '../data';

interface Account { id: string; customer: string; email: string; iban: string; balance: number; lastTxn: number; risk: number; status: string; country: string }

const FIRST = ['Ada', 'Alan', 'Grace', 'Linus', 'Katherine', 'Tim', 'Margaret', 'Dennis', 'Barbara', 'Ken', 'Radia', 'Edsger'];
const LAST = ['Lovelace', 'Turing', 'Hopper', 'Torvalds', 'Johnson', 'Berners-Lee', 'Hamilton', 'Ritchie', 'Liskov', 'Thompson', 'Perlman', 'Dijkstra'];
const COUNTRIES = ['GB', 'DE', 'FR', 'NL', 'IE', 'ES'];
const STATUS = ['Active', 'Active', 'Active', 'Review', 'Dormant'];

function makeAccounts(n = 400): Account[] {
  const r = rng(7);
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
      iban: `${c}${String(10 + Math.floor(r() * 89))}${digits}`, balance: Math.round((500 + r() * 90_000) * 100) / 100, lastTxn,
      risk: Math.round(r() * 100), status: STATUS[Math.floor(r() * STATUS.length)], country: c,
    };
  });
}

const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
const ROLES = { viewer: { label: 'Analyst (viewer)', user: 'j.smith' }, compliance: { label: 'Compliance officer', user: 'c.officer' } } as const;
type Role = keyof typeof ROLES;
const MASKED = ['customer', 'email', 'iban'];

const columnDefs: ColDef<Account>[] = [
  { field: 'id', headerName: 'Account', width: 120, pinned: 'left', filter: 'text' },
  { field: 'customer', width: 170, mask: 'initials' },
  { field: 'email', width: 230, mask: 'email' },
  { field: 'iban', headerName: 'IBAN', width: 220, mask: 'last4' },
  { field: 'country', width: 118, filter: 'set' },
  { field: 'balance', type: 'numericColumn', width: 140, editable: true, valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : String(p.value ?? '')) },
  { field: 'lastTxn', headerName: 'Last transaction', type: 'numericColumn', width: 160, editable: true, valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : String(p.value ?? '')) },
  { field: 'risk', headerName: 'Risk score', type: 'numericColumn', width: 120, editable: true },
  { field: 'status', width: 120, editable: true, filter: 'set', cellEditor: 'select', cellEditorParams: { values: ['Active', 'Review', 'Dormant', 'Frozen'] } },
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
  }, [api, role]);
  useEffect(() => api?.setQuickFilter(search), [api, search]);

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
        <div className="grid-frame" style={{ height: 520 }}>
          <GridView<Account> height="100%" onReady={setApi} rowData={rows} columnDefs={columnDefs} getRowId={({ data }) => data.id}
            defaultColDef={{ sortable: true, resizable: true }} statusBar undoRedoCellEditing ariaLabel="Customer accounts" />
        </div>
      </Panel>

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
