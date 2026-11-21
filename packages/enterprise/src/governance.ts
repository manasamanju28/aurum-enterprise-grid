/**
 * Governance features for regulated teams — not available in other data grids:
 *  · createAuditTrail   tamper-evident (SHA-256 hash-chained) log of every change, with user and cell history
 *  · takeSnapshot / compareSnapshots / highlightChanges   "what changed since…" with cell-level highlights
 *  · detectAnomalies / highlightAnomalies   statistical outlier flags with a plain-English reason
 */
import { safeJson, isoDate, toCsv, type Grid, type AuditEntry, type RowNode, type Column } from '@aurum-grid/core';

/* ======================================================================
 * Tamper-evident audit trail
 * ==================================================================== */

export interface AuditRecord {
  seq: number;
  /** ISO-8601 UTC timestamp. */
  at: string;
  user: string;
  action: AuditEntry['action'];
  rowId?: string;
  colId?: string;
  column?: string;
  oldValue?: string;
  newValue?: string;
  detail?: string;
  /** True when the column is masked: values are recorded masked, never in clear. */
  masked?: boolean;
  prevHash: string;
  hash: string;
}

export interface AuditTrailOptions {
  /** Who is editing (from your auth/session). Called for every entry. */
  user: () => string;
  /** Keep at most this many records in memory (oldest dropped; the chain stays verifiable). Default 10,000. */
  maxRecords?: number;
  /** Ship each record to your backend / SIEM as it is sealed. */
  onRecord?: (r: AuditRecord) => void;
  /** Add a subtle marker to cells that have history. Default true. */
  markEditedCells?: boolean;
  /** Called by the "Cell history…" context-menu item. */
  onShowHistory?: (records: AuditRecord[], cell: { rowId: string; colId: string }) => void;
}

export interface AuditTrail {
  records(): AuditRecord[];
  historyFor(rowId: string, colId?: string): AuditRecord[];
  /** Recomputes every hash. `ok: false` with the first broken sequence number if anything was altered. */
  verify(records?: AuditRecord[]): Promise<{ ok: boolean; brokenAt: number | null; checked: number }>;
  toJson(): string;
  toCsv(): string;
  /** Resolves when all pending records have been sealed. */
  flush(): Promise<void>;
  dispose(): void;
}

const GENESIS = '0'.repeat(64);
const MAX_VALUE = 500;

function stringify(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (v === null) return '';
  if (v instanceof Date) return isoDate(v);
  const s = typeof v === 'object' ? safeJson(v) : String(v);
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s;
}

/** Canonical, field-ordered JSON of everything except the hash itself. */
function canonical(r: Omit<AuditRecord, 'hash'>): string {
  const keys: Array<keyof AuditRecord> = ['seq', 'at', 'user', 'action', 'rowId', 'colId', 'column', 'oldValue', 'newValue', 'detail', 'masked', 'prevHash'];
  return safeJson(keys.map((k) => [k, (r as Record<string, unknown>)[k] ?? null]));
}

export async function sha256Hex(text: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('Web Crypto (crypto.subtle) is required for the audit trail — serve the app over https.');
  const buf = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Verify any exported chain (e.g. a JSON file from your archive). */
export async function verifyAuditChain(records: AuditRecord[]): Promise<{ ok: boolean; brokenAt: number | null; checked: number }> {
  let prev = records[0]?.prevHash ?? GENESIS;
  for (const r of records) {
    const { hash, ...rest } = r;
    if (r.prevHash !== prev || (await sha256Hex(canonical(rest))) !== hash) return { ok: false, brokenAt: r.seq, checked: records.length };
    prev = hash;
  }
  return { ok: true, brokenAt: null, checked: records.length };
}

export function createAuditTrail<T>(grid: Grid<T>, opts: AuditTrailOptions): AuditTrail {
  const max = opts.maxRecords ?? 10_000;
  const list: AuditRecord[] = [];
  const withHistory = new Set<string>();
  let seq = 0;
  let lastHash = GENESIS;
  let chain: Promise<void> = Promise.resolve();

  const onEntry = (e: AuditEntry) => {
    const col = e.colId ? grid.getColumn(e.colId) : undefined;
    const masked = !!col?.masked;
    const node = e.rowId ? grid.getRowNode(e.rowId) : undefined;
    // Masked columns are recorded masked so the log never holds PII in clear.
    const show = (v: unknown) => (masked && col?.colDef.mask ? maskValue(grid, col, node, v) : stringify(v));
    let user = 'unknown';
    try {
      user = String(opts.user() || 'unknown').slice(0, 200);
    } catch {
      /* keep 'unknown' */
    }
    const base = {
      seq: ++seq, at: new Date(e.at).toISOString(), user, action: e.action,
      rowId: e.rowId, colId: e.colId, column: col?.headerName, oldValue: show(e.oldValue), newValue: show(e.newValue), detail: e.detail,
      masked: masked || undefined,
    };
    if (e.rowId && e.colId) {
      withHistory.add(`${e.rowId}\u0001${e.colId}`);
      if (opts.markEditedCells !== false && node) grid.refreshCells({ rowNodes: [node], columns: [e.colId], force: true });
    }
    chain = chain.then(async () => {
      const rec = { ...base, prevHash: lastHash } as Omit<AuditRecord, 'hash'>;
      const hash = await sha256Hex(canonical(rec));
      const sealed = { ...rec, hash } as AuditRecord;
      lastHash = hash;
      list.push(sealed);
      if (list.length > max) list.splice(0, list.length - max);
      opts.onRecord?.(sealed);
    });
  };

  const cellClass = (node: RowNode<T>, col: Column<T>) =>
    opts.markEditedCells !== false && node.id && withHistory.has(`${node.id}\u0001${col.colId}`) ? 'agr-cell-has-history' : null;
  const menu = (p: { node?: RowNode<T> | null; column?: Column<T> | null }) => {
    if (!opts.onShowHistory || !p.node?.id || !p.column) return [];
    const rowId = p.node.id;
    const colId = p.column.colId;
    const n = list.filter((r) => r.rowId === rowId && r.colId === colId).length;
    return [{ name: n ? `Cell history (${n})…` : 'Cell history…', icon: 'history', action: () => opts.onShowHistory?.(list.filter((r) => r.rowId === rowId && r.colId === colId), { rowId, colId }) }];
  };
  grid.hooks.audit.add(onEntry);
  grid.hooks.cellClass.add(cellClass);
  grid.hooks.contextMenuItems.add(menu as never);

  return {
    records: () => list.slice(),
    historyFor: (rowId, colId) => list.filter((r) => r.rowId === rowId && (!colId || r.colId === colId)),
    verify: async (records) => {
      await chain;
      return verifyAuditChain(records ?? list);
    },
    toJson: () => JSON.stringify(list, null, 2),
    toCsv: () => toCsv([
      ['seq', 'at', 'user', 'action', 'rowId', 'column', 'oldValue', 'newValue', 'detail', 'hash'],
      ...list.map((r) => [String(r.seq), r.at, r.user, r.action, r.rowId ?? '', r.column ?? r.colId ?? '', r.oldValue ?? '', r.newValue ?? '', r.detail ?? '', r.hash]),
    ]),
    flush: () => chain,
    dispose: () => {
      grid.hooks.audit.delete(onEntry);
      grid.hooks.cellClass.delete(cellClass);
      grid.hooks.contextMenuItems.delete(menu as never);
    },
  };
}

function maskValue<T>(grid: Grid<T>, col: Column<T>, node: RowNode<T> | undefined, v: unknown): string {
  // Reuse the grid's own masking so the log matches what users see.
  if (v == null || v === '') return '';
  const fake = { ...(node ?? {}), data: { ...((node?.data as object) ?? {}) } } as RowNode<T>;
  if (col.colDef.field) (fake.data as Record<string, unknown>)[col.colDef.field] = v;
  try {
    return grid.formattedOf(col, fake);
  } catch {
    return '••••••';
  }
}

/* ======================================================================
 * Snapshot compare
 * ==================================================================== */

export interface Snapshot {
  takenAt: string;
  columns: string[];
  rows: Map<string, Record<string, unknown>>;
}

export interface SnapshotDiff {
  added: string[];
  removed: string[];
  changed: Map<string, Map<string, { from: unknown; to: unknown }>>;
  changedCells: number;
}

/** Captures every leaf row's values (by row id) for the given columns (default: all data columns). */
export function takeSnapshot<T>(grid: Grid<T>, columns?: string[]): Snapshot {
  const cols = columns ?? grid.getColumns().filter((c) => !c.isAutoGroup).map((c) => c.colId);
  const rows = new Map<string, Record<string, unknown>>();
  grid.forEachLeafNode((n) => {
    if (!n.id || !n.data) return;
    const o: Record<string, unknown> = {};
    for (const id of cols) {
      const v = grid.getCellValue(n, id);
      o[id] = v instanceof Date ? v.getTime() : v;
    }
    rows.set(n.id, o);
  });
  return { takenAt: new Date().toISOString(), columns: cols, rows };
}

const same = (a: unknown, b: unknown) => a === b || (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) || (a != null && b != null && typeof a === 'object' && JSON.stringify(a) === JSON.stringify(b));

export function compareSnapshots(before: Snapshot, after: Snapshot): SnapshotDiff {
  const added: string[] = [];
  const removed: string[] = [];
  const changed = new Map<string, Map<string, { from: unknown; to: unknown }>>();
  let changedCells = 0;
  for (const [id, row] of after.rows) {
    const old = before.rows.get(id);
    if (!old) {
      added.push(id);
      continue;
    }
    for (const c of after.columns) {
      if (!before.columns.includes(c) || same(old[c], row[c])) continue;
      let m = changed.get(id);
      if (!m) changed.set(id, (m = new Map()));
      m.set(c, { from: old[c], to: row[c] });
      changedCells++;
    }
  }
  for (const id of before.rows.keys()) if (!after.rows.has(id)) removed.push(id);
  return { added, removed, changed, changedCells };
}

export interface ChangeHighlighter {
  diff(): SnapshotDiff;
  /** Re-read the grid and update highlights (call after data changes). */
  refresh(): SnapshotDiff;
  /** Make "now" the new baseline. */
  rebase(): void;
  dispose(): void;
}

/** Highlights cells changed and rows added since `baseline`, with a status-bar summary. */
export function highlightChanges<T>(grid: Grid<T>, baseline: Snapshot): ChangeHighlighter {
  let base = baseline;
  let d = compareSnapshots(base, takeSnapshot(grid, base.columns));
  let added = new Set(d.added);
  const cellClass = (node: RowNode<T>, col: Column<T>) => {
    if (!node.id) return null;
    if (added.has(node.id)) return 'agr-cell-diff-added';
    return d.changed.get(node.id)?.has(col.colId) ? 'agr-cell-diff-changed' : null;
  };
  const status = () => [{ label: 'Changes', value: `${d.changedCells} cells · ${d.added.length} new · ${d.removed.length} removed` }];
  const refresh = () => {
    d = compareSnapshots(base, takeSnapshot(grid, base.columns));
    added = new Set(d.added);
    grid.refreshCells({ force: true });
    return d;
  };
  const off = grid.addEventListener('cellValueChanged' as never, () => refresh());
  const off2 = grid.addEventListener('rowDataUpdated' as never, () => refresh());
  grid.hooks.cellClass.add(cellClass);
  grid.hooks.statusBarItems.add(status);
  grid.refreshCells({ force: true });
  return {
    diff: () => d,
    refresh,
    rebase: () => {
      base = takeSnapshot(grid, base.columns);
      refresh();
    },
    dispose: () => {
      off();
      off2();
      grid.hooks.cellClass.delete(cellClass);
      grid.hooks.statusBarItems.delete(status);
      grid.refreshCells({ force: true });
    },
  };
}

/* ======================================================================
 * Anomaly detection
 * ==================================================================== */

export interface Anomaly {
  rowId: string;
  colId: string;
  value: number;
  score: number;
  direction: 'high' | 'low';
  reason: string;
}

/**
 * Robust outlier detection per numeric column using the median absolute deviation (MAD):
 * a value is flagged when |x − median| / (1.4826 · MAD) exceeds `threshold` (default 3.5).
 * Robust to the outliers themselves, unlike mean/stdev.
 */
export function detectAnomalies<T>(grid: Grid<T>, opts: { columns?: string[]; threshold?: number; maxPerColumn?: number } = {}): Anomaly[] {
  const threshold = opts.threshold ?? 3.5;
  const cols = (opts.columns ?? grid.getColumns().filter((c) => c.isNumeric && !c.isAutoGroup).map((c) => c.colId))
    .map((id) => grid.getColumn(id)).filter((c): c is Column<T> => !!c && !c.masked);
  const nodes: RowNode<T>[] = [];
  grid.forEachLeafNode((n) => {
    if (n.id && n.data) nodes.push(n);
  });
  const out: Anomaly[] = [];
  for (const col of cols) {
    const vals = nodes.map((n) => ({ n, v: Number(grid.getCellValue(n, col.colId)) })).filter((x) => Number.isFinite(x.v));
    if (vals.length < 8) continue;
    const sorted = vals.map((x) => x.v).sort((a, b) => a - b);
    const median = quantile(sorted, 0.5);
    const mad = quantile(sorted.map((v) => Math.abs(v - median)).sort((a, b) => a - b), 0.5);
    const scale = mad > 0 ? 1.4826 * mad : meanAbsDev(sorted, median) * 1.253314;
    if (!(scale > 0)) continue;
    const flagged = vals
      .map(({ n, v }) => ({ n, v, z: (v - median) / scale }))
      .filter((x) => Math.abs(x.z) > threshold)
      .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
      .slice(0, opts.maxPerColumn ?? 50);
    for (const f of flagged) {
      const times = Math.abs(f.v - median) / scale;
      out.push({
        rowId: f.n.id!, colId: col.colId, value: f.v, score: Math.round(Math.abs(f.z) * 10) / 10, direction: f.z > 0 ? 'high' : 'low',
        reason: `${col.headerName} ${fmt(f.v)} is unusually ${f.z > 0 ? 'high' : 'low'} — ${times.toFixed(1)}× the typical spread from the median (${fmt(median)}).`,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
function meanAbsDev(sorted: number[], c: number): number {
  return sorted.reduce((s, v) => s + Math.abs(v - c), 0) / sorted.length;
}
const fmt = (n: number) => (Math.abs(n) >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : Math.abs(n) >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n * 100) / 100));

export interface AnomalyHighlighter {
  anomalies(): Anomaly[];
  refresh(): Anomaly[];
  dispose(): void;
}

/** Flags anomalous cells (class `agr-cell-anomaly`) and adds a status-bar count. */
export function highlightAnomalies<T>(grid: Grid<T>, opts: Parameters<typeof detectAnomalies>[1] = {}): AnomalyHighlighter {
  let list = detectAnomalies(grid, opts);
  let keys = new Set(list.map((a) => `${a.rowId}\u0001${a.colId}`));
  const cellClass = (node: RowNode<T>, col: Column<T>) => (node.id && keys.has(`${node.id}\u0001${col.colId}`) ? 'agr-cell-anomaly' : null);
  const status = () => [{ label: 'Anomalies', value: String(list.length) }];
  grid.hooks.cellClass.add(cellClass);
  grid.hooks.statusBarItems.add(status);
  grid.refreshCells({ force: true });
  return {
    anomalies: () => list,
    refresh: () => {
      list = detectAnomalies(grid, opts);
      keys = new Set(list.map((a) => `${a.rowId}\u0001${a.colId}`));
      grid.refreshCells({ force: true });
      return list;
    },
    dispose: () => {
      grid.hooks.cellClass.delete(cellClass);
      grid.hooks.statusBarItems.delete(status);
      grid.refreshCells({ force: true });
    },
  };
}
