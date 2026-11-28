import { useEffect, useMemo, useRef, useState } from 'react';
import { createGrid, ModuleRegistry, type ColDef, type Grid, type IServerSideGetRowsRequest } from '@aurum-grid/core';
import { PageHeader, Panel, GridView, Btn, Ctl, ChartView } from '../components';
import { usePageMarkdown } from '../ai-context';
import { createRecordsServer, type CaseRecord, type RecordsServer } from '../records-server';

const SIZES = [250_000, 1_000_000, 2_000_000];
const GROUPINGS: Array<{ id: string; label: string; cols: string[] }> = [
  { id: 'region-priority', label: 'Region › Priority', cols: ['region', 'priority'] },
  { id: 'status-owner', label: 'Status › Owner', cols: ['status', 'owner'] },
  { id: 'priority', label: 'Priority', cols: ['priority'] },
  { id: 'none', label: 'No grouping', cols: [] },
];
const LATENCIES = [0, 150, 400];

const int = new Intl.NumberFormat('en-GB');
const money = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', notation: 'compact', maximumFractionDigits: 1 });
const ms = (v: number) => (v < 10 ? `${v.toFixed(1)} ms` : `${int.format(Math.round(v))} ms`);

const columnDefs: ColDef<CaseRecord>[] = [
  { field: 'recordId', headerName: 'Record', width: 130, pinned: 'left', sortable: true },
  { field: 'customer', width: 170, sortable: true },
  { field: 'region', width: 120, filter: 'set', filterParams: { values: ['EMEA', 'Americas', 'APAC'] }, sortable: true },
  { field: 'country', width: 115, filter: 'set', sortable: true },
  { field: 'segment', width: 140, filter: 'set', filterParams: { values: ['Consumer', 'Small business', 'Mid-market', 'Enterprise'] }, sortable: true },
  {
    field: 'priority', width: 110, filter: 'set', filterParams: { values: ['High', 'Medium', 'Low'] }, sortable: true,
    cellClass: (p) => (p.value === 'High' ? 'bd-priority-high' : undefined),
  },
  { field: 'channel', width: 120, filter: 'set', filterParams: { values: ['Web', 'Email', 'Phone', 'Partner'] }, sortable: true },
  { field: 'status', width: 170, filter: 'set', filterParams: { values: ['New', 'In progress', 'Waiting on customer', 'Escalated', 'Closed'] }, sortable: true },
  { field: 'owner', width: 140, filter: 'set', sortable: true },
  {
    field: 'value', type: 'numericColumn', width: 130, aggFunc: 'sum', sortable: true, filter: 'number',
    valueFormatter: (p) => (typeof p.value === 'number' ? money.format(p.value) : ''),
  },
  {
    field: 'slaDaysLeft', headerName: 'SLA', type: 'numericColumn', width: 120, sortable: true, filter: 'number',
    headerTooltip: 'Days left to resolve the record (High priority: 10 days, Medium: 30, Low: 60)',
    valueFormatter: (p) => (typeof p.value !== 'number' ? '' : p.value < 0 ? `${-p.value} d overdue` : `${p.value} d left`),
    cellClass: (p) => (typeof p.value === 'number' && p.value < 0 ? 'bd-overdue' : undefined),
  },
  { field: 'openedDaysAgo', headerName: 'Opened', type: 'numericColumn', width: 110, sortable: true, valueFormatter: (p) => (typeof p.value === 'number' ? `${p.value} d ago` : '') },
];

interface BenchRow { step: string; detail: string; ms: number }

/** Cold-cache timings on a fresh server of `size` records, in this browser. */
async function runBenchmark(size: number): Promise<BenchRow[]> {
  const out: BenchRow[] = [];
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const server = createRecordsServer(size, 7);
  server.setLatency(0);
  out.push({ step: 'Generate records', detail: `${int.format(size)} synthetic records in typed arrays`, ms: server.buildMs });
  const base: IServerSideGetRowsRequest = {
    startRow: 0, endRow: 100, rowGroupCols: [{ id: 'region', field: 'region', displayName: 'Region' }, { id: 'priority', field: 'priority', displayName: 'Priority' }],
    valueCols: [{ id: 'value', field: 'value', displayName: 'Value', aggFunc: 'sum' }], pivotCols: [], pivotMode: false,
    groupKeys: [], filterModel: {}, sortModel: [],
  };
  await tick();
  out.push({ step: 'Group by region', detail: 'Top level: count and total value per region', ms: server.query(base).ms });
  await tick();
  out.push({ step: 'Open a group', detail: 'EMEA › High: first 100 records', ms: (server.query({ ...base, groupKeys: ['EMEA'] }).ms + server.query({ ...base, groupKeys: ['EMEA', 'High'] }).ms) });
  await tick();
  out.push({ step: 'Sort inside a group', detail: 'EMEA › High by value, largest first', ms: server.query({ ...base, groupKeys: ['EMEA', 'High'], sortModel: [{ colId: 'value', sort: 'desc' }] }).ms });
  await tick();
  out.push({ step: 'Filter everything', detail: 'Status is Escalated, regrouped by region', ms: server.query({ ...base, filterModel: { status: { filterType: 'set', values: ['Escalated'] } } }).ms });
  await tick();
  out.push({ step: 'Sort all records', detail: `No grouping: ${int.format(size)} records by value`, ms: server.query({ ...base, rowGroupCols: [], sortModel: [{ colId: 'value', sort: 'desc' }] }).ms });

  // The grid itself: jump to the middle of an ungrouped list and wait until the rows are on screen.
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: '900px', height: '500px' });
  document.body.append(host);
  const grid = createGrid<CaseRecord>(host, { rowModelType: 'serverSide', serverSideDatasource: server.datasource, cacheBlockSize: 100, columnDefs: columnDefs.map((c) => ({ ...c, filter: false })) });
  try {
    const waitLoaded = async (i: number) => {
      for (let n = 0; n < 500 && grid.getDisplayedRowAtIndex(i)?.stub !== false; n++) await new Promise((r) => setTimeout(r, 2));
    };
    await waitLoaded(0);
    const mid = Math.floor(size / 2);
    const t = performance.now();
    grid.ensureIndexVisible(mid, 'top');
    await waitLoaded(mid);
    out.push({ step: 'Grid: jump to the middle', detail: `Scroll to record ${int.format(mid)}, fetch its block, render`, ms: performance.now() - t });
    const t2 = performance.now();
    for (let k = 0; k < 10_000; k++) grid.getDisplayedRowAtIndex((k * 7919) % size);
    out.push({ step: 'Grid: random row lookups', detail: '10,000 lookups by display index', ms: performance.now() - t2 });
  } finally {
    grid.destroy();
    host.remove();
  }
  return out;
}

export default function BigDataPage() {
  const [size, setSize] = useState(1_000_000);
  const [grouping, setGrouping] = useState('region-priority');
  const [latency, setLatency] = useState(150);
  const [server, setServer] = useState<RecordsServer | null>(null);
  const [api, setApi] = useState<Grid<CaseRecord> | null>(null);
  const [, setTick] = useState(0);
  const [bench, setBench] = useState<{ size: number; rows: BenchRow[] } | null>(null);
  const [benchBusy, setBenchBusy] = useState(false);
  const [measure, setMeasure] = useState<'value' | 'records'>('value');
  const flowOptions = useMemo(() => server && ({
    type: 'sankey' as const,
    data: server.flows(measure),
    categoryKey: 'from',
    targetKey: 'to',
    series: [{ key: 'value', name: measure === 'records' ? 'Records' : 'Value' }],
    height: 340,
    ariaLabel: `${measure === 'records' ? 'Records' : 'Value'} by segment, priority and status`,
    valueFormat: measure === 'records' ? (v: number) => int.format(v) : (v: number) => money.format(v),
  }), [server, measure]);
  const groupingRef = useRef(grouping);
  groupingRef.current = grouping;

  // Build the "database" after first paint so the page shell appears straight away.
  useEffect(() => {
    setServer(null);
    const id = setTimeout(() => setServer(createRecordsServer(size)), 30);
    return () => clearTimeout(id);
  }, [size]);
  useEffect(() => server?.setLatency(latency), [server, latency]);
  useEffect(() => server?.onChange(() => setTick((t) => t + 1)), [server]);
  useEffect(() => {
    if (!api) return;
    const cols = GROUPINGS.find((g) => g.id === grouping)!.cols;
    if (api.getRowGroupColumns().map((c) => c.colId).join() !== cols.join()) api.setRowGroupColumns(cols);
  }, [api, grouping]);

  const options = useMemo(() => {
    const cols = GROUPINGS.find((g) => g.id === groupingRef.current)!.cols;
    return {
      columnDefs: columnDefs.map((c) => (cols.includes(c.field as string) ? { ...c, rowGroup: true, rowGroupIndex: cols.indexOf(c.field as string) } : c)),
      autoGroupColumnDef: { headerName: 'Group', width: 230, pinned: 'left' as const },
    };
  }, [server]);

  usePageMarkdown(() => {
    const st = server?.stats;
    return [
      '# One million rows, server-side',
      `${int.format(size)} synthetic records on the server-side row model, grouped by ${GROUPINGS.find((g) => g.id === grouping)!.label}.`,
      st ? `Requests so far: ${st.requests}; rows sent to the browser: ${int.format(st.rowsSent)}.` : 'Generating records…',
    ].join('\n');
  });

  const st = server?.stats;
  const last = st?.last;
  return (
    <>
      <PageHeader title="One million rows, server-side" actions={<span className="edition-badge">Enterprise</span>}>
        {int.format(size)} customer records, grouped, sorted and filtered on the server. The browser only holds the rows
        you can see; a group&rsquo;s records are fetched when you open it. All data is generated.
      </PageHeader>

      {!ModuleRegistry.isRegistered('ServerSideRowModel') && (
        <div className="notice" role="note" data-testid="bd-needs-enterprise">
          This page uses the server-side row model, which is part of <strong>Aurum Grid Enterprise</strong>. You are viewing the
          {' '}Community edition, so the grid below stays empty. <a href={`${location.pathname}#/big-data`}>Open it with Enterprise</a>.
        </div>
      )}

      <div className="kpi-row" data-testid="bd-kpis">
        <div className="kpi"><div className="kpi-label">Records on the server</div><div className="kpi-value">{int.format(size)}</div></div>
        <div className="kpi"><div className="kpi-label">Requests to the server</div><div className="kpi-value" data-testid="bd-requests">{st ? int.format(st.requests) : '—'}</div></div>
        <div className="kpi"><div className="kpi-label">Rows sent to the browser</div><div className="kpi-value" data-testid="bd-rows-sent">{st ? int.format(st.rowsSent) : '—'}</div></div>
        <div className="kpi"><div className="kpi-label">Last server query</div><div className="kpi-value">{st?.requests ? ms(st.lastMs) : '—'}</div></div>
      </div>

      <Panel
        id="bd-queue"
        title="Records"
        flush
        description={last
          ? <>Last request: <code data-testid="bd-last-request">{`groupKeys ${JSON.stringify(last.groupKeys)} · rows ${last.startRow}–${last.endRow}${last.sortModel.length ? ` · sort ${last.sortModel.map((m) => `${m.colId} ${m.sort}`).join(', ')}` : ''}${Object.keys(last.filterModel ?? {}).length ? ` · filters ${Object.keys(last.filterModel).join(', ')}` : ''}`}</code></>
          : 'Open a group to load its records.'}
        actions={(
          <>
            <Ctl label="Group by">{(id) => (
              <select id={id} className="control" value={grouping} onChange={(e) => setGrouping(e.target.value)} data-testid="bd-grouping">
                {GROUPINGS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
              </select>
            )}</Ctl>
            <Ctl label="Rows">{(id) => (
              <select id={id} className="control" value={size} onChange={(e) => setSize(Number(e.target.value))} data-testid="bd-size">
                {SIZES.map((n) => <option key={n} value={n}>{int.format(n)}</option>)}
              </select>
            )}</Ctl>
            <Ctl label="Network delay">{(id) => (
              <select id={id} className="control" value={latency} onChange={(e) => setLatency(Number(e.target.value))}>
                {LATENCIES.map((n) => <option key={n} value={n}>{n} ms</option>)}
              </select>
            )}</Ctl>
            <Btn onClick={() => api?.refreshServerSide()} disabled={!api}>Refresh</Btn>
          </>
        )}
      >
        {server ? (
          <GridView<CaseRecord>
            key={size}
            height={560}
            ariaLabel="Customer records"
            persistLayout={false}
            rowModelType="serverSide"
            serverSideDatasource={server.datasource}
            cacheBlockSize={100}
            statusBar
            getRowId={({ data, parentKeys }) => `${(parentKeys ?? []).join('/')}#${data.recordId}`}
            onReady={setApi}
            {...options}
          />
        ) : (
          <div className="bd-building" role="status" style={{ height: 560 }}>Generating {int.format(size)} records…</div>
        )}
      </Panel>

      <Panel
        id="bd-flow"
        title="Where the value sits"
        description="Customer segment → priority → status, across every record on the server. Hover or focus a band for its value; the same numbers are in a table for screen readers."
        actions={(
          <Ctl label="Measure">{(id) => (
            <select id={id} className="control" value={measure} onChange={(e) => setMeasure(e.target.value as 'value' | 'records')} data-testid="bd-flow-measure">
              <option value="value">Value</option>
              <option value="records">Number of records</option>
            </select>
          )}</Ctl>
        )}
      >
        {flowOptions ? <ChartView options={flowOptions} /> : <div className="bd-building" style={{ height: 340 }}>Generating records…</div>}
      </Panel>

      <Panel
        id="bd-bench"
        title="Benchmark"
        description={<>Runs on a fresh copy of the data with an empty cache and no network delay, in your browser. The &ldquo;server&rdquo; here is JavaScript in the same tab; a database would do the grouping and sorting for you.</>}
        actions={(
          <Btn variant="primary" disabled={benchBusy} data-testid="bd-bench-run" onClick={async () => {
            setBenchBusy(true);
            try {
              setBench({ size, rows: await runBenchmark(size) });
            } finally {
              setBenchBusy(false);
            }
          }}>{benchBusy ? 'Running…' : `Run on ${int.format(size)} rows`}</Btn>
        )}
      >
        {bench ? (
          <table className="audit-table bd-bench" data-testid="bd-bench-table">
            <caption className="bd-caption">Benchmark results for {int.format(bench.size)} rows</caption>
            <thead><tr><th scope="col">Step</th><th scope="col">What it does</th><th scope="col" className="num">Time</th></tr></thead>
            <tbody>
              {bench.rows.map((r) => <tr key={r.step}><th scope="row">{r.step}</th><td>{r.detail}</td><td className="num">{ms(r.ms)}</td></tr>)}
            </tbody>
          </table>
        ) : <p className="hint" role="status">{benchBusy ? 'Running…' : 'Not run yet.'}</p>}
      </Panel>
    </>
  );
}
