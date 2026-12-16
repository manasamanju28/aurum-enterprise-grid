import { ProofStrip } from '../proof';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadBlob, rowActionsRenderer, type ColDef, type Grid } from '@aurum-grid/core';
import { createStreamBuffer, connectWebSocketStream, validateStreamUrl, type StreamStatus } from '@aurum-grid/enterprise';
import { sparklineRenderer, openIntegratedChart, type ChartOptions, type ChartType, type IntegratedGrid } from '@aurum-grid/charts';
import { parseGridCommand, applyGridActions, answerQuestion, createPromptStore, type CommandColumn, type CommandGrid } from '@aurum-grid/ai';
import { formatKpi } from '@aurum-grid/dashboard';
import { TourBanner } from '../video';
import { LAUNCH_VIDEO } from '../videos';
import { PageHeader, GridView, Btn, StatusPill, Toggle, ChartStudioView, Panel, Icon, Menu, SearchField, Ctl } from '../components';
import { CopilotPanel } from '../copilot-panel';
import { usePageMarkdown } from '../ai-context';
import { useToast } from '../toast';
import { makeTrades, makeTrade, rng, priceHistory, settlementFor, DESKS, REGIONS, CCYS, STATUSES, TRADERS, CPTYS, type Trade, type Settlement } from '../data';
import { reactCellEditor } from '@aurum-grid/react';
import { SettlementEditor, validateSettlement } from '../settlement-editor';

const money = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const price = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (n: number) => formatKpi(n, 'compact');

const statusRenderer = (p: { value: unknown }) => {
  const s = document.createElement('span');
  s.className = `badge badge-${String(p.value)}`;
  s.textContent = String(p.value ?? '');
  return s;
};

const columnDefs: ColDef<Trade>[] = [
  { field: 'tradeId', headerName: 'Trade ID', pinned: 'left', width: 150, checkboxSelection: true, headerCheckboxSelection: true, rowDrag: true, filter: 'text' },
  { field: 'trader', width: 125, filter: 'set', enableRowGroup: true, enablePivot: true },
  { field: 'desk', width: 115, filter: 'set', enableRowGroup: true, enablePivot: true },
  { field: 'region', width: 110, filter: 'set', enableRowGroup: true, enablePivot: true },
  { field: 'instrument', width: 130, filter: 'text' },
  { field: 'currency', headerName: 'Ccy', width: 80, filter: 'set', enableRowGroup: true, enablePivot: true },
  { field: 'side', width: 92, filter: 'set', cellClass: (p) => `side-${String(p.value)}` },
  {
    field: 'quantity', type: 'numericColumn', width: 115, editable: true, aggFunc: 'sum', enableValue: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : ''),
    validator: (v) => (typeof v === 'number' && v > 0 && v <= 10_000_000 ? null : 'Quantity must be between 1 and 10,000,000'),
  },
  {
    field: 'price', type: 'numericColumn', width: 100, editable: true, enableValue: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? price.format(p.value) : ''),
    validator: (v) => (typeof v === 'number' && v > 0 ? null : 'Price must be positive'),
  },
  { colId: 'notional', headerName: 'Notional', formula: '=quantity*price', type: 'numericColumn', width: 130, aggFunc: 'sum', enableValue: true, valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : '') },
  {
    field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 115, aggFunc: 'sum', editable: true, enableValue: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : ''),
    cellClassRules: { 'num-pos': (p) => typeof p.value === 'number' && p.value > 0, 'num-neg': (p) => typeof p.value === 'number' && p.value < 0 },
  },
  {
    colId: 'history', headerName: 'Price history', width: 130, sortable: false, filter: false,
    valueGetter: (p) => (p.data ? priceHistory(p.data as Trade) : undefined), cellRenderer: sparklineRenderer({ width: 104, height: 24 }),
  },
  { field: 'status', width: 120, filter: 'set', editable: true, cellEditor: 'select', cellEditorParams: { values: [...STATUSES] }, cellRenderer: statusRenderer, enableRowGroup: true },
  { field: 'tradeDate', headerName: 'Trade date', width: 120, filter: 'date', type: 'dateColumn' },
  { field: 'counterparty', width: 160, filter: 'set', editable: true, cellEditor: 'richSelect', cellEditorParams: { values: [...CPTYS] } },
  {
    colId: 'settlement', headerName: 'Settlement', width: 170, editable: true, sortable: false, filter: false,
    valueGetter: (p) => (p.data ? (p.data as Trade).settlement ?? settlementFor(p.data as Trade) : undefined),
    valueSetter: (p) => { (p.data as Trade).settlement = p.newValue as Settlement; return true; },
    valueFormatter: (p) => (p.value ? `${(p.value as Settlement).bic} · ${(p.value as Settlement).account}` : ''),
    cellEditor: reactCellEditor(SettlementEditor, { popup: true }), validator: validateSettlement,
    headerTooltip: 'Double-click to edit settlement instructions in a form',
  },
  {
    colId: 'actions', headerName: 'Edit', width: 96, pinned: 'right', sortable: false, filter: false, suppressMenu: true, resizable: false,
    cellRenderer: rowActionsRenderer<Trade>() as never, headerTooltip: 'Edit the whole row: change Quantity, Price, P&L and Status, then save',
  },
];
type EditMode = 'dblclick' | 'click' | 'row';
const EDIT_MODES: Array<{ id: EditMode; label: string; hint: string }> = [
  { id: 'dblclick', label: 'Double-click a cell', hint: 'Excel-style' },
  { id: 'click', label: 'Single click a cell', hint: 'fastest' },
  { id: 'row', label: 'Edit whole row', hint: 'Enter saves' },
];
function readFlag(k: string): boolean {
  try { return localStorage.getItem(k) === '1'; } catch { return false; }
}
function writeFlag(k: string) {
  try { localStorage.setItem(k, '1'); } catch { /* storage blocked */ }
}

/** What "Ask the grid" knows about the columns (field names, synonyms, known values). */
const COMMAND_COLUMNS: CommandColumn[] = [
  { field: 'tradeId', headerName: 'Trade ID', type: 'text' },
  { field: 'trader', type: 'set', values: [...TRADERS] },
  { field: 'desk', type: 'set', values: [...DESKS] },
  { field: 'region', type: 'set', values: [...REGIONS] },
  { field: 'currency', type: 'set', values: [...CCYS] },
  { field: 'status', type: 'set', values: [...STATUSES] },
  { field: 'side', type: 'set', values: ['Buy', 'Sell'] },
  { field: 'instrument', type: 'text' },
  { field: 'quantity', type: 'number' },
  { field: 'price', type: 'number' },
  { field: 'notional', type: 'number' },
  { field: 'pnl', headerName: 'P&L', type: 'number' },
  { field: 'tradeDate', headerName: 'Trade date', type: 'date' },
];
const QUICK_PROMPTS = ['Only EMEA', 'Losing trades', 'Top 10 P&L', 'Group by desk', 'Desk FX or Rates, sort by pnl desc', 'Total P&L by region', 'Which desk made the most money?', 'Reset view'];

type Placement = 'above' | 'beside';
type Stream = { kind: 'off' } | { kind: 'sim' } | { kind: 'ws'; url: string };

export default function TradesPage() {
  const toast = useToast();
  const [rowCount, setRowCount] = useState(10_000);
  const rowData = useMemo(() => makeTrades(rowCount), [rowCount]);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [search, setSearch] = useState('');
  const [zebra, setZebra] = useState(true);

  // live feed
  const [stream, setStream] = useState<Stream>({ kind: 'off' });
  const [wsUrl, setWsUrl] = useState('');
  const [wsError, setWsError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<{ s: StreamStatus; d?: string } | null>(null);
  const [rate, setRate] = useState(0);

  // charts (two separate integrations)
  const [selChartOpen, setSelChartOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement>('beside');
  const [pnlChartOpen, setPnlChartOpen] = useState(false);
  const [version, setVersion] = useState(0);

  // ask the grid + copilot
  const [ask, setAsk] = useState('');
  const [askResult, setAskResult] = useState<{ tone: 'ok' | 'error' | 'info'; text: string; rows?: number } | null>(null);
  const undoStack = useRef<Array<{ label: string; undo: () => void }>>([]);
  const [undoLabel, setUndoLabel] = useState<string | null>(null);
  const promptStore = useMemo(() => createPromptStore('trades-ask'), []);
  const [saved, setSaved] = useState<string[]>(() => promptStore.list());
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [incoming, setIncoming] = useState<{ text: string; seq: number } | null>(null);
  const [selected, setSelected] = useState(0);
  const [undoState, setUndoState] = useState({ undo: 0, redo: 0 });
  const [editMode, setEditMode] = useState<EditMode>('dblclick');
  const [review, setReview] = useState(false);
  const [pending, setPending] = useState(0);
  const [showIntro, setShowIntro] = useState(() => !readFlag('aurum-demo.intro-dismissed'));

  const onReady = useCallback((g: Grid<Trade>) => setApi(g), []);
  /** The integrated chart window: opens over the grid, linked to the selection / range. */
  const openChartWindow = useCallback((g: Grid<Trade>, chartType?: ChartType) => {
    const ranged = g.getCellRanges().some((r) => r.endRow !== r.startRow || r.columns.length > 1);
    openIntegratedChart(g as unknown as IntegratedGrid, {
      chartType: chartType ?? 'column', ...(ranged ? {} : { categoryColId: 'desk', valueColIds: ['pnl'] }), download: (name, blob) => downloadBlob(name, blob),
      valueFormat: (n) => formatKpi(n, 'compact'),
    });
  }, []);

  // Re-read grid state for the charts at most once per frame.
  useEffect(() => {
    if (!api) return;
    let raf: number | null = null;
    const bump = () => {
      setSelected(api.getSelectedNodes().length);
      setUndoState({ undo: api.getCurrentUndoSize(), redo: api.getCurrentRedoSize() });
      if (raf != null) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        setVersion((v) => v + 1);
      });
    };
    const offs = ['modelUpdated', 'selectionChanged', 'cellValueChanged', 'rowDataUpdated', 'undoRedoChanged'].map((t) => api.addEventListener(t as never, bump));
    bump();
    return () => {
      offs.forEach((f) => f());
      if (raf != null) cancelAnimationFrame(raf);
    };
  }, [api]);

  useEffect(() => api?.setQuickFilter(search), [api, search]);
  useEffect(() => api?.setGridOption('zebraRows', zebra), [api, zebra]);
  useEffect(() => {
    if (!api) return;
    api.setGridOption('editType', editMode === 'row' ? 'fullRow' : 'cell');
    api.setGridOption('singleClickEdit', editMode === 'click');
  }, [api, editMode]);
  useEffect(() => {
    if (!api) return;
    if (!review && api.getPendingEdits().length) api.commitPendingEdits();
    api.setGridOption('batchEditing', review);
    setPending(api.getPendingEdits().length);
    return api.addEventListener('pendingEditsChanged' as never, () => setPending(api.getPendingEdits().length));
  }, [api, review]);

  // Ctrl/Cmd+I opens the copilot from anywhere on the page.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setCopilotOpen((o) => !o);
      }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  }, []);

  // live feed: local simulator or a validated WebSocket
  useEffect(() => {
    if (!api || stream.kind === 'off') return;
    if (stream.kind === 'ws') {
      const conn = connectWebSocketStream<Trade>(api, stream.url, { getId: (r) => r.tradeId, onStatus: (s, d) => setWsStatus({ s, d }) });
      return () => {
        conn.close();
        setWsStatus(null);
      };
    }
    const buf = createStreamBuffer<Trade>(api, { getId: (r) => r.tradeId });
    const r = rng(Date.now() % 100000);
    let next = rowData.length;
    let count = 0;
    const started = performance.now();
    const timer = setInterval(() => {
      const leaves = api.getRowData();
      const updates: Trade[] = [];
      for (let i = 0; i < 40 && leaves.length; i++) {
        const t = leaves[Math.floor(r() * leaves.length)];
        const p = Math.max(1, Math.round(t.price * (1 + (r() - 0.5) * 0.01) * 100) / 100);
        updates.push({ ...t, price: p, pnl: Math.round(t.pnl + (p - t.price) * t.quantity * (t.side === 'Buy' ? 1 : -1)) });
      }
      const add = r() > 0.7 ? [makeTrade(r, next++)] : [];
      buf.push({ upsert: [...updates, ...add] });
      count += updates.length + add.length;
      setRate(Math.round(count / ((performance.now() - started) / 1000)));
    }, 400);
    return () => {
      clearInterval(timer);
      buf.dispose();
      setRate(0);
    };
  }, [api, stream, rowData.length]);

  const connectWs = () => {
    const v = validateStreamUrl(wsUrl);
    if (!v.ok) {
      setWsError(v.error);
      return;
    }
    setWsError(null);
    setStream({ kind: 'ws', url: v.url.toString() });
  };

  const streamPill = (() => {
    if (stream.kind === 'off') return <StatusPill tone="off">Disconnected</StatusPill>;
    if (stream.kind === 'sim') return <StatusPill tone="ok">Simulator live · {rate} updates/s</StatusPill>;
    const s = wsStatus?.s ?? 'connecting';
    return <StatusPill tone={s === 'live' ? 'ok' : s === 'error' ? 'error' : 'warn'}>WebSocket {s}{wsStatus?.d ? ` — ${wsStatus.d}` : ''}</StatusPill>;
  })();

  /* ---------------- chart data ---------------- */

  const selectionChart = useMemo<ChartOptions | null>(() => {
    if (!api || !selChartOpen) return null;
    const nodes = api.getSelectedNodes().filter((n) => n.data);
    if (nodes.length <= 24) {
      const data = nodes.map((n) => ({ trade: n.data!.tradeId, pnl: n.data!.pnl }));
      return { type: 'column', data, categoryKey: 'trade', series: [{ key: 'pnl', name: 'P&L' }], height: 300, valueFormat: compact, legend: false, emptyText: 'No rows selected' };
    }
    const by = new Map<string, number>();
    for (const n of nodes) by.set(n.data!.desk, (by.get(n.data!.desk) ?? 0) + n.data!.pnl);
    const data = [...by].map(([desk, pnl]) => ({ desk, pnl })).sort((a, b) => b.pnl - a.pnl);
    return { type: 'column', data, categoryKey: 'desk', series: [{ key: 'pnl', name: `P&L of ${nodes.length} selected trades` }], height: 300, valueFormat: compact, legend: false };
  }, [api, selChartOpen, version]);

  const pnlByDesk = useMemo<ChartOptions | null>(() => {
    if (!api || !pnlChartOpen) return null;
    const sel = api.getSelectedNodes();
    const nodes = sel.length ? sel : api.getFilteredSortedLeaves();
    const by = new Map<string, { pnl: number; trades: number }>();
    for (const n of nodes) {
      if (!n.data) continue;
      const e = by.get(n.data.desk) ?? { pnl: 0, trades: 0 };
      e.pnl += n.data.pnl;
      e.trades++;
      by.set(n.data.desk, e);
    }
    const data = [...by].map(([desk, e]) => ({ desk, ...e })).sort((a, b) => b.pnl - a.pnl);
    const deskFilter = api.getFilterModel().desk as { values?: string[] } | undefined;
    return {
      type: 'column', data, categoryKey: 'desk', series: [{ key: 'pnl', name: sel.length ? `P&L (${sel.length} selected)` : 'P&L (rows in view)' }], height: 300, valueFormat: compact, legend: true,
      selectedCategory: deskFilter?.values?.length === 1 ? deskFilter.values[0] : null,
      onPointClick: (p) => {
        const cur = api.getFilterModel().desk as { values?: string[] } | undefined;
        const same = cur?.values?.length === 1 && cur.values[0] === p.category;
        api.setColumnFilterModel('desk', same ? null : { filterType: 'set', values: [p.category] });
      },
      emptyText: 'No trades in view',
    };
  }, [api, pnlChartOpen, version]);

  /* ---------------- ask the grid ---------------- */

  const visibleRows = useCallback(() => (api ? api.getFilteredSortedLeaves().flatMap((n) => (n.data ? [{ ...n.data, notional: n.data.quantity * n.data.price }] : [])) : []), [api]);

  const runAsk = (text = ask) => {
    if (!api) return;
    const parsed = parseGridCommand(text, COMMAND_COLUMNS);
    if (parsed.kind === 'empty') {
      setAskResult({ tone: 'error', text: 'Type a command such as "Only EMEA" or "Top 10 P&L", or ask a question.' });
      return;
    }
    if (parsed.kind === 'question') {
      setIncoming({ text: text.trim(), seq: Date.now() });
      setCopilotOpen(true);
      setAskResult({ tone: 'info', text: 'That looks like a question, so it went to AI Copilot. The grid view is unchanged.' });
      return;
    }
    const res = applyGridActions(api as unknown as CommandGrid, parsed.actions, parsed.descriptions);
    undoStack.current.push({ label: res.applied.join('; '), undo: res.undo });
    if (undoStack.current.length > 20) undoStack.current.shift();
    setUndoLabel(res.applied.join('; '));
    let extra = '';
    if (parsed.summary) {
      const ans = answerQuestion(text, visibleRows());
      if (ans.ok) extra = ` ${ans.text}`;
    }
    setAskResult({ tone: 'ok', text: `Applied: ${res.applied.join('; ')}.${extra}`, rows: res.rowCount });
  };
  const undoAsk = () => {
    const last = undoStack.current.pop();
    if (!last) return;
    last.undo();
    setUndoLabel(undoStack.current.at(-1)?.label ?? null);
    setAskResult({ tone: 'ok', text: `Undid: ${last.label}.`, rows: api?.getFilteredSortedLeaves().length });
  };
  const savePrompt = () => {
    if (!ask.trim()) return;
    setSaved(promptStore.add(ask));
    toast(promptStore.persistent ? 'Prompt saved in this browser.' : 'Prompt saved for this session (storage is blocked).', 'success');
  };

  usePageMarkdown(() => {
    if (!api) return 'Trade blotter (loading).';
    const rows = visibleRows();
    const total = rows.reduce((s, r) => s + r.pnl, 0);
    const fm = Object.keys(api.getFilterModel());
    return `Trade blotter with ${rowData.length.toLocaleString()} trades; ${rows.length.toLocaleString()} in view. Filters on: ${fm.join(', ') || 'none'}. Sort: ${api.getSortModel().map((s) => `${s.colId} ${s.sort}`).join(', ') || 'none'}. Total P&L in view: ${money.format(total)}. Selected rows: ${selected}. Columns: ${columnDefs.map((c) => c.headerName ?? c.field).join(', ')}.`;
  });

  const selectionPanel = selChartOpen && (
    <section className={`panel chart-panel sel-chart ${placement === 'beside' ? 'is-beside' : 'is-above'}`} aria-labelledby="sel-chart-t" data-testid="selection-chart">
      <div className="panel-head">
        <div className="panel-head-text">
          <h2 id="sel-chart-t">Selected rows · P&L</h2>
          <p className="panel-desc">{selected ? `${selected.toLocaleString()} selected` : 'Nothing selected'}</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Close selection chart" onClick={() => setSelChartOpen(false)}>×</button>
      </div>
      {selected === 0 ? (
        <div className="empty-state" role="status">
          <strong>Select rows to chart them.</strong>
          <span>Tick the boxes in the Trade ID column, Shift+click a range, or ask AI — e.g. "Losing trades", then use the header checkbox to select them all.</span>
          <div className="chip-row">
            <button type="button" className="chip" onClick={() => api?.selectAllFiltered()}>Select all rows in view</button>
            <button type="button" className="chip" onClick={() => { setAsk('Top 10 P&L'); runAsk('Top 10 P&L'); }}>Top 10 P&L, then select</button>
          </div>
        </div>
      ) : (
        selectionChart && <ChartStudioView options={selectionChart} types={['column', 'bar', 'line', 'area', 'pie', 'donut', 'waterfall', 'treemap']} tools={['customize', 'data', 'svg', 'png', 'explain', 'bestFit']} fileName="selected-trades" />
      )}
    </section>
  );

  const rowOptions = [1_000, 10_000, 50_000, 100_000];
  return (
    <div className="stack">
      <PageHeader title="Trade blotter" actions={streamPill}>
        Live trades you can search, filter, chart and question with AI.
      </PageHeader>
      <ProofStrip />

      <TourBanner video={LAUNCH_VIDEO} />

      {placement === 'above' && selectionPanel}

      <div className={`blotter-layout ${placement === 'beside' && selChartOpen ? 'has-sel-beside' : ''} ${pnlChartOpen ? 'has-pnl' : ''} ${copilotOpen ? 'has-copilot' : ''}`}>
        <div className="blotter-grid">
          <Panel id="trades-grid" flush title="Trades" count={`${rowCount.toLocaleString()} rows`}
            description="Click a header to sort, use its funnel to filter, drag it to the bar above the grid to group."
            actions={
              <>
                <SearchField label="Search all columns" placeholder="Search all columns" value={search} onChange={(e) => setSearch(e.target.value)} width={230} data-testid="grid-search" />
                <span className="vsep" aria-hidden="true" />
                {typeof api?.showAdvancedFilterBuilder === 'function' && <Btn onClick={(e) => api.showAdvancedFilterBuilder(e.currentTarget)}><Icon name="filter" />Advanced filter</Btn>}
                <Menu label="Export" icon="download" testId="export-menu" entries={[
                  ...(typeof api?.exportDataAsExcel === 'function' ? [{ label: 'Excel workbook (.xlsx)', icon: 'download' as const, onSelect: () => api.exportDataAsExcel({ fileName: 'trades.xlsx', sheetName: 'Trades' }) }] : []),
                  { label: 'CSV file (.csv)', icon: 'download', onSelect: () => api?.exportDataAsCsv({ fileName: 'trades.csv' }) },
                ]} />
                <span className="btn-group">
                  <Btn className="btn-icon" onClick={() => api?.undoCellEditing()} disabled={!undoState.undo} aria-label="Undo edit" title="Undo edit (Ctrl+Z)"><Icon name="undo" /></Btn>
                  <Btn className="btn-icon" onClick={() => api?.redoCellEditing()} disabled={!undoState.redo} aria-label="Redo edit" title="Redo edit (Ctrl+Y)"><Icon name="redo" /></Btn>
                </span>
                <span className="vsep" aria-hidden="true" />
                <Btn variant="primary" onClick={() => api && openChartWindow(api)} data-testid="open-chart-window" title="Chart the selected rows (or a cell range) in a window over the grid. Also on the right-click menu.">
                  <Icon name="chart" />Chart selection
                </Btn>
                <Menu label="View" icon="sliders" testId="view-menu" entries={[
                  { kind: 'head', label: 'Editing' },
                  ...EDIT_MODES.map((m) => ({ label: m.label, hint: m.hint, checked: editMode === m.id, onSelect: () => setEditMode(m.id), testId: `edit-mode-${m.id}` })),
                  { label: 'Review changes before saving', checked: review, onSelect: () => setReview(!review), testId: 'review-mode' },
                  { kind: 'sep' },
                  { kind: 'head', label: 'Display' },
                  { label: 'Zebra rows', checked: zebra, onSelect: () => setZebra(!zebra) },
                  { kind: 'sep' },
                  { kind: 'head', label: 'Charts beside the grid' },
                  { label: 'P&L by desk chart', checked: pnlChartOpen, onSelect: () => setPnlChartOpen(!pnlChartOpen), testId: 'pnl-chart-toggle' },
                  { label: 'Selected rows chart', checked: selChartOpen, onSelect: () => setSelChartOpen(!selChartOpen), testId: 'sel-chart-toggle' },
                  { label: 'Selected rows chart above the grid', checked: placement === 'above', onSelect: () => setPlacement(placement === 'above' ? 'beside' : 'above'), testId: 'chart-placement' },
                ]} />
              </>
            }>
            {showIntro && (
              <div className="intro-card" role="note" data-testid="intro-card">
                <strong>New here? Try this:</strong>
                <ol>
                  <li><Icon name="filter" /> Click a column's <b>funnel</b> to filter</li>
                  <li><Icon name="edit" /> <b>Double-click</b> Quantity, Price or Status to edit — or press <b>✎</b> to edit the whole row</li>
                  <li><Icon name="chart" /> Select rows, <b>right-click</b> → Chart</li>
                  <li><Icon name="sparkle" /> <b>Ask AI</b> anything about the data</li>
                </ol>
                <button type="button" className="icon-btn" aria-label="Dismiss tips" onClick={() => { setShowIntro(false); writeFlag('aurum-demo.intro-dismissed'); }}>×</button>
              </div>
            )}
            {review && (
              <div className={`pending-bar ${pending ? 'has-changes' : ''}`} role="status" data-testid="pending-bar">
                <Icon name="history" />
                {pending ? <span><strong>{pending}</strong> unsaved change{pending === 1 ? '' : 's'} — highlighted in the grid</span> : <span>Review mode: edits stay highlighted until you save them.</span>}
                <span className="spacer" />
                <Btn variant="ghost" className="btn-sm" disabled={!pending} onClick={() => { api?.cancelPendingEdits(); toast('Changes discarded.', 'info'); }}>Discard</Btn>
                <Btn variant="primary" className="btn-sm" disabled={!pending} onClick={() => { const n = api?.commitPendingEdits() ?? 0; toast(`Saved ${n} change${n === 1 ? '' : 's'}.`, 'success'); }} data-testid="save-changes">Save changes</Btn>
              </div>
            )}
            <div className="grid-frame">
              <GridView<Trade>
                height="100%"
                onReady={onReady}
                columnDefs={columnDefs}
                rowData={rowData}
                getRowId={({ data }) => data.tradeId}
                defaultColDef={{ resizable: true, sortable: true }}
                rowSelection="multiple"
                rowDragManaged
                enableCellChangeFlash
                zebraRows
                statusBar
                sideBar={{ toolPanels: ['columns', 'filters'] }}
                rowGroupPanelShow="always"
                gridKey="trades"
                ariaLabel="Trades"
                onChartRequest={({ api: g, chartType }) => openChartWindow(g, chartType as ChartType | undefined)}
              />
              <button type="button" className="ask-ai-fab" onClick={() => setCopilotOpen(true)} aria-label="Ask AI (Ctrl+I)" data-testid="ask-ai-fab">
                <span aria-hidden="true">✦</span> Ask AI
              </button>
            </div>
          </Panel>

          <Panel id="ask" title={<><Icon name="sparkle" />Ask the grid</>}
            description="Describe the view you want in plain English. Questions go to AI Copilot."
            actions={<Btn onClick={() => setCopilotOpen(true)} aria-expanded={copilotOpen} title="Ctrl+I"><Icon name="sparkle" />Open AI Copilot</Btn>}>
            <form className="ask-form" onSubmit={(e) => { e.preventDefault(); runAsk(); }} role="search" aria-label="Ask the grid">
              <span className="field-icon ask-field">
                <Icon name="sparkle" />
                <input id="ask-input" className="control" maxLength={300} value={ask} onChange={(e) => setAsk(e.target.value)} data-testid="ask-input" aria-label="Ask the grid"
                  placeholder={'e.g. "Desk FX or Rates, sort by pnl desc"'} />
              </span>
              <Btn type="submit" variant="primary">Apply</Btn>
              <Btn variant="ghost" onClick={undoAsk} disabled={!undoLabel} title={undoLabel ? `Undo: ${undoLabel}` : 'Nothing to undo'}><Icon name="undo" />Undo</Btn>
              <Btn variant="ghost" onClick={savePrompt} disabled={!ask.trim()}>☆ Save prompt</Btn>
            </form>
            <div className="ask-try">
              <span className="ctl-label">Try</span>
              <div className="chip-row" aria-label="Quick prompts">
                {QUICK_PROMPTS.map((c) => (
                  <button key={c} type="button" className="chip" onClick={() => { setAsk(c); runAsk(c); }}>{c}</button>
                ))}
              </div>
            </div>
            {saved.length > 0 && (
              <div className="ask-try">
                <span className="ctl-label">Saved</span>
                <div className="chip-row" aria-label="Saved prompts">
                  {saved.map((c) => (
                    <span key={`saved-${c}`} className="chip chip-saved">
                      <button type="button" className="chip-text" onClick={() => { setAsk(c); runAsk(c); }}>☆ {c}</button>
                      <button type="button" className="chip-x" aria-label={`Remove saved prompt ${c}`} onClick={() => setSaved(promptStore.remove(c))}>×</button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {askResult && (
              <p className={`ask-result ${askResult.tone === 'error' ? 'is-error' : askResult.tone === 'info' ? 'is-info' : ''}`} role="status" data-testid="ask-result">
                {askResult.text}{askResult.rows != null && <> <strong>{askResult.rows.toLocaleString()} rows shown.</strong></>}
              </p>
            )}
          </Panel>

          <Panel id="feed" title={<><Icon name="live" />Data source</>} description="Choose how many trades to load and stream live price updates into the grid.">
            <div className="ctl-row">
              <Ctl label="Trades loaded">{(id) => (
                <select id={id} className="control" value={String(rowCount)} onChange={(e) => setRowCount(Number(e.target.value))} data-testid="row-count">
                  {rowOptions.map((n) => <option key={n} value={String(n)}>{n.toLocaleString()}</option>)}
                </select>
              )}</Ctl>
              <span className="vsep" aria-hidden="true" />
              <span className="ctl">
                <span className="ctl-label">Simulated feed</span>
                <Toggle pressed={stream.kind === 'sim'} onChange={(on) => setStream(on ? { kind: 'sim' } : { kind: 'off' })} data-testid="stream-toggle">
                  {stream.kind === 'sim' ? 'Stop simulator' : 'Start simulator'}
                </Toggle>
              </span>
              <span className="vsep" aria-hidden="true" />
              <form className="ws-form ctl-row" onSubmit={(e) => { e.preventDefault(); if (stream.kind === 'ws') setStream({ kind: 'off' }); else connectWs(); }}>
                <Ctl label="WebSocket URL">{(id) => (
                  <input id={id} className="control" style={{ width: 280 }} placeholder="wss://feed.example.com/trades" value={wsUrl} aria-invalid={!!wsError} aria-describedby={wsError ? 'ws-err' : undefined}
                    onChange={(e) => { setWsUrl(e.target.value); setWsError(null); }} disabled={stream.kind === 'ws'} />
                )}</Ctl>
                <Btn type="submit" disabled={!wsUrl.trim() && stream.kind !== 'ws'}>{stream.kind === 'ws' ? 'Disconnect' : 'Connect'}</Btn>
              </form>
            </div>
            {wsError && <p id="ws-err" className="field-error" role="alert">{wsError}</p>}
            <p className="hint-line">Only secure wss:// feeds are accepted (ws:// is allowed for localhost). Messages are validated before they reach the grid.</p>
          </Panel>
        </div>

        {placement === 'beside' && selectionPanel}

        {pnlChartOpen && (
          <section className="panel chart-panel pnl-chart" aria-labelledby="pnl-chart-t" data-testid="pnl-chart">
            <div className="panel-head">
              <div className="panel-head-text">
                <h2 id="pnl-chart-t">P&L by desk</h2>
                <p className="panel-desc">Follows your selection and filters. Click a bar to filter that desk.</p>
              </div>
              <button type="button" className="icon-btn" aria-label="Close P&L chart" onClick={() => setPnlChartOpen(false)}>×</button>
            </div>
            {pnlByDesk && <ChartStudioView options={pnlByDesk} types={['column', 'bar', 'line', 'area', 'pie', 'donut', 'radar', 'treemap']} tools={['customize', 'data', 'svg', 'png', 'explain', 'trend', 'forecast', 'highlights', 'bestFit']} fileName="pnl-by-desk" forecastPeriods={2} />}
          </section>
        )}

        {copilotOpen && (
          <div className="copilot-drawer">
            <CopilotPanel title="AI Copilot" variant="drawer" noun="trades" promptKey="trades-copilot" getRows={visibleRows} incoming={incoming}
              agents={['general', 'analyst', 'quality']} onClose={() => setCopilotOpen(false)} dataVersion={version} />
          </div>
        )}
      </div>
    </div>
  );
}
