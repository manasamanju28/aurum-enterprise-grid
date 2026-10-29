import { memo, useEffect, useMemo, useState } from 'react';
import { CrossFilterState, runQuery, formatKpi, kpiDelta, compact, type WidgetConfig, type CrossFilter, type Agg, type LayoutItem } from '@aurum-grid/dashboard';
import { generateInsights, answerQuestion, inferSchema } from '@aurum-grid/ai';
import { recommendCharts, type ChartType } from '@aurum-grid/charts';
import type { ColDef } from '@aurum-grid/core';
import { PageHeader, Btn, Select, ChartView, ChartStudioView, GridView, Kpi, Empty, Panel, Ctl, Tabs, Icon } from '../components';
import { useBoard, BoardGrid, BoardToolbar, FilterChips } from '../board';
import { usePageMarkdown } from '../ai-context';
import { makeTrades, REGIONS, monthlyPnl, type Trade } from '../data';

type Row = Trade & { notional: number; month: string; filled: number; tradeCount: number } & Record<string, unknown>;

const DIMENSIONS = [
  { value: 'desk', label: 'Desk' }, { value: 'region', label: 'Region' }, { value: 'currency', label: 'Currency' },
  { value: 'trader', label: 'Trader' }, { value: 'status', label: 'Status' }, { value: 'month', label: 'Month' }, { value: 'instrument', label: 'Instrument' },
];
const MEASURES = [{ value: 'pnl', label: 'P&L' }, { value: 'notional', label: 'Notional' }, { value: 'quantity', label: 'Quantity' }, { value: 'price', label: 'Price' }, { value: 'count', label: 'Trade count' }];
const labelOf = (list: Array<{ value: string; label: string }>, v: string) => list.find((x) => x.value === v)?.label ?? v;
const FILLED = new Set(['Confirmed', 'Settled']);

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'k-pnl', type: 'kpi', title: 'Total P&L', props: { measure: 'pnl', format: 'currency' } },
  { id: 'k-trades', type: 'kpi', title: 'Trades', props: { measure: 'count', format: 'number' } },
  { id: 'k-filled', type: 'kpi', title: 'Filled trades', props: { measure: 'filled', format: 'number' } },
  { id: 'k-price', type: 'kpi', title: 'Average price', props: { measure: 'avgPrice', format: 'number' } },
  { id: 'c-monthly', type: 'chart', title: 'Monthly P&L with forecast', props: { kind: 'monthly' } },
  { id: 'ai-ins', type: 'insights', title: 'AI insights' },
  { id: 'c-deskregion', type: 'chart', title: 'P&L by desk and region', props: { kind: 'deskRegion', chartType: 'stackedColumn' } },
  { id: 'c-status', type: 'chart', title: 'Trades by status', props: { dimension: 'status', measure: 'count', agg: 'count', chartType: 'donut' } },
  { id: 'c-ccy', type: 'chart', title: 'Notional by currency', props: { dimension: 'currency', measure: 'notional', agg: 'sum', chartType: 'nightingale' } },
  { id: 'c-waterfall', type: 'chart', title: 'P&L bridge by desk', props: { dimension: 'desk', measure: 'pnl', agg: 'sum', chartType: 'waterfall' } },
  { id: 'c-heat', type: 'chart', title: 'Desk × region heatmap', props: { kind: 'deskRegion', chartType: 'heatmap' } },
  { id: 'c-fill', type: 'chart', title: 'Fill rate vs 60% target', props: { kind: 'fill' } },
  { id: 'c-cum', type: 'chart', title: 'Cumulative P&L by desk', props: { kind: 'cumulative' } },
  { id: 'c-traders', type: 'chart', title: 'Top traders by P&L', props: { dimension: 'trader', measure: 'pnl', agg: 'sum', chartType: 'bar', limit: 10 } },
  { id: 'c-box', type: 'chart', title: 'P&L distribution by desk', props: { kind: 'distribution' } },
  { id: 'c-instr', type: 'chart', title: 'Notional by instrument', props: { dimension: 'instrument', measure: 'notional', agg: 'sum', chartType: 'treemap', limit: 14 } },
  { id: 'x-explorer', type: 'explorer', title: 'Data explorer', props: { dimension: 'region', measure: 'notional', agg: 'sum', chartType: 'column' } },
  { id: 'g-largest', type: 'grid', title: 'Largest trades' },
];
const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: 'k-pnl', x: 0, y: 0, w: 3, h: 3, minH: 2, minW: 2 }, { i: 'k-trades', x: 3, y: 0, w: 3, h: 3, minH: 2, minW: 2 },
  { i: 'k-filled', x: 6, y: 0, w: 3, h: 3, minH: 2, minW: 2 }, { i: 'k-price', x: 9, y: 0, w: 3, h: 3, minH: 2, minW: 2 },
  { i: 'c-monthly', x: 0, y: 3, w: 8, h: 6, minW: 4, minH: 5 }, { i: 'ai-ins', x: 8, y: 3, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-deskregion', x: 0, y: 9, w: 5, h: 6, minW: 4, minH: 5 }, { i: 'c-status', x: 5, y: 9, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-ccy', x: 9, y: 9, w: 3, h: 6, minW: 3, minH: 4 },
  { i: 'c-waterfall', x: 0, y: 15, w: 4, h: 6, minW: 3, minH: 4 }, { i: 'c-heat', x: 4, y: 15, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-fill', x: 8, y: 15, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-cum', x: 0, y: 21, w: 8, h: 6, minW: 4, minH: 5 }, { i: 'c-traders', x: 8, y: 21, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-box', x: 0, y: 27, w: 6, h: 6, minW: 4, minH: 4 }, { i: 'c-instr', x: 6, y: 27, w: 6, h: 6, minW: 3, minH: 4 },
  { i: 'x-explorer', x: 0, y: 33, w: 6, h: 8, minW: 4, minH: 6 }, { i: 'g-largest', x: 6, y: 33, w: 6, h: 8, minW: 4, minH: 4 },
];

type TabId = 'overview' | 'breakdown' | 'trends' | 'explore';
/** Widgets are split across tabs so each view answers one question. */
const TABS: Array<{ id: TabId; label: string; desc: string; ids: string[] }> = [
  { id: 'overview', label: 'Overview', desc: 'Headline numbers, the monthly trend and what AI noticed.', ids: ['k-pnl', 'k-trades', 'k-filled', 'k-price', 'c-monthly', 'ai-ins'] },
  { id: 'breakdown', label: 'Breakdown', desc: 'Where P&L and volume come from — by desk, region, status and currency.', ids: ['c-deskregion', 'c-status', 'c-ccy', 'c-waterfall', 'c-heat', 'c-fill'] },
  { id: 'trends', label: 'Trends & risk', desc: 'How P&L builds up over time, who drives it and how spread out it is.', ids: ['c-cum', 'c-traders', 'c-box', 'c-instr'] },
  { id: 'explore', label: 'Explore data', desc: 'Slice the data any way you like and inspect the largest trades.', ids: ['x-explorer', 'g-largest'] },
];
const tabDefaults = (ids: string[]) => ({
  widgets: DEFAULT_WIDGETS.filter((w) => ids.includes(w.id)),
  layout: compact(DEFAULT_LAYOUT.filter((l) => ids.includes(l.i)).map((l) => ({ ...l, y: l.y }))),
});

const gridCols: ColDef<Row>[] = [
  { field: 'tradeId', headerName: 'Trade', width: 110 }, { field: 'desk', width: 105 }, { field: 'trader', width: 115 },
  { field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 110, valueFormatter: (p) => formatKpi(p.value as number, 'number', { decimals: 0 }), cellClassRules: { 'num-pos': (p) => (p.value as number) > 0, 'num-neg': (p) => (p.value as number) < 0 } },
  { field: 'notional', type: 'numericColumn', width: 110, valueFormatter: (p) => formatKpi(p.value as number, 'compact') },
];

function aggregate(rows: Row[], dimension: string, measure: string, agg: Agg, opts: { sortByKey?: boolean; limit?: number } = {}) {
  return runQuery(rows, {
    groupBy: [dimension],
    measures: [measure === 'count' ? { field: 'tradeId', agg: 'count', as: 'value' } : { field: measure, agg, as: 'value' }],
    sort: [opts.sortByKey ? { field: dimension, dir: 'asc' } : { field: 'value', dir: 'desc' }],
    limit: opts.limit ?? (opts.sortByKey ? 36 : 12),
  });
}

function kpiValue(rows: Row[], measure: string): number {
  if (measure === 'count') return rows.length;
  if (measure === 'filled') return rows.filter((r) => FILLED.has(r.status)).length;
  if (measure === 'avgPrice') return rows.length ? rows.reduce((s, r) => s + r.price, 0) / rows.length : 0;
  return rows.reduce((s, r) => s + (Number(r[measure]) || 0), 0);
}

interface WidgetProps {
  w: WidgetConfig;
  rows: Row[];
  editing: boolean;
  periods: { curFrom: string; prevFrom: string };
  selected: string;
  cf: CrossFilterState;
  updateProps: (id: string, patch: Record<string, unknown>) => void;
}

const Widget = memo(function Widget({ w, rows, periods, selected, cf, updateProps }: WidgetProps) {
  const p = (w.props ?? {}) as Record<string, any>;
  switch (w.type) {
    case 'kpi': {
      const cur = rows.filter((r) => r.tradeDate >= periods.curFrom);
      const prev = rows.filter((r) => r.tradeDate >= periods.prevFrom && r.tradeDate < periods.curFrom);
      const v = kpiValue(rows, p.measure);
      const delta = kpiDelta(kpiValue(cur, p.measure), kpiValue(prev, p.measure));
      const sub = p.measure === 'filled' ? `${rows.length ? ((v / rows.length) * 100).toFixed(0) : 0}% of ${rows.length.toLocaleString()} trades` : `${rows.length.toLocaleString()} trades in view`;
      const byMonth = new Map<string, Row[]>();
      for (const r of rows) (byMonth.get(r.month) ?? byMonth.set(r.month, []).get(r.month)!).push(r);
      const spark = [...byMonth.keys()].sort().map((m) => kpiValue(byMonth.get(m)!, p.measure));
      return <Kpi bare label={sub} value={formatKpi(v, p.format, { currency: 'GBP' })} delta={delta} spark={spark} />;
    }
    case 'chart': {
      if (p.kind === 'monthly') {
        const data = monthlyPnl(rows);
        return (
          <ChartView options={{
            type: 'line', data, categoryKey: 'month', series: [{ key: 'pnl', name: 'P&L' }], height: 'fill', forecast: 3, trendline: true, highlights: true,
            referenceLines: [{ value: 0, label: 'Break-even' }], valueFormat: (n) => formatKpi(n, 'compact'), legend: true,
          }} />
        );
      }
      if (p.kind === 'fill') {
        const filled = rows.filter((r) => FILLED.has(r.status)).length;
        const rate = rows.length ? Math.round((filled / rows.length) * 1000) / 10 : 0;
        return (
          <ChartView options={{
            type: 'gauge', data: [{ label: 'Fill rate', value: rate }], categoryKey: 'label', series: [{ key: 'value', name: 'Fill rate %' }], max: 100, target: 60, height: 'fill',
            thresholds: [{ from: 0, to: 40, tone: 'bad', label: 'Below plan' }, { from: 40, to: 60, tone: 'warn', label: 'Watch' }, { from: 60, to: 100, tone: 'good', label: 'On target' }],
            valueFormat: (n) => `${n.toFixed(1)}%`,
          }} />
        );
      }
      if (p.kind === 'cumulative') {
        const months = [...new Set(rows.map((r) => r.month))].sort();
        const desks = [...new Set(rows.map((r) => r.desk))].sort();
        const run: Record<string, number> = Object.fromEntries(desks.map((d) => [d, 0]));
        const data = months.map((m) => {
          for (const r of rows) if (r.month === m) run[r.desk] += r.pnl;
          return { month: m, ...Object.fromEntries(desks.map((d) => [d, Math.max(0, run[d])])) };
        });
        return <ChartView options={{ type: 'stackedArea', data, categoryKey: 'month', series: desks.map((d) => ({ key: d, name: d })), height: 'fill', valueFormat: (n) => formatKpi(n, 'compact'), emptyText: 'No trades match the current filters' }} />;
      }
      if (p.kind === 'distribution') {
        return <ChartView options={{ type: 'boxPlot', data: rows, categoryKey: 'desk', series: [{ key: 'pnl', name: 'P&L per trade' }], height: 'fill', valueFormat: (n) => formatKpi(n, 'compact'), emptyText: 'No trades match the current filters' }} />;
      }
      if (p.kind === 'deskRegion') {
        const desks = [...new Set(rows.map((r) => r.desk))].sort();
        const data = desks.map((d) => {
          const o: Record<string, unknown> = { desk: d };
          for (const reg of REGIONS) o[reg] = rows.filter((r) => r.desk === d && r.region === reg).reduce((s, r) => s + r.pnl, 0);
          return o;
        });
        return (
          <ChartView options={{
            type: (p.chartType as ChartType) ?? 'column', data, categoryKey: 'desk', series: REGIONS.map((r) => ({ key: r, name: r })), height: 'fill', valueFormat: (n) => formatKpi(n, 'compact'),
            selectedCategory: cf.selectedFor('desk')[0] ?? null, onPointClick: (pt) => cf.toggle('desk', pt.category, w.id), emptyText: 'No trades match the current filters',
          }} />
        );
      }
      const data = aggregate(rows, p.dimension, p.measure, p.agg ?? 'sum', { sortByKey: p.dimension === 'month', limit: p.limit });
      return (
        <div className="widget-chart">
          {p.note && <p className="widget-note">{p.note}</p>}
          <ChartView options={{
            type: p.chartType as ChartType, data, categoryKey: p.dimension, height: 'fill',
            series: [{ key: 'value', name: labelOf(MEASURES, p.measure) }], legend: ['donut', 'pie', 'nightingale'].includes(p.chartType),
            valueFormat: (n) => formatKpi(n, 'compact'),
            selectedCategory: selected || null,
            onPointClick: p.dimension === 'month' ? undefined : (pt) => cf.toggle(p.dimension, pt.category, w.id),
            emptyText: 'No trades match the current filters',
          }} />
        </div>
      );
    }
    case 'insights': {
      const ins = generateInsights(rows, inferSchema(rows.slice(0, 4000)), 6).filter((i) => i.kind !== 'kpi').slice(0, 4);
      return ins.length
        ? <ul className="insight-list">{ins.map((i) => <li key={i.title}><strong>{i.title}</strong><span>{i.detail}</span></li>)}</ul>
        : <Empty>No insights for the current filters.</Empty>;
    }
    case 'grid':
      return (
        <GridView<Row> height="100%" columnDefs={gridCols} rowData={rows} getRowId={({ data }) => data.tradeId}
          defaultColDef={{ sortable: true, resizable: true, flex: 1, minWidth: 90 }} ariaLabel={w.title} rowBuffer={4}
          onGridReady={(e) => e.api.setSortModel([{ colId: 'pnl', sort: 'desc' }])} />
      );
    case 'text':
      return <p className="note" style={{ margin: 0 }}>{p.text}</p>;
    case 'explorer': {
      const data = aggregate(rows, p.dimension, p.measure, p.agg, { sortByKey: p.dimension === 'month' });
      return (
        <div className="explorer">
          <div className="toolbar">
            <Select label="By:" value={p.dimension} onChange={(e) => updateProps(w.id, { dimension: e.target.value })} options={DIMENSIONS} />
            <Select label="Measure:" value={p.measure} onChange={(e) => updateProps(w.id, { measure: e.target.value })} options={MEASURES} />
            <Select label="Agg:" value={p.agg} onChange={(e) => updateProps(w.id, { agg: e.target.value })} options={['sum', 'avg', 'min', 'max', 'count'].map((a) => ({ value: a, label: a }))} />
          </div>
          <div className="explorer-chart">
            <ChartStudioView options={{ type: p.chartType, data, categoryKey: p.dimension, series: [{ key: 'value', name: `${p.agg} ${labelOf(MEASURES, p.measure)}` }], height: 'fill', legend: false, valueFormat: (n) => formatKpi(n, 'compact') }}
              types={['column', 'bar', 'line', 'area', 'pie', 'donut', 'treemap', 'funnel']} tools={['explain', 'bestFit', 'data', 'svg', 'png']} fileName={`explorer-${p.dimension}`}
              onChange={(o) => o.type !== p.chartType && updateProps(w.id, { chartType: o.type })} />
          </div>
        </div>
      );
    }
  }
  return null;
});

export default function FinanceDashboardPage() {
  const base = useMemo<Row[]>(() => makeTrades(8000, 21).map((t) => ({ ...t, notional: t.quantity * t.price, month: t.tradeDate.slice(0, 7), filled: FILLED.has(t.status) ? 1 : 0, tradeCount: 1 })), []);
  const boards = {
    overview: useBoard('finance.v4.overview', tabDefaults(TABS[0].ids)),
    breakdown: useBoard('finance.v4.breakdown', tabDefaults(TABS[1].ids)),
    trends: useBoard('finance.v4.trends', tabDefaults(TABS[2].ids)),
    explore: useBoard('finance.v4.explore', tabDefaults(TABS[3].ids)),
  };
  const [tab, setTab] = useState<TabId>('overview');
  const board = boards[tab];
  const allWidgets = useMemo(() => Object.values(boards).flatMap((b) => b.widgets), [boards.overview.widgets, boards.breakdown.widgets, boards.trends.widgets, boards.explore.widgets]);
  const cf = useMemo(() => new CrossFilterState(), []);
  const [filters, setFilters] = useState<CrossFilter[]>([]);
  const [region, setRegion] = useState('');
  const [editing, setEditing] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [generated, setGenerated] = useState<Array<{ title: string; why: string }>>([]);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);
  useEffect(() => cf.subscribe(setFilters), [cf]);

  const globalRows = useMemo(() => base.filter((r) => !region || r.region === region), [base, region]);
  const rowsById = useMemo(() => new Map(allWidgets.map((w) => [w.id, cf.apply(globalRows, w.id)])), [globalRows, filters, allWidgets, cf]);
  const periods = useMemo(() => {
    const latest = globalRows.reduce((m, r) => (r.tradeDate > m ? r.tradeDate : m), '2026-01-01');
    const t = Date.parse(latest);
    const d = (n: number) => new Date(t - n * 86_400_000).toISOString().slice(0, 10);
    return { curFrom: d(90), prevFrom: d(180) };
  }, [globalRows]);
  const updateProps = useMemo(() => (id: string, patch: Record<string, unknown>) => board.setWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, props: { ...w.props, ...patch } } : w))), [board.setWidgets]);

  usePageMarkdown(() => {
    const total = kpiValue(cf.apply(globalRows), 'pnl');
    return `Trading overview dashboard. Region: ${region || 'all'}. Cross-filters: ${filters.map((f) => `${f.field}=${f.values.join('/')}`).join(', ') || 'none'}. Total P&L in view: ${formatKpi(total, 'currency', { currency: 'GBP' })}. Tab: ${tab}. Widgets: ${board.widgets.map((w) => w.title).join(', ')}.`;
  });

  /** "Generate with AI": choose a chart for the request and explain why. */
  const generate = (text = prompt) => {
    const q = text.trim();
    if (!q) return;
    const ans = answerQuestion(q, globalRows);
    if (!ans.ok || !ans.chart) {
      setMessage({ text: `${ans.text} Try "P&L by desk", "trades by status" or "average price by currency".`, tone: 'error' });
      return;
    }
    const spec = ans.chart;
    const dimension = spec.categoryKey;
    const measure = spec.series[0].key === 'count' ? 'count' : spec.series[0].key;
    const agg: Agg = /average/i.test(spec.title) ? 'avg' : /minimum/i.test(spec.title) ? 'min' : /maximum/i.test(spec.title) ? 'max' : measure === 'count' ? 'count' : 'sum';
    const sample = aggregate(globalRows, dimension, measure, agg, { sortByKey: dimension === 'month' });
    const recs = recommendCharts(sample, dimension, ['value']).filter((r) => ['column', 'bar', 'line', 'area', 'donut', 'pie', 'treemap', 'waterfall'].includes(r.type));
    const best = recs[0];
    const chartType = (best?.type ?? spec.type) as ChartType;
    const why = `${best ? `${best.label} (score ${best.score}): ${best.reason}` : spec.rationale} Data: ${ans.rationale}${recs[1] ? ` Runner-up: ${recs[1].label} (${recs[1].score}).` : ''}`;
    const id = `ai-${Date.now().toString(36)}`;
    const title = spec.title.replace(/^Total /, '');
    board.addWidget({ id, type: 'chart', title, props: { dimension, measure, agg, chartType, note: `Generated by AI · ${best?.reason ?? spec.rationale}` } }, { w: 6, h: 6, minW: 3, minH: 4 });
    setGenerated((g) => [{ title, why }, ...g].slice(0, 5));
    setMessage({ text: `Added "${title}" at the end of the ${TABS.find((t) => t.id === tab)?.label} tab. ${ans.text}`, tone: 'ok' });
    setPrompt('');
  };

  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="stack">
      <PageHeader title="Trading overview" actions={<BoardToolbar board={board} editing={editing} setEditing={setEditing} />}>
        {base.length.toLocaleString()} trades. Click a bar or slice to filter every other widget.
      </PageHeader>

      <div className="cols-2 dash-controls">
        <Panel id="dash-filter" title={<><Icon name="filter" />Filters</>} description="Narrow every widget at once. Clicking a chart adds a filter here too.">
          <div className="ctl-row">
            <Ctl label="Region">{(id) => (
              <select id={id} className="control" value={region} onChange={(e) => setRegion(e.target.value)} data-testid="region-filter" style={{ minWidth: 180 }}>
                {[{ value: '', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r, label: r }))].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            )}</Ctl>
            <span className="ctl grow-ctl">
              <span className="ctl-label">Active chart filters</span>
              <FilterChips cf={cf} filters={filters} label={(f) => labelOf(DIMENSIONS, f)} />
            </span>
          </div>
        </Panel>
        <Panel id="dash-ai" title={<><Icon name="sparkle" />Build a widget with AI</>} description="Describe a chart; AI picks the best type and adds it to this tab.">
          <form className="ask-form" onSubmit={(e) => { e.preventDefault(); generate(); }} aria-label="Generate a widget with AI">
            <span className="field-icon ask-field">
              <Icon name="sparkle" />
              <input className="control" maxLength={300} placeholder='e.g. "P&L by desk"' value={prompt} onChange={(e) => setPrompt(e.target.value)} aria-label="Build a widget:" />
            </span>
            <Btn type="submit" variant="primary" disabled={!prompt.trim()}>Generate with AI</Btn>
          </form>
          <div className="ask-try">
            <span className="ctl-label">Try</span>
            <div className="chip-row">
              {['P&L by desk', 'Trades by status', 'Average price by currency', 'P&L over time'].map((c) => (
                <button key={c} type="button" className="chip" onClick={() => generate(c)}>{c}</button>
              ))}
            </div>
          </div>
          {message && <p className={`ask-result ${message.tone === 'error' ? 'is-error' : ''}`} role="status">{message.text}</p>}
          {generated.length > 0 && (
            <details className="rationale">
              <summary>Why these widgets were chosen</summary>
              <ul>{generated.map((g) => <li key={g.title + g.why}><strong>{g.title}</strong> — {g.why}</li>)}</ul>
            </details>
          )}
        </Panel>
      </div>

      <div>
        <Tabs label="Dashboard views" tabs={TABS.map((t) => ({ id: t.id, label: t.label, count: boards[t.id].widgets.length }))} value={tab} onChange={(t) => { setTab(t); setEditing(false); }} />
        <p className="hint-line tab-desc">{current.desc}</p>
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        <BoardGrid key={tab} board={board} editing={editing} render={(w) => (
          <Widget w={w} rows={rowsById.get(w.id) ?? globalRows} editing={editing} periods={periods}
            selected={w.type === 'chart' ? cf.selectedFor(String(w.props?.dimension ?? '')).join('|') : ''} cf={cf} updateProps={updateProps} />
        )} />
      </div>
    </div>
  );
}
