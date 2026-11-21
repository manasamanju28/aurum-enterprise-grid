/**
 * Banking workflow features:
 *  · createApprovalWorkflow  maker–checker ("four-eyes") approval of edits before they take effect
 *  · createExportPolicy      who may export, "exported by" stamping, and an audit record for every export
 *  · createCellComments      comments and data-issue flags on cells, with resolve and export
 *  · createUsageTracker      privacy-first interaction analytics (never records cell values)
 */
import { safeJson, isoDate, toCsv, downloadText, getPath, type Grid, type RowNode, type Column } from '@aurum-grid/core';

/* ======================================================================
 * Maker–checker approvals
 * ==================================================================== */

export interface ChangeRequest {
  id: string;
  maker: string;
  submittedAt: string;
  comment?: string;
  changes: Array<{ rowId: string; colId: string; column: string; from: string; to: string }>;
  status: 'pending' | 'approved' | 'rejected';
  checker?: string;
  decidedAt?: string;
  reason?: string;
}

export interface ApprovalWorkflowOptions {
  user: () => string;
  /** Whether this user may approve (e.g. has the "checker" role). */
  canApprove?: (user: string) => boolean;
  onChange?: (requests: ChangeRequest[]) => void;
}

export interface ApprovalWorkflow {
  /** Edits made since the last submission (still pending in the grid). */
  draftCount(): number;
  submit(comment?: string): ChangeRequest;
  approve(id: string): ChangeRequest;
  reject(id: string, reason: string): ChangeRequest;
  requests(): ChangeRequest[];
  open(): ChangeRequest | null;
  dispose(): void;
}

const str = (v: unknown) => (v == null ? '' : v instanceof Date ? isoDate(v) : typeof v === 'object' ? safeJson(v) : String(v));
let seq = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++seq).toString(36)}`;

/**
 * Requires `batchEditing: true` on the grid: edits stay pending (highlighted) until a *different* user
 * with approval rights approves them. Every step is written to the grid's audit log.
 */
export function createApprovalWorkflow<T>(grid: Grid<T>, opts: ApprovalWorkflowOptions): ApprovalWorkflow {
  if (!grid.options.batchEditing) grid.setGridOption('batchEditing' as never, true as never);
  const list: ChangeRequest[] = [];
  const emit = () => opts.onChange?.(list.slice());
  const current = () => list.find((r) => r.status === 'pending') ?? null;
  const describe = () => grid.getPendingEdits().map((p) => {
    const node = grid.getRowNode(p.rowId);
    const col = grid.getColumn(p.colId);
    // the committed value lives in the row data; the grid displays the pending one
    const committed = node && col?.colDef.field ? getPath(node.data, col.colDef.field) : undefined;
    const from = col?.masked ? '(masked)' : str(committed);
    return { rowId: p.rowId, colId: p.colId, column: col?.headerName ?? p.colId, from, to: col?.masked ? '(masked)' : str(p.value) };
  });
  const offPending = grid.addEventListener('pendingEditsChanged' as never, () => emit());

  return {
    draftCount: () => grid.getPendingEdits().length,
    submit(comment) {
      if (current()) throw new Error('A change request is already waiting for approval.');
      const changes = describe();
      if (!changes.length) throw new Error('There are no changes to submit.');
      const req: ChangeRequest = { id: newId('CR'), maker: opts.user(), submittedAt: new Date().toISOString(), comment: comment?.slice(0, 500), changes, status: 'pending' };
      list.unshift(req);
      grid.logAudit({ action: 'submit', detail: `${req.id}: ${changes.length} change(s) submitted for approval by ${req.maker}${req.comment ? ` — ${req.comment}` : ''}` });
      emit();
      return req;
    },
    approve(id) {
      const req = list.find((r) => r.id === id);
      if (!req || req.status !== 'pending') throw new Error('This request is not waiting for approval.');
      const checker = opts.user();
      if (checker === req.maker) throw new Error('Four-eyes rule: the person who made a change cannot approve it.');
      if (opts.canApprove && !opts.canApprove(checker)) throw new Error('You do not have approval rights.');
      grid.commitPendingEdits();
      Object.assign(req, { status: 'approved', checker, decidedAt: new Date().toISOString() });
      grid.logAudit({ action: 'approve', detail: `${req.id} approved by ${checker} (made by ${req.maker})` });
      emit();
      return req;
    },
    reject(id, reason) {
      const req = list.find((r) => r.id === id);
      if (!req || req.status !== 'pending') throw new Error('This request is not waiting for approval.');
      const checker = opts.user();
      if (checker === req.maker) throw new Error('Four-eyes rule: the person who made a change cannot reject it — withdraw it instead.');
      if (opts.canApprove && !opts.canApprove(checker)) throw new Error('You do not have approval rights.');
      if (!reason.trim()) throw new Error('Please give a reason for rejecting.');
      grid.cancelPendingEdits();
      Object.assign(req, { status: 'rejected', checker, decidedAt: new Date().toISOString(), reason: reason.slice(0, 500) });
      grid.logAudit({ action: 'reject', detail: `${req.id} rejected by ${checker}: ${req.reason}` });
      emit();
      return req;
    },
    requests: () => list.slice(),
    open: current,
    dispose: () => offPending(),
  };
}

/* ======================================================================
 * Export policy
 * ==================================================================== */

export interface ExportPolicyOptions {
  user: () => string;
  /** Return false to block a format for this user (e.g. analysts can't export). Default: allowed. */
  allow?: (user: string, format: 'csv' | 'excel' | 'json' | 'pdf' | 'copy') => boolean;
  /** Add the stamp as a last line to copied text too (off by default so pasting into Excel stays clean). */
  stampCopies?: boolean;
  /** Text stamped on CSV (footer) and PDF (title). Default: "Exported by {user} on {UTC time} — Confidential". */
  stamp?: (user: string, at: Date) => string;
  onBlocked?: (user: string, format: string) => void;
}

type Exportable = Record<string, unknown> & {
  exportDataAsCsv?: (p?: Record<string, unknown>) => string;
  exportDataAsExcel?: (p?: Record<string, unknown>) => unknown;
  exportDataAsPdf?: (p?: Record<string, unknown>) => unknown;
};

/** Wraps the grid's export methods with permission checks, stamping and audit records. */
export function createExportPolicy<T>(grid: Grid<T>, opts: ExportPolicyOptions): { dispose(): void } {
  const g = grid as unknown as Exportable;
  const stamp = opts.stamp ?? ((u, at) => `Exported by ${u} on ${at.toISOString().replace('T', ' ').slice(0, 16)} UTC — Confidential`);
  const originals = { csv: g.exportDataAsCsv, excel: g.exportDataAsExcel, pdf: g.exportDataAsPdf };
  const guard = (format: 'csv' | 'excel' | 'pdf' | 'copy') => {
    const u = opts.user();
    if (opts.allow && !opts.allow(u, format)) {
      opts.onBlocked?.(u, format);
      grid.logAudit({ action: 'export', detail: `BLOCKED ${format} export for ${u}` });
      return null;
    }
    return u;
  };
  if (originals.csv) {
    g.exportDataAsCsv = (p: Record<string, unknown> = {}) => {
      const u = guard('csv');
      if (!u) return '';
      const rows = grid.getFilteredSortedLeaves().length;
      const csv = `${grid.getDataAsCsv({ ...p, returnOnly: true } as never)}\r\n\r\n${toCsv([[stamp(u, new Date())]])}`;
      if (!p.returnOnly) downloadText(String(p.fileName ?? 'export.csv'), '﻿' + csv, 'text/csv');
      grid.logAudit({ action: 'export', detail: `CSV export of ${rows} rows by ${u}` });
      return csv;
    };
  }
  if (originals.excel) {
    g.exportDataAsExcel = (p: Record<string, unknown> = {}) => {
      const u = guard('excel');
      if (!u) return undefined;
      grid.logAudit({ action: 'export', detail: `Excel export of ${grid.getFilteredSortedLeaves().length} rows by ${u}` });
      return originals.excel!.call(g, { ...p, sheetName: p.sheetName ?? 'Export' });
    };
  }
  if (originals.pdf) {
    g.exportDataAsPdf = (p: Record<string, unknown> = {}) => {
      const u = guard('pdf');
      if (!u) return undefined;
      grid.logAudit({ action: 'export', detail: `PDF export by ${u}` });
      return originals.pdf!.call(g, { ...p, title: `${String(p.title ?? 'Export')} · ${stamp(u, new Date())}` });
    };
  }
  // Clipboard copies are an export too (Ctrl+C, context menu, API).
  const onCopy = (text: string, source: string) => {
    const u = guard('copy');
    if (!u) return null;
    const lines = text.split('\n').length;
    grid.logAudit({ action: 'export', detail: `Copied ${lines} line${lines === 1 ? '' : 's'} (${source}) by ${u}` });
    return opts.stampCopies ? `${text}\n${stamp(u, new Date())}` : text;
  };
  const hooks = (grid as unknown as { hooks?: { beforeCopy?: Set<typeof onCopy> } }).hooks;
  hooks?.beforeCopy?.add(onCopy);
  return {
    dispose() {
      hooks?.beforeCopy?.delete(onCopy);
      if (originals.csv) g.exportDataAsCsv = originals.csv;
      if (originals.excel) g.exportDataAsExcel = originals.excel;
      if (originals.pdf) g.exportDataAsPdf = originals.pdf;
    },
  };
}

/* ======================================================================
 * Cell comments & data-issue flags
 * ==================================================================== */

export interface CellComment {
  id: string;
  rowId: string;
  colId: string;
  column: string;
  kind: 'comment' | 'issue';
  text: string;
  author: string;
  at: string;
  resolved?: { by: string; at: string };
}

export interface CellCommentsOptions {
  user: () => string;
  /** Called from the context menu: ask the user for text (return null to cancel). */
  prompt: (ctx: { rowId: string; colId: string; column: string; kind: 'comment' | 'issue' }) => Promise<string | null> | string | null;
  onChange?: (comments: CellComment[]) => void;
  /** Called from "View comments" in the context menu. */
  onShow?: (comments: CellComment[], cell: { rowId: string; colId: string }) => void;
  initial?: CellComment[];
}

export interface CellComments {
  list(): CellComment[];
  forCell(rowId: string, colId: string): CellComment[];
  add(rowId: string, colId: string, text: string, kind?: 'comment' | 'issue'): CellComment;
  resolve(id: string): void;
  toJson(): string;
  dispose(): void;
}

export function createCellComments<T>(grid: Grid<T>, opts: CellCommentsOptions): CellComments {
  const items: CellComment[] = [...(opts.initial ?? [])];
  const emit = () => opts.onChange?.(items.slice());
  const refresh = (rowId: string, colId: string) => {
    const n = grid.getRowNode(rowId);
    if (n) grid.refreshCells({ rowNodes: [n], columns: [colId], force: true });
  };
  const add = (rowId: string, colId: string, text: string, kind: 'comment' | 'issue' = 'comment') => {
    // eslint-disable-next-line no-control-regex -- strip control characters from user text
    const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, 1000);
    if (!clean) throw new Error('Comment text is required.');
    const col = grid.getColumn(colId);
    const c: CellComment = { id: newId('C'), rowId, colId, column: col?.headerName ?? colId, kind, text: clean, author: opts.user(), at: new Date().toISOString() };
    items.push(c);
    grid.logAudit({ action: 'comment', rowId, colId, detail: `${kind === 'issue' ? 'Data issue flagged' : 'Comment'} by ${c.author}: ${clean.slice(0, 120)}` });
    refresh(rowId, colId);
    emit();
    return c;
  };
  const cellClass = (node: RowNode<T>, col: Column<T>) => {
    if (!node.id) return null;
    const open = items.filter((c) => c.rowId === node.id && c.colId === col.colId && !c.resolved);
    if (!open.length) return null;
    return open.some((c) => c.kind === 'issue') ? 'agr-cell-issue' : 'agr-cell-comment';
  };
  const menu = (p: { node?: RowNode<T> | null; column?: Column<T> | null }) => {
    if (!p.node?.id || !p.column || p.node.group) return [];
    const rowId = p.node.id;
    const colId = p.column.colId;
    const column = p.column.headerName;
    const n = items.filter((c) => c.rowId === rowId && c.colId === colId).length;
    const ask = (kind: 'comment' | 'issue') => async () => {
      const text = await opts.prompt({ rowId, colId, column, kind });
      if (text) add(rowId, colId, text, kind);
    };
    const out = [
      { name: grid.t('addComment', 'Add comment…'), icon: 'edit', action: ask('comment') },
      { name: grid.t('flagDataIssue', 'Flag data issue…'), icon: 'filter', action: ask('issue') },
    ];
    if (n && opts.onShow) out.push({ name: grid.t('viewComments', 'View comments ({0})…', [n]), icon: 'history', action: async () => opts.onShow?.(items.filter((c) => c.rowId === rowId && c.colId === colId), { rowId, colId }) });
    return out;
  };
  grid.hooks.cellClass.add(cellClass);
  grid.hooks.contextMenuItems.add(menu as never);
  return {
    list: () => items.slice(),
    forCell: (rowId, colId) => items.filter((c) => c.rowId === rowId && c.colId === colId),
    add,
    resolve(id) {
      const c = items.find((x) => x.id === id);
      if (!c || c.resolved) return;
      c.resolved = { by: opts.user(), at: new Date().toISOString() };
      grid.logAudit({ action: 'comment', rowId: c.rowId, colId: c.colId, detail: `${c.kind === 'issue' ? 'Issue' : 'Comment'} ${c.id} resolved by ${c.resolved.by}` });
      refresh(c.rowId, c.colId);
      emit();
    },
    toJson: () => JSON.stringify(items, null, 2),
    dispose() {
      grid.hooks.cellClass.delete(cellClass);
      grid.hooks.contextMenuItems.delete(menu as never);
    },
  };
}

/* ======================================================================
 * Usage tracker (privacy-first)
 * ==================================================================== */

export interface UsageEvent {
  /** e.g. 'sort', 'filter', 'edit', 'rowEdit', 'group', 'columnMove', 'export', 'chart' */
  type: string;
  at: number;
  grid: string;
  /** Column ids only — never cell values. Omitted when `includeColumnIds` is false. */
  columns?: string[];
  /** Small counts only, e.g. { rows: 3 }. */
  meta?: Record<string, number | string | boolean>;
}

export interface UsageTrackerOptions {
  /** Name for this grid in reports, e.g. 'trades'. */
  name: string;
  onEvent: (e: UsageEvent) => void;
  /** Include column ids (not values) in events. Default true. */
  includeColumnIds?: boolean;
  /** 0..1 — fraction of events forwarded (sampling). Default 1. */
  sampleRate?: number;
}

/**
 * Records *how* people use a grid — sorts, filters, edits, grouping, column changes — so product teams can
 * see which features matter. It never records cell values, row data or search text, and sends nothing
 * anywhere by itself: you decide where `onEvent` goes (and should ask your users for consent).
 */
export function createUsageTracker<T>(grid: Grid<T>, opts: UsageTrackerOptions): { counts(): Record<string, number>; dispose(): void } {
  const counts: Record<string, number> = {};
  const rate = Math.max(0, Math.min(1, opts.sampleRate ?? 1));
  const cols = (ids: Array<string | undefined>) => (opts.includeColumnIds === false ? undefined : ids.filter((x): x is string => !!x));
  const emit = (type: string, columns?: Array<string | undefined>, meta?: UsageEvent['meta']) => {
    counts[type] = (counts[type] ?? 0) + 1;
    if (rate < 1 && Math.random() > rate) return;
    try {
      opts.onEvent({ type, at: Date.now(), grid: opts.name, columns: columns ? cols(columns) : undefined, meta });
    } catch {
      /* never break the grid */
    }
  };
  const offs = [
    grid.addEventListener('sortChanged' as never, () => emit('sort', grid.getSortModel().map((s) => s.colId))),
    grid.addEventListener('filterChanged' as never, () => emit('filter', Object.keys(grid.getFilterModel()), { active: Object.keys(grid.getFilterModel()).length })),
    grid.addEventListener('cellValueChanged' as never, ((e: { colId?: string; source?: string }) => { if (e.source === 'edit') emit('edit', [e.colId]); }) as never),
    grid.addEventListener('rowEditingStopped' as never, ((e: { cancelled?: boolean; changed?: number }) => emit(e.cancelled ? 'rowEditCancel' : 'rowEdit', undefined, { fields: e.changed ?? 0 })) as never),
    grid.addEventListener('columnRowGroupChanged' as never, () => emit('group', grid.getRowGroupColumns().map((c) => c.colId))),
    grid.addEventListener('columnMoved' as never, () => emit('columnMove')),
    grid.addEventListener('columnResized' as never, ((e: { finished?: boolean }) => { if (e.finished !== false) emit('columnResize'); }) as never),
    grid.addEventListener('columnVisible' as never, () => emit('columnVisibility')),
    grid.addEventListener('columnPinned' as never, () => emit('columnPin')),
    grid.addEventListener('selectionChanged' as never, () => emit('select', undefined, { rows: grid.getSelectedNodes().length })),
    grid.addEventListener('rangeSelectionChanged' as never, () => emit('range')),
    grid.addEventListener('cellContextMenu' as never, () => emit('contextMenu')),
  ];
  const auditHook = (a: { action: string }) => { if (a.action === 'export') emit('export'); };
  grid.hooks.audit.add(auditHook as never);
  return {
    counts: () => ({ ...counts }),
    dispose: () => {
      offs.forEach((f) => f());
      grid.hooks.audit.delete(auditHook as never);
    },
  };
}
