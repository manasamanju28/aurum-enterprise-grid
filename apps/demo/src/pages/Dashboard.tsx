import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  CrossFilterState, compact, moveItem, resizeItem, addItem, stackLayout, layoutHeight, runQuery, formatKpi, kpiDelta,
  serializeDashboard, parseDashboard, type LayoutItem, type WidgetConfig, type CrossFilter, type KpiFormat, type Agg,
} from '@a-grid/dashboard';
import { generateInsights, answerQuestion } from '@a-grid/ai';
import type { ChartType } from '@a-grid/charts';
import type { ColDef } from '@a-grid/core';
import { PageHeader, Btn, Select, Toggle, ChartView, GridView, ChartToolbar, Kpi, Empty, Field } from '../components';
import { makeTrades, DESKS, REGIONS, type Trade } from '../data';

type Row = Trade & { notional: number; month: string; count: number } & Record<string, unknown>;

const ROW_H = 54;
const GAP = 16;
const STORE = 'a-grid-demo.dashboard';

const DIMENSIONS = [
  { value: 'desk', label: 'Desk' }, { value: 'region', label: 'Region' }, { value: 'currency', label: 'Currency' },
  { value: 'trader', label: 'Trader' }, { value: 'status', label: 'Status' }, { value: 'month', label: 'Month' },
];
const MEASURES = [{ value: 'pnl', label: 'P&L' }, { value: 'notional', label: 'Notional' }, { value: 'quantity', label: 'Quantity' }, { value: 'count', label: 'Trade count' }];
const label = (list: Array<{ value: string; label: string }>, v: string) => list.find((x) => x.value === v)?.label ?? v;

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'k1', type: 'kpi', title: 'Total P&L', props: { measure: 'pnl', format: 'currency' } },
  { id: 'k2', type: 'kpi', title: 'Notional traded', props: { measure: 'notional', format: 'compact' } },
  { id: 'k3', type: 'kpi', title: 'Trades', props: { measure: 'count', format: 'number' } },
  { id: 'k4', type: 'kpi', title: 'Win rate', props: { measure: 'winRate', format: 'percent' } },
  { id: 'c1', type: 'chart', title: 'P&L by desk', props: { dimension: 'desk', measure: 'pnl', agg: 'sum', chartType: 'column' } },
  { id: 'c2', type: 'chart', title: 'Notional by region', props: { dimension: 'region', measure: 'notional', agg: 'sum', chartType: 'donut' } },
  { id: 'c3', type: 'chart', title: 'Monthly P&L', props: { dimension: 'month', measure: 'pnl', agg: 'sum', chartType: 'area', sortByKey: true } },
  { id: 'i1', type: 'insights', title: 'Insights' },
  { id: 'g1', type: 'grid', title: 'Largest trades' },
  { id: 'e1', type: 'explorer', title: 'Data explorer', props: { dimension: 'trader', measure: 'pnl', agg: 'avg', chartType: 'bar' } },
  { id: 't1', type: 'text', title: 'Desk notes', props: { text: 'Rates desk is reviewing the SOFR swap book this week.\nClick any bar or slice to cross-filter every other widget.' } },
];
const DEFAULT_LAYOUT: LayoutItem[] = compact([
  { i: 'k1', x: 0, y: 0, w: 3, h: 2, minH: 2 }, { i: 'k2', x: 3, y: 0, w: 3, h: 2, minH: 2 }, { i: 'k3', x: 6, y: 0, w: 3, h: 2, minH: 2 }, { i: 'k4', x: 9, y: 0, w: 3, h: 2, minH: 2 },
  { i: 'c1', x: 0, y: 2, w: 5, h: 6, minW: 3, minH: 4 }, { i: 'c2', x: 5, y: 2, w: 4, h: 6, minW: 3, minH: 4 }, { i: 'i1', x: 9, y: 2, w: 3, h: 6, minW: 3, minH: 3 },
  { i: 'c3', x: 0, y: 8, w: 7, h: 5, minW: 3, minH: 4 }, { i: 't1', x: 7, y: 8, w: 5, h: 5, minW: 2, minH: 2 },
  { i: 'g1', x: 0, y: 13, w: 7, h: 7, minW: 4, minH: 4 }, { i: 'e1', x: 7, y: 13, w: 5, h: 7, minW: 3, minH: 5 },
]);

const gridCols: ColDef<Row>[] = [
  { field: 'tradeId', headerName: 'Trade', width: 110 },
  { field: 'desk', width: 110 }, { field: 'region', width: 105 }, { field: 'trader', width: 120 },
  { field: 'pnl', headerName: 'P&L', type: 'numericColumn', width: 110, valueFormatter: (p) => formatKpi(p.value as number, 'number', { decimals: 0 }), cellClassRules: { 'num-pos': (p) => (p.value as number) > 0, 'num-neg': (p) => (p.value as number) < 0 } },
  { field: 'notional', type: 'numericColumn', width: 120, valueFormatter: (p) => formatKpi(p.value as number, 'compact') },
];

function aggregate(rows: Row[], dimension: string, measure: string, agg: Agg, sortByKey = false) {
  const res = runQuery(rows, { groupBy: [dimension], measures: [measure === 'count' ? { field: 'tradeId', agg: 'count', as: 'value' } : { field: measure, agg, as: 'value' }], sort: [sortByKey ? { field: dimension, dir: 'asc' } : { field: 'value', dir: 'desc' }], limit: sortByKey ? 24 : 12 });
  return res;
}

function kpiValue(rows: Row[], measure: string): number {
  if (measure === 'count') return rows.length;
  if (measure === 'winRate') {
    const live = rows.filter((r) => r.status !== 'Cancelled');
    return live.length ? live.filter((r) => r.pnl > 0).length / live.length : 0;
  }
  return rows.reduce((s, r) => s + (Number(r[measure as keyof Row]) || 0), 0);
}

interface WidgetBodyProps {
  w: WidgetConfig;
  rows: Row[];
  width: number;
  height: number;
  editing: boolean;
  periods: { curFrom: string; prevFrom: string };
  selected: string;
  cf: CrossFilterState;
  updateProps: (id: string, patch: Record<string, unknown>) => void;
}

const WidgetBody = memo(function WidgetBody({ w, rows, height, editing, periods, selected, cf, updateProps }: WidgetBodyProps) {
    const size = { height };
    const p = (w.props ?? {}) as Record<string, any>;
    const bodyH = size.height - 42 - 20;
    switch (w.type) {
      case 'kpi': {
        const cur = rows.filter((r) => r.tradeDate >= periods.curFrom);
        const prev = rows.filter((r) => r.tradeDate >= periods.prevFrom && r.tradeDate < periods.curFrom);
        let v = kpiValue(rows, p.measure);
        if (p.avg && rows.length) v = v / rows.length;
        const delta = kpiDelta(kpiValue(cur, p.measure), kpiValue(prev, p.measure));
        return <Kpi bare label={`${rows.length.toLocaleString()} trades`} value={formatKpi(v, p.format as KpiFormat, { currency: 'GBP' })} delta={delta} />;
      }
      case 'chart': {
        const data = aggregate(rows, p.dimension, p.measure, p.agg ?? 'sum', p.sortByKey);
        const field = p.dimension as string;
        return (
          <>
            {p.note && <p className="hint" style={{ margin: '0 0 6px' }}>{p.note}</p>}
            <ChartView options={{
              type: p.chartType as ChartType, data, categoryKey: field, height: Math.max(140, bodyH - (p.note ? 24 : 0) - 28),
              series: [{ key: 'value', name: label(MEASURES, p.measure) }], legend: false,
              valueFormat: (n) => formatKpi(n, 'compact'),
              selectedCategory: selected || null,
              onPointClick: field === 'month' ? undefined : (pt) => cf.toggle(field, pt.category, w.id),
              emptyText: 'No rows match the current filters',
            }} />
          </>
        );
      }
      case 'insights': {
        const ins = generateInsights(rows, undefined, 5).filter((i) => i.kind !== 'kpi');
        return ins.length
          ? <ul className="insight-list">{ins.map((i) => <li key={i.title}><strong>{i.title}</strong><span>{i.detail}</span></li>)}</ul>
          : <Empty>No insights for the current filters.</Empty>;
      }
      case 'grid':
        return (
          <div style={{ height: size.height - 44 }}>
            <GridView<Row> height="100%" columnDefs={gridCols} rowData={rows} getRowId={({ data }) => data.tradeId}
              defaultColDef={{ sortable: true, resizable: true, flex: 1, minWidth: 90 }} ariaLabel={w.title} rowBuffer={4}
              onGridReady={(e) => e.api.setSortModel([{ colId: 'pnl', sort: 'desc' }])} />
          </div>
        );
      case 'text':
        return editing
          ? <textarea className="control" aria-label={`${w.title} text`} style={{ width: '100%', height: Math.max(60, bodyH) }} value={p.text ?? ''} onChange={(e) => updateProps(w.id, { text: e.target.value.slice(0, 2000) })} />
          : <p className="note" style={{ margin: 0 }}>{p.text}</p>;
      case 'explorer': {
        const data = aggregate(rows, p.dimension, p.measure, p.agg, p.dimension === 'month');
        return (
          <div className="stack" style={{ gap: 8 }}>
            <div className="toolbar">
              <Select label="By:" value={p.dimension} onChange={(e) => updateProps(w.id, { dimension: e.target.value })} options={DIMENSIONS} />
              <Select label="Measure:" value={p.measure} onChange={(e) => updateProps(w.id, { measure: e.target.value })} options={MEASURES} />
              <Select label="Agg:" value={p.agg} onChange={(e) => updateProps(w.id, { agg: e.target.value })} options={['sum', 'avg', 'min', 'max', 'count'].map((a) => ({ value: a, label: a }))} />
            </div>
            <ChartToolbar value={p.chartType} onChange={(t) => updateProps(w.id, { chartType: t })} types={['column', 'bar', 'line', 'area', 'pie', 'donut', 'treemap', 'funnel']} />
            <ChartView options={{ type: p.chartType, data, categoryKey: p.dimension, series: [{ key: 'value', name: `${p.agg} ${label(MEASURES, p.measure)}` }], height: Math.max(140, bodyH - 96), legend: false, valueFormat: (n) => formatKpi(n, 'compact') }} />
          </div>
        );
      }
    }
  });

export default function DashboardPage() {
  const base = useMemo<Row[]>(() => makeTrades(6000, 21).map((t) => ({ ...t, notional: t.quantity * t.price, month: t.tradeDate.slice(0, 7), count: 1 })), []);
  const [widgets, setWidgets] = useState<WidgetConfig[]>(DEFAULT_WIDGETS);
  const [layout, setLayout] = useState<LayoutItem[]>(DEFAULT_LAYOUT);
  const cf = useMemo(() => new CrossFilterState(), []);
  const [filters, setFilters] = useState<CrossFilter[]>([]);
  const [region, setRegion] = useState('');
  const [desk, setDesk] = useState('');
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [width, setWidth] = useState(1200);
  const host = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'resize'; target: LayoutItem } | null>(null);
  const [hasSaved, setHasSaved] = useState(() => { try { return !!localStorage.getItem(STORE); } catch { return false; } });

  useEffect(() => cf.subscribe(setFilters), [cf]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const globalRows = useMemo(() => base.filter((r) => (!region || r.region === region) && (!desk || r.desk === desk)), [base, region, desk]);
  const rowsById = useMemo(() => new Map(widgets.map((w) => [w.id, cf.apply(globalRows, w.id)])), [globalRows, filters, widgets, cf]);
  // previous-period comparison for KPIs: last 90 days vs the 90 before that
  const periods = useMemo(() => {
    const latest = globalRows.reduce((m, r) => (r.tradeDate > m ? r.tradeDate : m), '2026-01-01');
    const t = Date.parse(latest);
    const d = (n: number) => new Date(t - n * 86_400_000).toISOString().slice(0, 10);
    return { curFrom: d(90), prevFrom: d(180) };
  }, [globalRows]);

  const stacked = width < 760;
  const cols = 12;
  const colW = (width - GAP * (cols - 1)) / cols;
  const shown = stacked ? stackLayout(layout, 1) : layout;
  const px = (it: LayoutItem) => stacked
    ? { left: 0, top: 0, width: width, height: it.h * ROW_H + (it.h - 1) * GAP }
    : { left: it.x * (colW + GAP), top: it.y * (ROW_H + GAP), width: it.w * colW + (it.w - 1) * GAP, height: it.h * ROW_H + (it.h - 1) * GAP };

  /* ---------- drag & resize ---------- */
  const startDrag = (e: ReactPointerEvent, id: string, mode: 'move' | 'resize') => {
    if (!editing || stacked || e.button !== 0) return;
    e.preventDefault();
    const item = layout.find((l) => l.i === id)!;
    const sx = e.clientX;
    const sy = e.clientY;
    let target = { ...item };
    setDrag({ id, mode, target });
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - sx) / (colW + GAP));
      const dy = Math.round((ev.clientY - sy) / (ROW_H + GAP));
      target = mode === 'move'
        ? { ...item, x: Math.max(0, Math.min(cols - item.w, item.x + dx)), y: Math.max(0, item.y + dy) }
        : { ...item, w: Math.max(item.minW ?? 1, Math.min(cols - item.x, item.w + dx)), h: Math.max(item.minH ?? 1, item.h + dy) };
      setDrag({ id, mode, target });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setDrag(null);
      setLayout((l) => (mode === 'move' ? moveItem(l, id, target.x, target.y, cols) : resizeItem(l, id, target.w, target.h, cols)));
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  const keyMove = (e: ReactKeyboardEvent, id: string) => {
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d || !editing) return;
    e.preventDefault();
    const it = layout.find((l) => l.i === id)!;
    setLayout((l) => (e.shiftKey ? resizeItem(l, id, it.w + d[0], it.h + d[1], cols) : moveItem(l, id, it.x + d[0], it.y + d[1], cols)));
  };

  /* ---------- state ---------- */
  const save = () => {
    try {
      localStorage.setItem(STORE, serializeDashboard({ version: 1, layout, widgets, filters: cf.list(), globalFilters: { region, desk } }));
      setHasSaved(true);
      setMessage('Dashboard saved in this browser.');
    } catch {
      setMessage('Could not save: browser storage is unavailable.');
    }
  };
  const restore = () => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(STORE); } catch { /* ignore */ }
    const s = raw ? parseDashboard(raw) : null;
    if (!s) return setMessage('No valid saved dashboard found.');
    setWidgets(s.widgets);
    setLayout(s.layout);
    setRegion(s.globalFilters?.region ?? '');
    setDesk(s.globalFilters?.desk ?? '');
    cf.clear();
    for (const f of s.filters) cf.set(f.field, f.values, f.source);
    setMessage('Restored the saved dashboard.');
  };
  const reset = () => {
    setWidgets(DEFAULT_WIDGETS);
    setLayout(DEFAULT_LAYOUT);
    cf.clear();
    setRegion('');
    setDesk('');
    setMessage('Reset to the default layout.');
  };
  const addWidget = (type: WidgetConfig['type']) => {
    const id = `${type}-${Date.now().toString(36)}`;
    const defs: Record<string, { title: string; w: number; h: number; props?: Record<string, unknown> }> = {
      kpi: { title: 'Average P&L', w: 3, h: 2, props: { measure: 'pnl', format: 'currency', avg: true } },
      chart: { title: 'Quantity by currency', w: 4, h: 5, props: { dimension: 'currency', measure: 'quantity', agg: 'sum', chartType: 'bar' } },
      text: { title: 'Notes', w: 4, h: 3, props: { text: 'Write a note…' } },
      insights: { title: 'Insights', w: 4, h: 5 },
      grid: { title: 'Trades', w: 6, h: 6 },
      explorer: { title: 'Explorer', w: 5, h: 7, props: { dimension: 'desk', measure: 'pnl', agg: 'sum', chartType: 'column' } },
    };
    const d = defs[type];
    setWidgets((w) => [...w, { id, type, title: d.title, props: d.props }]);
    setLayout((l) => addItem(l, { i: id, w: d.w, h: d.h, minH: type === 'kpi' ? 2 : 3 }, cols));
    setMessage(`Added "${d.title}".`);
  };
  const removeWidget = (id: string) => {
    setWidgets((w) => w.filter((x) => x.id !== id));
    setLayout((l) => compact(l.filter((x) => x.i !== id), cols));
  };
  const updateProps = useCallback((id: string, patch: Record<string, unknown>) => setWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, props: { ...w.props, ...patch } } : w))), []);

  const ask = () => {
    const ans = answerQuestion(question, globalRows);
    if (!ans.ok || !ans.chart) return setMessage(ans.text);
    const spec = ans.chart;
    const dimension = spec.categoryKey;
    const measure = spec.series[0].key;
    const agg: Agg = /average/i.test(spec.title) ? 'avg' : /minimum/i.test(spec.title) ? 'min' : /maximum/i.test(spec.title) ? 'max' : 'sum';
    const id = `ai-${Date.now().toString(36)}`;
    setWidgets((w) => [...w, { id, type: 'chart', title: spec.title, props: { dimension, measure: measure === 'count' ? 'count' : measure, agg, chartType: spec.type, sortByKey: dimension === 'month', note: ans.rationale } }]);
    setLayout((l) => addItem(l, { i: id, w: 6, h: 6, minW: 3, minH: 4 }, cols));
    setMessage(`Added "${spec.title}". ${ans.text}`);
    setQuestion('');
  };

  const fieldLabel = (f: string) => label(DIMENSIONS, f);

  return (
    <div className="stack">
      <PageHeader title="Trading dashboard" actions={
        <>
          <Toggle pressed={editing} onChange={setEditing} data-testid="edit-layout">{editing ? 'Done editing' : 'Edit layout'}</Toggle>
          <Btn onClick={save}>Save</Btn>
          <Btn onClick={restore} disabled={!hasSaved}>Restore saved</Btn>
          <Btn variant="ghost" onClick={reset}>Reset</Btn>
        </>
      }>
        Widgets share one data source. Selecting a bar or slice cross-filters every other widget; filters appear as chips below.
      </PageHeader>

      <div className="dash-filters">
        <Select label="Region:" value={region} onChange={(e) => setRegion(e.target.value)} options={[{ value: '', label: 'All regions' }, ...REGIONS.map((r) => ({ value: r, label: r }))]} />
        <Select label="Desk:" value={desk} onChange={(e) => setDesk(e.target.value)} options={[{ value: '', label: 'All desks' }, ...DESKS.map((r) => ({ value: r, label: r }))]} />
        {editing && <Select label="Add widget:" value="" onChange={(e) => e.target.value && addWidget(e.target.value as WidgetConfig['type'])}
          options={[{ value: '', label: 'Choose…' }, { value: 'kpi', label: 'KPI' }, { value: 'chart', label: 'Chart' }, { value: 'grid', label: 'Grid' }, { value: 'text', label: 'Text' }, { value: 'insights', label: 'Insights' }, { value: 'explorer', label: 'Data explorer' }]} />}
        <form className="ask" style={{ flex: '1 1 380px' }} onSubmit={(e) => { e.preventDefault(); ask(); }}>
          <Field label="Ask:">{(id) => <input id={id} className="control" style={{ flex: '1 1 260px' }} maxLength={300} placeholder="e.g. average pnl by currency" value={question} onChange={(e) => setQuestion(e.target.value)} />}</Field>
          <Btn type="submit" variant="primary" disabled={!question.trim()}>Add chart</Btn>
        </form>
      </div>

      <div className="chip-row" aria-label="Active cross-filters" role="group">
        {filters.length === 0 && <span className="hint" style={{ margin: 0 }}>No cross-filters. Click a chart to add one.</span>}
        {filters.flatMap((f) => f.values.map((v) => (
          <span key={`${f.field}:${v}`} className="chip chip-active">
            {fieldLabel(f.field)}: {v}
            <button type="button" className="chip-x" aria-label={`Remove ${fieldLabel(f.field)} ${v} filter`} onClick={() => cf.remove(f.field, v)}>×</button>
          </span>
        )))}
        {filters.length > 0 && <Btn className="btn-sm" variant="ghost" onClick={() => cf.clear()}>Clear all</Btn>}
      </div>
      {message && <p className="hint" role="status" style={{ margin: 0 }}>{message}</p>}

      <div ref={host} className={`dash-grid ${stacked ? 'dash-stacked' : ''} ${editing ? 'editing' : ''}`}
        style={{ height: stacked ? 'auto' : layoutHeight(layout) * (ROW_H + GAP) }}>
        {drag && !stacked && (() => {
          const g = px(drag.target);
          return <div className="drop-ghost" style={{ left: g.left, top: g.top, width: g.width, height: g.height }} />;
        })()}
        {shown.map((it) => {
          const w = widgets.find((x) => x.id === it.i);
          if (!w) return null;
          const live = drag?.id === it.i && drag.mode === 'resize' ? { ...it, w: drag.target.w, h: drag.target.h } : it;
          const g = px(live);
          return (
            <section key={w.id} className={`widget ${drag?.id === w.id ? 'is-dragging' : ''}`} aria-labelledby={`${w.id}-title`}
              style={stacked ? { height: g.height } : { transform: `translate(${g.left}px, ${g.top}px)`, width: g.width, height: g.height }}>
              <div className="widget-head">
                {editing && !stacked && (
                  <button type="button" className="btn btn-sm btn-ghost drag-handle" aria-label={`Move ${w.title}. Arrow keys move, Shift+arrows resize.`}
                    onPointerDown={(e) => startDrag(e, w.id, 'move')} onKeyDown={(e) => keyMove(e, w.id)}>⠿</button>
                )}
                {editing
                  ? <input className="control" style={{ height: 28, flex: 1 }} aria-label="Widget title" value={w.title} onChange={(e) => setWidgets((ws) => ws.map((x) => (x.id === w.id ? { ...x, title: e.target.value.slice(0, 60) } : x)))} />
                  : <h3 className="widget-title" id={`${w.id}-title`}>{w.title}</h3>}
                {editing && <Btn className="btn-sm" variant="ghost" aria-label={`Remove ${w.title}`} onClick={() => removeWidget(w.id)}>Remove</Btn>}
              </div>
              <div className={`widget-body ${w.type === 'grid' ? 'flush' : ''}`}>
                <WidgetBody w={w} rows={rowsById.get(w.id) ?? globalRows} width={g.width} height={g.height} editing={editing} periods={periods}
                  selected={w.type === 'chart' ? cf.selectedFor(String(w.props?.dimension ?? '')).join('|') : ''} cf={cf} updateProps={updateProps} />
              </div>
              {editing && !stacked && <div className="resize-handle" aria-hidden="true" onPointerDown={(e) => startDrag(e, w.id, 'resize')} />}
            </section>
          );
        })}
      </div>
    </div>
  );
}
