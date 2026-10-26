import { useCallback, useMemo, useState } from 'react';
import type { ColDef, Grid } from '@aurum-grid/core';
import { planCleaning, applyCleaning, inferSchema, dataQuality, type CleaningPlan, type CleaningRule, type Row } from '@aurum-grid/ai';
import { recommendCharts, type ChartOptions, type ChartType } from '@aurum-grid/charts';
import { formatKpi } from '@aurum-grid/dashboard';
import { PageHeader, Panel, GridView, ChartStudioView, ChartView, Btn, StatusPill } from '../components';
import { CopilotPanel } from '../copilot-panel';
import { useAi, usePageMarkdown } from '../ai-context';
import { makeTrades, makeMessyOrders, monthlyPnl, DESKS, type Order } from '../data';

const compact = (n: number) => formatKpi(n, 'compact');

const orderCols: ColDef<Order>[] = [
  { field: 'order', headerName: 'Order', width: 100, pinned: 'left' },
  { field: 'customer', width: 170, filter: 'text', editable: true },
  { field: 'region', width: 110, filter: 'set', editable: true },
  { field: 'product', width: 140, filter: 'text', editable: true },
  { field: 'quantity', width: 110, editable: true, cellClassRules: { 'cell-warn': (p) => typeof p.value === 'string' } },
  { field: 'price', width: 110, editable: true, cellClassRules: { 'cell-warn': (p) => typeof p.value === 'string' } },
  { field: 'trader', width: 140, filter: 'text', editable: true, cellClassRules: { 'cell-warn': (p) => p.value == null || String(p.value).trim() === '' } },
];

function ChartCard({ title, blurb, children }: { title: string; blurb: string; children: React.ReactNode }) {
  return (
    <article className="chart-card">
      <header>
        <h3>{title}</h3>
        <p>{blurb}</p>
      </header>
      {children}
    </article>
  );
}

export default function AiLabPage() {
  const ai = useAi();
  const trades = useMemo(() => makeTrades(6000, 5), []);

  /* ---------- chart gallery data ---------- */
  const monthly = useMemo(() => monthlyPnl(trades).slice(-12), [trades]);
  const funnel = useMemo(() => {
    const total = trades.length;
    const booked = trades.filter((t) => t.status !== 'Cancelled').length;
    const confirmed = trades.filter((t) => t.status === 'Confirmed' || t.status === 'Settled').length;
    const settled = trades.filter((t) => t.status === 'Settled').length;
    return [{ stage: 'Orders received', n: total }, { stage: 'Booked', n: booked }, { stage: 'Confirmed', n: confirmed }, { stage: 'Settled', n: settled }];
  }, [trades]);
  const fillRate = useMemo(() => Math.round((trades.filter((t) => t.status === 'Confirmed' || t.status === 'Settled').length / trades.length) * 1000) / 10, [trades]);
  const scorecard = useMemo(() => {
    const metrics = ['pnl', 'trades', 'notional', 'winRate'] as const;
    const byDesk = DESKS.map((d) => {
      const ts = trades.filter((t) => t.desk === d);
      return { desk: d, pnl: ts.reduce((s, t) => s + t.pnl, 0), trades: ts.length, notional: ts.reduce((s, t) => s + t.quantity * t.price, 0), winRate: ts.filter((t) => t.pnl > 0).length / Math.max(1, ts.length) };
    });
    // radar: one axis per metric, one series per desk (normalised so units compare)
    return {
      data: metrics.map((m) => ({ metric: m === 'pnl' ? 'P&L' : m === 'winRate' ? 'Win rate' : m === 'trades' ? 'Trades' : 'Notional', ...Object.fromEntries(byDesk.map((d) => [d.desk, Math.max(0, d[m])])) })),
      series: DESKS.slice(0, 4).map((d) => ({ key: d, name: d })),
    };
  }, [trades]);
  const treemap = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of trades) m.set(t.instrument, (m.get(t.instrument) ?? 0) + t.quantity * t.price);
    return [...m].map(([instrument, notional]) => ({ instrument, notional })).sort((a, b) => b.notional - a.notional).slice(0, 14);
  }, [trades]);

  /* ---------- recommender ---------- */
  const deskData = useMemo(() => DESKS.map((d) => {
    const ts = trades.filter((t) => t.desk === d);
    return { desk: d, pnl: ts.reduce((s, t) => s + t.pnl, 0), trades: ts.length };
  }), [trades]);
  const recs = useMemo(() => recommendCharts(deskData, 'desk', ['pnl', 'trades']).slice(0, 6), [deskData]);
  const [recType, setRecType] = useState<ChartType>('combo');
  const recOptions = useMemo<ChartOptions>(() => ({
    type: recType, data: deskData, categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L' }, { key: 'trades', name: 'Trades' }],
    secondaryAxis: recType === 'combo' || recType === 'column' || recType === 'line' ? ['trades'] : undefined, height: 300, valueFormat: compact, legend: true,
  }), [recType, deskData]);

  /* ---------- data quality example ---------- */
  const [orders, setOrders] = useState<Order[]>(() => makeMessyOrders());
  const [api, setApi] = useState<Grid<Order> | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [panelOpen, setPanelOpen] = useState(true);
  const issues = useMemo(() => dataQuality(orders as unknown as Row[], inferSchema(orders as unknown as Row[])).filter((q) => q.severity !== 'info').length, [orders]);
  const getRows = useCallback(() => orders as unknown as Row[], [orders]);
  const onApplyCleaning = useCallback((plan: CleaningPlan, rules: CleaningRule[]) => {
    const before = orders;
    const res = applyCleaning(orders as unknown as Row[], plan, rules);
    const next = res.rows as unknown as Order[];
    setOrders(next);
    api?.setGridOption('rowData', next);
    setDataVersion((v) => v + 1);
    return {
      summary: `Fixed ${res.appliedFixes} cell${res.appliedFixes === 1 ? '' : 's'} and removed ${res.removedRows} duplicate row${res.removedRows === 1 ? '' : 's'}.`,
      undo: () => {
        setOrders(before);
        api?.setGridOption('rowData', before);
        setDataVersion((v) => v + 1);
      },
    };
  }, [orders, api]);
  void planCleaning;

  usePageMarkdown(() => `AI Lab. Provider: ${ai.activeLabel}. Raw rows are never sent. Fill rate ${fillRate}%. Chart recommender for P&L and trade count by desk: ${recs.map((r) => `${r.type} ${r.score}%`).join(', ')}. Data-quality example: ${orders.length} messy orders with ${issues} issues to review.`);

  const local = ai.activeId === 'local';

  return (
    <div className="stack">
      <PageHeader title="AI Lab" actions={<StatusPill tone={local ? 'ok' : 'warn'}>{local ? 'Local rules active' : `Gateway: ${ai.activeLabel}`}</StatusPill>}>
        Charts with forecasts and annotations, a chart recommender, and AI agents that check and clean data with your approval.
      </PageHeader>

      <div className={`notice ${local ? 'notice-info' : ''}`} role="note" data-testid="ai-mode">
        {local ? (
          <><strong>Local deterministic rules are active.</strong> Every answer, insight and fix on this page is computed in your browser. Nothing is sent anywhere. Add a secure server gateway from <em>AI Options</em> in the header to use a model.</>
        ) : (
          <><strong>Secure gateway active: {ai.activeLabel}.</strong> Questions are sent with an aggregate summary (field names, totals, category counts{ai.policy.samplesPerField ? ', plus redacted sample values' : ''}). Raw rows are never sent. Model keys stay on your server. Switch back to Local rules any time from <em>AI Options</em>.</>
        )}
      </div>

      <section aria-labelledby="gallery-t" className="stack" style={{ gap: 12 }}>
        <h2 id="gallery-t" className="section-title">Chart gallery</h2>
        <div className="chart-gallery">
          <ChartCard title="Monthly P&L with 3-month forecast" blurb="Trend line, automatic high/low highlights and a break-even reference line. The shaded band is the 95% forecast range.">
            <ChartStudioView options={{ type: 'line', data: monthly, categoryKey: 'month', series: [{ key: 'pnl', name: 'P&L' }], height: 280, forecast: 3, trendline: true, highlights: true, referenceLines: [{ value: 0, label: 'Break-even' }], valueFormat: compact }}
              types={['line', 'area', 'column']} tools={['customize', 'data', 'svg', 'png', 'explain', 'trend', 'forecast', 'highlights']} fileName="monthly-pnl" forecastPeriods={3} />
          </ChartCard>
          <ChartCard title="Order funnel" blurb="How many orders survive each stage, with conversion between steps.">
            <ChartStudioView options={{ type: 'funnel', data: funnel, categoryKey: 'stage', series: [{ key: 'n', name: 'Orders' }], height: 280, valueFormat: (n) => n.toLocaleString() }}
              types={['funnel', 'bar', 'column']} tools={['customize', 'data', 'svg', 'png', 'explain']} fileName="order-funnel" />
          </ChartCard>
          <ChartCard title="Fill rate" blurb="Confirmed or settled orders as a share of all orders, against a 60% target with red/amber/green bands.">
            <ChartStudioView options={{ type: 'gauge', data: [{ label: 'Fill rate', value: fillRate }], categoryKey: 'label', series: [{ key: 'value', name: 'Fill rate %' }], max: 100, target: 60,
              thresholds: [{ from: 0, to: 40, tone: 'bad', label: 'Below plan' }, { from: 40, to: 60, tone: 'warn', label: 'Watch' }, { from: 60, to: 100, tone: 'good', label: 'On target' }], height: 280, valueFormat: (n) => `${n.toFixed(1)}%` }}
              types={['gauge']} tools={['customize', 'data', 'svg', 'png', 'explain']} fileName="fill-rate" />
          </ChartCard>
          <ChartCard title="Desk scorecard" blurb="Each axis is normalised to 0–100 so P&L, trade count, notional and win rate compare on one shape.">
            <ChartStudioView options={{ type: 'radar', data: scorecard.data, categoryKey: 'metric', series: scorecard.series, normalize: true, height: 300, legend: true, valueFormat: (n) => n.toFixed(0) }}
              types={['radar', 'column']} tools={['customize', 'data', 'svg', 'png', 'explain']} fileName="desk-scorecard" />
          </ChartCard>
          <ChartCard title="Notional by instrument" blurb="Area is proportional to notional; the largest instruments are top-left.">
            <ChartStudioView options={{ type: 'treemap', data: treemap, categoryKey: 'instrument', series: [{ key: 'notional', name: 'Notional' }], height: 300, valueFormat: compact }}
              types={['treemap', 'bar', 'pie', 'donut']} tools={['customize', 'data', 'svg', 'png', 'explain', 'bestFit']} fileName="notional-treemap" />
          </ChartCard>
        </div>
      </section>

      <Panel title="Chart recommender · P&L and trade count by desk" id="rec">
        <div className="recommender">
          <ol className="rec-list" aria-label="Recommended chart types">
            {recs.map((r) => (
              <li key={r.type}>
                <button type="button" className="rec-item" aria-pressed={recType === r.type} onClick={() => setRecType(r.type)}>
                  <span className="rec-type">{r.type}</span>
                  <span className="rec-score" aria-label={`score ${r.score} percent`}>{r.score}%</span>
                  <span className="rec-bar" aria-hidden="true"><span style={{ width: `${r.score}%` }} /></span>
                  <span className="rec-reason">{r.reason}</span>
                </button>
              </li>
            ))}
            <li>
              <button type="button" className="rec-item" aria-pressed={recType === 'combo'} onClick={() => setRecType('combo')}>
                <span className="rec-type">combo</span><span className="rec-score">—</span>
                <span className="rec-reason">P&L bars with trade count as a line on a right-hand axis — two units, one chart.</span>
              </button>
            </li>
          </ol>
          <div className="rec-preview">
            <ChartView options={recOptions} />
          </div>
        </div>
      </Panel>

      <Panel title="Data quality · messy order data" id="dq" actions={
        <>
          <StatusPill tone={issues ? 'warn' : 'ok'}>{issues ? `${issues} issue type${issues === 1 ? '' : 's'} to review` : 'Clean'}</StatusPill>
          <Btn onClick={() => { const fresh = makeMessyOrders(); setOrders(fresh); api?.setGridOption('rowData', fresh); setDataVersion((v) => v + 1); }}>Reload messy data</Btn>
          {!panelOpen && <Btn variant="primary" onClick={() => setPanelOpen(true)}><span aria-hidden="true">✦</span> Open AI panel</Btn>}
        </>
      }>
        <p className="hint" style={{ marginTop: 0 }}>Inconsistent spellings, stray spaces, numbers stored as text, gaps and duplicate rows. Ask the agent to check quality, review the proposed fixes, approve, and undo if needed.</p>
        <div className={`dq-layout ${panelOpen ? 'has-panel' : ''}`}>
          <div className="grid-frame" style={{ height: 520 }}>
            <GridView<Order> height="100%" onReady={setApi} columnDefs={orderCols} rowData={orders} getRowId={undefined}
              defaultColDef={{ sortable: true, resizable: true, flex: 1, minWidth: 100 }} statusBar ariaLabel="Messy orders" />
          </div>
          {panelOpen && (
            <CopilotPanel title="Data quality" variant="inline" agents={['quality', 'analyst', 'general']} initialAgent="quality" noun="orders" promptKey="ai-lab-quality"
              getRows={getRows} onApplyCleaning={onApplyCleaning} onClose={() => setPanelOpen(false)} dataVersion={dataVersion} />
          )}
        </div>
      </Panel>
    </div>
  );
}
