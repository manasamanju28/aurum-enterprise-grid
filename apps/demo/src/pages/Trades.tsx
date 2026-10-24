import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ColDef, Grid, GridState } from '@a-grid/core';
import { createStreamBuffer, connectWebSocketStream, type StreamStatus } from '@a-grid/enterprise';
import { createGridChart, type ChartType } from '@a-grid/charts';
import { answerQuestion } from '@a-grid/ai';
import { PageHeader, GridView, Btn, Select, Field, StatusPill, Toggle, ChartToolbar } from '../components';
import { makeTrades, makeTrade, rng, DESKS, REGIONS, CCYS, STATUSES, type Trade } from '../data';
import { useTheme } from '../theme';

const money = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });
const price = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const statusRenderer = (p: { value: unknown }) => {
  const s = document.createElement('span');
  s.className = `badge badge-${String(p.value)}`;
  s.textContent = String(p.value ?? '');
  return s;
};

const columnDefs: ColDef<Trade>[] = [
  { field: 'tradeId', headerName: 'Trade ID', pinned: 'left', width: 150, checkboxSelection: true, headerCheckboxSelection: true, rowDrag: true, filter: 'text', floatingFilter: true },
  { field: 'trader', width: 130, filter: 'set', enableRowGroup: true },
  { field: 'desk', width: 125, filter: 'set', enableRowGroup: true },
  { field: 'region', width: 115, filter: 'set', enableRowGroup: true },
  { field: 'instrument', width: 135, filter: 'text', floatingFilter: true },
  { field: 'currency', headerName: 'Ccy', width: 85, filter: 'set', enableRowGroup: true },
  { field: 'side', width: 80, filter: 'set', cellClass: (p) => `side-${String(p.value)}` },
  {
    field: 'quantity', type: 'numericColumn', width: 120, editable: true, aggFunc: 'sum', floatingFilter: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : ''),
    validator: (v) => (typeof v === 'number' && v > 0 && v <= 10_000_000 ? null : 'Quantity must be between 1 and 10,000,000'),
  },
  {
    field: 'price', type: 'numericColumn', width: 105, editable: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? price.format(p.value) : ''),
    validator: (v) => (typeof v === 'number' && v > 0 ? null : 'Price must be positive'),
  },
  { colId: 'notional', headerName: 'Notional', formula: '=quantity*price', type: 'numericColumn', width: 140, aggFunc: 'sum', valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : '') },
  {
    field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 120, aggFunc: 'sum', editable: true, floatingFilter: true,
    valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : ''),
    cellClassRules: { 'num-pos': (p) => typeof p.value === 'number' && p.value > 0, 'num-neg': (p) => typeof p.value === 'number' && p.value < 0 },
  },
  { field: 'status', width: 125, filter: 'set', editable: true, cellEditor: 'select', cellEditorParams: { values: [...STATUSES] }, cellRenderer: statusRenderer, enableRowGroup: true },
  { field: 'tradeDate', headerName: 'Trade date', width: 125, filter: 'date', type: 'dateColumn' },
  { field: 'counterparty', width: 150, filter: 'set' },
];

const FIELD_ALIASES: Record<string, string> = { pnl: 'pnl', 'p&l': 'pnl', profit: 'pnl', notional: 'notional', qty: 'quantity', quantity: 'quantity', price: 'price', desk: 'desk', region: 'region', trader: 'trader', currency: 'currency', ccy: 'currency', status: 'status', date: 'tradeDate', instrument: 'instrument', side: 'side', counterparty: 'counterparty' };
const VALUE_FIELDS: Array<[string, readonly string[]]> = [['desk', DESKS], ['region', REGIONS], ['currency', CCYS], ['status', STATUSES]];

/** Offline command parser for "Ask the grid". Returns a description of what it did. */
function runCommand(api: Grid<Trade>, input: string): { ok: boolean; text: string } {
  const q = input.trim().toLowerCase();
  if (!q) return { ok: false, text: 'Type a command such as "only EMEA" or a question such as "which desk made the most money?".' };
  if (/^(reset|clear|show all)/.test(q)) {
    api.setFilterModel(null);
    api.setSortModel([]);
    api.setRowGroupColumns([]);
    api.setQuickFilter('');
    return { ok: true, text: 'Cleared filters, sorting and grouping.' };
  }
  const done: string[] = [];
  const fm = api.getFilterModel();
  for (const [field, values] of VALUE_FIELDS) {
    const hits = values.filter((v) => new RegExp(`\\b${v.toLowerCase()}\\b`).test(q));
    if (hits.length && /\b(only|show|just|filter|where|in)\b/.test(q)) {
      fm[field] = { filterType: 'set', values: hits };
      done.push(`${field} is ${hits.join(' or ')}`);
    }
  }
  if (/\b(losing|losses|loss|negative p&?l)\b/.test(q)) {
    fm.pnl = { filterType: 'number', type: 'lessThan', filter: 0 };
    done.push('P&L below 0');
  } else if (/\b(winning|profitable|positive p&?l)\b/.test(q)) {
    fm.pnl = { filterType: 'number', type: 'greaterThan', filter: 0 };
    done.push('P&L above 0');
  }
  if (done.length) api.setFilterModel(fm);
  const sort = /sort(?:ed)? by ([a-z&]+)(?:\s+(asc|desc|ascending|descending))?/.exec(q);
  const top = /\btop\s+(\d+)?\s*(?:by\s+)?([a-z&]+)?/.exec(q);
  if (sort && FIELD_ALIASES[sort[1]]) {
    const dir = sort[2]?.startsWith('asc') ? 'asc' : 'desc';
    api.setSortModel([{ colId: FIELD_ALIASES[sort[1]], sort: dir }]);
    done.push(`sorted by ${sort[1]} ${dir === 'asc' ? 'ascending' : 'descending'}`);
  } else if (top && !/\bwhich|who|what\b/.test(q)) {
    const col = FIELD_ALIASES[top[2] ?? 'pnl'] ?? 'pnl';
    api.setSortModel([{ colId: col, sort: 'desc' }]);
    api.ensureIndexVisible(0, 'top');
    done.push(`sorted by ${col} descending — the top ${top[1] ?? 10} are at the top`);
  }
  const group = /group(?:ed)? by ([a-z&]+)/.exec(q);
  if (group && FIELD_ALIASES[group[1]]) {
    api.setRowGroupColumns([FIELD_ALIASES[group[1]]]);
    done.push(`grouped by ${group[1]}`);
  }
  if (done.length) return { ok: true, text: `Applied: ${done.join('; ')}.` };
  // fall back to a question about the visible rows
  const rows = api.getFilteredSortedLeaves().map((n) => ({ ...n.data, notional: (n.data!.quantity * n.data!.price) }));
  const ans = answerQuestion(input, rows);
  return { ok: ans.ok, text: ans.ok ? `${ans.text} (${ans.rationale})` : ans.text };
}

type ChartLayout = 'beside' | 'below' | 'hidden';

export default function TradesPage() {
  const [rowCount, setRowCount] = useState(10_000);
  const rowData = useMemo(() => makeTrades(rowCount), [rowCount]);
  const [api, setApi] = useState<Grid<Trade> | null>(null);
  const [search, setSearch] = useState('');
  const [live, setLive] = useState(false);
  const [source, setSource] = useState<'sim' | 'ws'>('sim');
  const [wsUrl, setWsUrl] = useState('');
  const [wsStatus, setWsStatus] = useState<{ s: StreamStatus; d?: string } | null>(null);
  const [rate, setRate] = useState(0);
  const [ask, setAsk] = useState('');
  const [askResult, setAskResult] = useState<{ ok: boolean; text: string } | null>(null);
  const history = useRef<GridState[]>([]);
  const [undoState, setUndoState] = useState({ undo: 0, redo: 0, selected: 0 });
  const [views, setViews] = useState<string[]>([]);
  const [viewName, setViewName] = useState('');
  const [chartType, setChartType] = useState<ChartType>('column');
  const [chartSource, setChartSource] = useState<'filtered' | 'selection'>('filtered');
  const [measure, setMeasure] = useState<'pnl' | 'notional'>('pnl');
  const [chartBy, setChartBy] = useState<'desk' | 'region' | 'currency' | 'trader'>('desk');
  const [layout, setLayout] = useState<ChartLayout>('beside');
  const [toolPanel, setToolPanel] = useState(false);
  const [zebra, setZebra] = useState(true);
  const chartHost = useRef<HTMLDivElement>(null);
  const { tokens } = useTheme();

  const onReady = useCallback((g: Grid<Trade>) => setApi(g), []);

  // selection / undo state for the toolbar
  useEffect(() => {
    if (!api) return;
    const sync = () => setUndoState({ undo: api.getCurrentUndoSize(), redo: api.getCurrentRedoSize(), selected: api.getSelectedNodes().length });
    const offs = ['undoRedoChanged', 'selectionChanged', 'rowDataUpdated'].map((t) => api.addEventListener(t as never, sync));
    setViews(api.listViews().map((v) => v.name));
    sync();
    return () => offs.forEach((f) => f());
  }, [api]);

  useEffect(() => {
    api?.setQuickFilter(search);
  }, [api, search]);

  // live stream: local simulator or a real WebSocket
  useEffect(() => {
    if (!api || !live) return;
    if (source === 'ws') {
      const conn = connectWebSocketStream<Trade>(api, wsUrl, { getId: (r) => r.tradeId, onStatus: (s, d) => setWsStatus({ s, d }) });
      return () => conn.close();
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
  }, [api, live, source, wsUrl, rowData.length]);

  // integrated chart, kept in sync with grid filters / selection / edits
  const chartRef = useRef<ReturnType<typeof createGridChart> | null>(null);
  useEffect(() => {
    if (!api || !chartHost.current || layout === 'hidden') return;
    const chart = createGridChart(api, chartHost.current, {
      categoryColId: chartBy, valueColIds: [measure], type: chartType, source: chartSource, height: 300, limit: 12,
      onPointClick: (p) => {
        const cur = api.getFilterModel()[chartBy];
        const same = cur?.filterType === 'set' && cur.values.length === 1 && cur.values[0] === p.category;
        api.setColumnFilterModel(chartBy, same ? null : { filterType: 'set', values: [p.category] });
        chart.update({ selectedCategory: same ? null : p.category });
      },
    });
    chartRef.current = chart;
    return () => {
      chart.destroy();
      chartRef.current = null;
    };
  }, [api, chartBy, measure, chartType, chartSource, layout]);
  useEffect(() => chartRef.current?.refresh(), [tokens]);

  const remember = () => {
    if (!api) return;
    history.current.push(api.getState());
    if (history.current.length > 20) history.current.shift();
  };
  const applyAsk = (text = ask) => {
    if (!api) return;
    remember();
    setAskResult(runCommand(api, text));
  };
  const undoView = () => {
    const s = history.current.pop();
    if (s && api) {
      api.setState(s);
      setAskResult({ ok: true, text: 'Restored the previous view.' });
    }
  };

  const cancelSelected = () => {
    if (!api) return;
    for (const n of api.getSelectedNodes()) api.setCellValue(n, 'status', 'Cancelled', 'edit');
  };

  return (
    <div className="stack">
      <PageHeader title="Trade blotter" actions={
        <>
          <StatusPill tone={live ? (source === 'ws' && wsStatus?.s !== 'live' ? (wsStatus?.s === 'error' ? 'error' : 'warn') : 'ok') : 'off'}>
            {live ? (source === 'ws' ? `WebSocket: ${wsStatus?.s ?? 'connecting'}${wsStatus?.d ? ` — ${wsStatus.d}` : ''}` : `Live · ${rate} updates/s`) : 'Stream paused'}
          </StatusPill>
          <Btn variant={live ? 'default' : 'primary'} onClick={() => setLive((v) => !v)} disabled={source === 'ws' && !wsUrl} data-testid="stream-toggle">
            {live ? 'Pause stream' : 'Start live stream'}
          </Btn>
        </>
      }>
        {rowCount.toLocaleString()} trades with live price updates, editing, grouping and an integrated P&L chart. Click a bar to filter the grid.
      </PageHeader>

      <div className="toolbar" role="toolbar" aria-label="Blotter controls">
        <Select label="Rows:" value={String(rowCount)} onChange={(e) => setRowCount(Number(e.target.value))}
          options={[1_000, 10_000, 50_000, 100_000].map((n) => ({ value: String(n), label: n.toLocaleString() }))} />
        <Field label="Search:">{(id) => <input id={id} className="control" type="search" placeholder="Filter all columns" value={search} onChange={(e) => setSearch(e.target.value)} />}</Field>
        <Select label="Stream:" value={source} onChange={(e) => { setLive(false); setSource(e.target.value as 'sim' | 'ws'); }}
          options={[{ value: 'sim', label: 'Local simulator' }, { value: 'ws', label: 'WebSocket URL' }]} />
        {source === 'ws' && <Field label="URL:">{(id) => <input id={id} className="control" placeholder="wss://example.com/trades" value={wsUrl} onChange={(e) => { setLive(false); setWsUrl(e.target.value); }} />}</Field>}
        <span className="toolbar-sep" aria-hidden="true" />
        <Btn onClick={() => api?.exportDataAsCsv({ fileName: 'trades.csv' })}>Export CSV</Btn>
        <Btn onClick={() => api?.exportDataAsExcel({ fileName: 'trades.xlsx', sheetName: 'Trades' })}>Export Excel</Btn>
        <Btn className="print-btn" onClick={() => api?.exportDataAsPdf({ title: 'Trade blotter' })}>Print / PDF</Btn>
        <Btn onClick={(e) => api?.showAdvancedFilterBuilder(e.currentTarget)}>Advanced filter</Btn>
        <Toggle pressed={toolPanel} onChange={(v) => { setToolPanel(v); if (v) api?.openToolPanel('columns'); else api?.closeToolPanel(); }}>Columns panel</Toggle>
        <Toggle pressed={zebra} onChange={(v) => { setZebra(v); api?.setGridOption('zebraRows', v); }}>Zebra rows</Toggle>
      </div>

      <div className="toolbar" role="toolbar" aria-label="Edit and views">
        <Btn onClick={() => api?.undoCellEditing()} disabled={!undoState.undo} title="Ctrl+Z">Undo edit</Btn>
        <Btn onClick={() => api?.redoCellEditing()} disabled={!undoState.redo} title="Ctrl+Y">Redo edit</Btn>
        <span className="toolbar-sep" aria-hidden="true" />
        <Select label="View:" value="" onChange={(e) => { if (e.target.value && api) { remember(); api.applyView(e.target.value); } }}
          options={[{ value: '', label: views.length ? 'Apply saved view…' : 'No saved views' }, ...views.map((v) => ({ value: v, label: v }))]} />
        <Field label="Save as:">{(id) => <input id={id} className="control" style={{ width: 150 }} placeholder="View name" value={viewName} onChange={(e) => setViewName(e.target.value)} />}</Field>
        <Btn disabled={!viewName.trim()} onClick={() => { api?.saveView(viewName); setViews(api?.listViews().map((v) => v.name) ?? []); setViewName(''); }}>Save view</Btn>
        {undoState.selected > 0 && (
          <>
            <span className="toolbar-sep" aria-hidden="true" />
            <strong aria-live="polite">{undoState.selected.toLocaleString()} selected</strong>
            <Btn onClick={() => { setChartSource('selection'); if (layout === 'hidden') setLayout('beside'); }}>Chart selected rows</Btn>
            <Btn onClick={() => api?.copySelectedRowsToClipboard({ includeHeaders: true })}>Copy rows</Btn>
            <Btn variant="danger" onClick={cancelSelected}>Mark cancelled</Btn>
            <Btn variant="ghost" onClick={() => api?.deselectAll()}>Clear selection</Btn>
          </>
        )}
      </div>

      <div>
        <form className="ask" onSubmit={(e) => { e.preventDefault(); applyAsk(); }} role="search" aria-label="Ask the grid">
          <label htmlFor="ask-input" className="field-label">Ask the grid:</label>
          <input id="ask-input" className="control" maxLength={300} value={ask} onChange={(e) => setAsk(e.target.value)}
            placeholder={'Commands or questions, e.g. "only EMEA", "losing trades", "group by desk", "which desk made the most money?"'} />
          <Btn type="submit" variant="primary">Apply</Btn>
          <Btn onClick={undoView} disabled={!history.current.length}>Undo view</Btn>
        </form>
        <div className="chip-row" style={{ marginTop: 8 }}>
          {['Only EMEA', 'Losing trades', 'Sort by pnl desc', 'Group by desk', 'Which desk made the most money?', 'Total pnl by region', 'Reset view'].map((c) => (
            <button key={c} type="button" className="chip" onClick={() => { setAsk(c); applyAsk(c); }}>{c}</button>
          ))}
        </div>
        {askResult && <p className={`ask-result ${askResult.ok ? '' : 'is-error'}`} role="status">{askResult.text}</p>}
      </div>

      <div className={`blotter ${layout === 'beside' ? 'chart-beside' : ''}`}>
        <div>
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
              statusBar
              sideBar={{ toolPanels: ['columns', 'filters'] }}
              rowGroupPanelShow="always"
              gridKey="trades"
              ariaLabel="Trades"
              onChartRequest={({ source: s }) => { setChartSource('selection'); if (layout === 'hidden') setLayout('beside'); void s; }}
            />
          </div>
          <p className="hint">Drag the ⋮⋮ handle to reorder rows (clear sorting and filters first) · Alt+Shift+↑/↓ moves the focused row · drag across cells for Sum/Avg in the status bar · right-click for more.</p>
        </div>
        {layout !== 'hidden' && (
          <section className="panel" aria-labelledby="pnl-chart-t">
            <div className="panel-head"><h2 id="pnl-chart-t">{measure === 'pnl' ? 'P&L' : 'Notional'} by {chartBy}</h2></div>
            <ChartToolbar value={chartType} onChange={setChartType} types={['column', 'bar', 'line', 'area', 'pie', 'donut', 'treemap', 'funnel', 'radar']}>
              <select className="agc-control" aria-label="Measure" value={measure} onChange={(e) => setMeasure(e.target.value as 'pnl' | 'notional')}>
                <option value="pnl">P&L</option><option value="notional">Notional</option>
              </select>
              <select className="agc-control" aria-label="Group chart by" value={chartBy} onChange={(e) => setChartBy(e.target.value as typeof chartBy)}>
                <option value="desk">By desk</option><option value="region">By region</option><option value="currency">By currency</option><option value="trader">By trader</option>
              </select>
              <select className="agc-control" aria-label="Chart rows" value={chartSource} onChange={(e) => setChartSource(e.target.value as 'filtered' | 'selection')}>
                <option value="filtered">Filtered rows</option><option value="selection">Selected rows</option>
              </select>
              <button type="button" className="agc-control agc-btn" onClick={() => setLayout(layout === 'beside' ? 'below' : 'beside')}>{layout === 'beside' ? 'Move below' : 'Move beside'}</button>
              <button type="button" className="agc-control agc-btn" onClick={() => setLayout('hidden')}>Hide chart</button>
            </ChartToolbar>
            <div ref={chartHost} />
          </section>
        )}
      </div>
      {layout === 'hidden' && <div><Btn onClick={() => setLayout('beside')}>Show P&L chart</Btn></div>}
    </div>
  );
}
