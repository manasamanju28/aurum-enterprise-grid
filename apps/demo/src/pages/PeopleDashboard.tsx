import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import type { ColDef, Grid } from '@aurum-grid/core';
import { CrossFilterState, formatKpi, runQuery, compact, type CrossFilter, type LayoutItem, type WidgetConfig } from '@aurum-grid/dashboard';
import { generateInsights, inferSchema } from '@aurum-grid/ai';
import { PageHeader, GridView, Btn, Select, Kpi, ChartView, ChartStudioView, Panel, Empty, Ctl, Tabs, Icon, SearchField } from '../components';
import { useBoard, BoardGrid, BoardToolbar, FilterChips } from '../board';
import { usePageMarkdown } from '../ai-context';
import { makePeople, type Person } from '../data';

type Row = Person & Record<string, unknown>;

const DEFAULT_WIDGETS: WidgetConfig[] = [
  { id: 'k-count', type: 'kpi', title: 'Employees', props: { measure: 'count' } },
  { id: 'k-salary', type: 'kpi', title: 'Average salary', props: { measure: 'avgSalary' } },
  { id: 'k-active', type: 'kpi', title: 'Active employees', props: { measure: 'active' } },
  { id: 'k-tenure', type: 'kpi', title: 'Average tenure', props: { measure: 'tenure' } },
  { id: 'c-dept', type: 'chart', title: 'Headcount by department', props: { dimension: 'department', chartType: 'bar' } },
  { id: 'c-loc', type: 'chart', title: 'People by location', props: { dimension: 'location', chartType: 'column' } },
  { id: 'ai-ins', type: 'insights', title: 'People insights' },
  { id: 'c-salbox', type: 'chart', title: 'Salary range by department', props: { kind: 'salaryBox' } },
  { id: 'c-scatter', type: 'chart', title: 'Tenure vs salary', props: { kind: 'tenureSalary' } },
  { id: 'c-heat', type: 'chart', title: 'Headcount: department × location', props: { kind: 'deptLoc' } },
  { id: 'c-status', type: 'chart', title: 'Employment status', props: { dimension: 'status', chartType: 'donut' } },
  { id: 'c-mode', type: 'chart', title: 'Work mode', props: { kind: 'mode' } },
  { id: 'c-rating', type: 'chart', title: 'Performance ratings', props: { kind: 'rating' } },
  { id: 'c-sun', type: 'chart', title: 'Department › status', props: { kind: 'sunburst' } },
  { id: 'x-explorer', type: 'explorer', title: 'People data explorer', props: { dimension: 'status', measure: 'salary', agg: 'avg', chartType: 'column' } },
];
const DEFAULT_LAYOUT: LayoutItem[] = [
  { i: 'k-count', x: 0, y: 0, w: 3, h: 2, minW: 2, minH: 2 }, { i: 'k-salary', x: 3, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: 'k-active', x: 6, y: 0, w: 3, h: 2, minW: 2, minH: 2 }, { i: 'k-tenure', x: 9, y: 0, w: 3, h: 2, minW: 2, minH: 2 },
  { i: 'c-dept', x: 0, y: 2, w: 4, h: 6, minW: 3, minH: 4 }, { i: 'c-loc', x: 4, y: 2, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'ai-ins', x: 8, y: 2, w: 4, h: 6, minW: 3, minH: 4 },
  { i: 'c-salbox', x: 0, y: 8, w: 6, h: 6, minW: 4, minH: 4 }, { i: 'c-scatter', x: 6, y: 8, w: 6, h: 6, minW: 4, minH: 4 },
  { i: 'c-heat', x: 0, y: 14, w: 6, h: 6, minW: 4, minH: 4 }, { i: 'c-status', x: 6, y: 14, w: 3, h: 6, minW: 3, minH: 4 },
  { i: 'c-mode', x: 9, y: 14, w: 3, h: 6, minW: 3, minH: 4 },
  { i: 'c-rating', x: 0, y: 20, w: 6, h: 6, minW: 3, minH: 4 }, { i: 'c-sun', x: 6, y: 20, w: 6, h: 6, minW: 3, minH: 4 },
  { i: 'x-explorer', x: 0, y: 26, w: 12, h: 7, minW: 4, minH: 6 },
];
type TabId = 'overview' | 'pay' | 'mix' | 'org';
const TABS: Array<{ id: TabId; label: string; desc: string; ids: string[] }> = [
  { id: 'overview', label: 'Overview', desc: 'Headcount, pay and tenure at a glance, with what AI noticed.', ids: ['k-count', 'k-salary', 'k-active', 'k-tenure', 'c-dept', 'c-loc', 'ai-ins'] },
  { id: 'pay', label: 'Pay & performance', desc: 'Salary ranges, how pay tracks tenure and how ratings are spread.', ids: ['c-salbox', 'c-scatter', 'c-rating', 'x-explorer'] },
  { id: 'mix', label: 'Workforce mix', desc: 'Where people sit, how they work and their employment status.', ids: ['c-heat', 'c-status', 'c-mode', 'c-sun'] },
  { id: 'org', label: 'Organisation', desc: 'The full reporting tree. It follows the department filter and any chart filters.', ids: [] },
];
const tabDefaults = (ids: string[]) => ({ widgets: DEFAULT_WIDGETS.filter((w) => ids.includes(w.id)), layout: compact(DEFAULT_LAYOUT.filter((l) => ids.includes(l.i))) });
const DIMS = [{ value: 'department', label: 'Department' }, { value: 'location', label: 'Location' }, { value: 'status', label: 'Status' }, { value: 'title', label: 'Role' }, { value: 'manager', label: 'Manager' }];
const MEASURES = [{ value: 'salary', label: 'Salary' }, { value: 'tenure', label: 'Tenure' }, { value: 'rating', label: 'Rating' }, { value: 'count', label: 'Headcount' }];
const labelOf = (list: Array<{ value: string; label: string }>, v: string) => list.find((x) => x.value === v)?.label ?? v;

const statusRenderer = (p: { value: unknown }) => {
  const s = document.createElement('span');
  const v = String(p.value ?? '');
  s.className = `status-chip st-${v.toLowerCase().replace(/\s+/g, '-')}`;
  s.textContent = v;
  return s;
};

const orgColumns: ColDef<Person>[] = [
  { field: 'title', headerName: 'Role', width: 190, filter: 'text' },
  { field: 'department', width: 135, filter: 'set' },
  { field: 'location', width: 120, filter: 'set' },
  { field: 'manager', width: 150, filter: 'text' },
  { field: 'salary', type: 'numericColumn', width: 120, aggFunc: 'avg', filter: 'number', valueFormatter: (p) => (typeof p.value === 'number' ? formatKpi(p.value, 'currency', { currency: 'GBP' }) : '') },
  { field: 'status', width: 120, filter: 'set', cellRenderer: statusRenderer },
  { field: 'id', headerName: 'Employee ID', width: 120 },
];

const Widget = memo(function Widget({ w, rows, cf, selected, updateProps }: { w: WidgetConfig; rows: Row[]; cf: CrossFilterState; selected: string; updateProps: (id: string, p: Record<string, unknown>) => void }) {
  const p = (w.props ?? {}) as Record<string, any>;
  if (w.type === 'kpi') {
    const active = rows.filter((r) => r.status === 'Active').length;
    if (p.measure === 'count') return <Kpi bare label={`${new Set(rows.map((r) => r.department)).size} departments`} value={formatKpi(rows.length, 'number')} />;
    if (p.measure === 'tenure') return <Kpi bare label="Years at the company" value={`${(rows.reduce((a, r) => a + r.tenure, 0) / Math.max(1, rows.length)).toFixed(1)} yrs`} />;
    if (p.measure === 'active') return <Kpi bare label={`${rows.length ? Math.round((active / rows.length) * 100) : 0}% of people in view`} value={formatKpi(active, 'number')} />;
    const avg = rows.reduce((s, r) => s + r.salary, 0) / Math.max(1, rows.length);
    return <Kpi bare label="Base salary, GBP" value={formatKpi(avg, 'currency', { currency: 'GBP' })} />;
  }
  if (w.type === 'chart' && p.kind) {
    const empty = 'No people match the current filters';
    if (p.kind === 'salaryBox') return <ChartView options={{ type: 'boxPlot', data: rows, categoryKey: 'department', series: [{ key: 'salary', name: 'Salary' }], height: 'fill', valueFormat: (n) => formatKpi(n, 'compact'), emptyText: empty }} />;
    if (p.kind === 'tenureSalary') return <ChartView options={{ type: 'scatter', data: rows, categoryKey: 'name', series: [{ key: 'tenure', name: 'Tenure (yrs)' }, { key: 'salary', name: 'Salary' }], height: 'fill', trendline: true, valueFormat: (n) => formatKpi(n, 'compact'), emptyText: empty }} />;
    if (p.kind === 'deptLoc') {
      const locs = [...new Set(rows.map((r) => r.location))].sort();
      const depts = [...new Set(rows.map((r) => r.department))].sort();
      const data = depts.map((d) => ({ department: d, ...Object.fromEntries(locs.map((l) => [l, rows.filter((r) => r.department === d && r.location === l).length])) }));
      return <ChartView options={{ type: 'heatmap', data, categoryKey: 'department', series: locs.map((l) => ({ key: l, name: l })), height: 'fill', valueFormat: (n) => String(Math.round(n)), emptyText: empty }} />;
    }
    if (p.kind === 'mode') {
      const data = [{ mode: 'Office', n: rows.filter((r) => !r.remote).length }, { mode: 'Remote', n: rows.filter((r) => r.remote).length }];
      return <ChartView options={{ type: 'pie', data, categoryKey: 'mode', series: [{ key: 'n', name: 'People' }], height: 'fill', valueFormat: (n) => String(Math.round(n)), emptyText: empty }} />;
    }
    if (p.kind === 'rating') {
      const data = [1, 2, 3, 4, 5].map((k) => ({ rating: `${k} ★`, people: rows.filter((r) => r.rating === k).length }));
      return <ChartView options={{ type: 'column', data, categoryKey: 'rating', series: [{ key: 'people', name: 'People' }], height: 'fill', dataLabels: true, legend: false, valueFormat: (n) => String(Math.round(n)), emptyText: empty }} />;
    }
    if (p.kind === 'sunburst') {
      return <ChartView options={{ type: 'sunburst', data: rows.map((r) => ({ ...r, one: 1 })), categoryKey: 'department', subCategoryKey: 'status', series: [{ key: 'one', name: 'People' }], height: 'fill', valueFormat: (n) => String(Math.round(n)), emptyText: empty }} />;
    }
  }
  if (w.type === 'chart') {
    const data = runQuery(rows, { groupBy: [p.dimension], measures: [{ field: 'id', agg: 'count', as: 'people' }], sort: [{ field: 'people', dir: 'desc' }] });
    return (
      <ChartView options={{
        type: p.chartType, data, categoryKey: p.dimension, series: [{ key: 'people', name: 'People' }], height: 'fill', legend: p.chartType === 'donut', dataLabels: p.chartType !== 'donut',
        selectedCategory: selected || null, onPointClick: (pt) => cf.toggle(p.dimension, pt.category, w.id), emptyText: 'No people match the current filters',
      }} />
    );
  }
  if (w.type === 'insights') {
    const ins = generateInsights(rows, inferSchema(rows), 6).filter((i) => i.kind !== 'kpi').slice(0, 4);
    return ins.length ? <ul className="insight-list">{ins.map((i) => <li key={i.title}><strong>{i.title}</strong><span>{i.detail}</span></li>)}</ul> : <Empty>No insights for the current filters.</Empty>;
  }
  if (w.type === 'explorer') {
    const data = runQuery(rows, {
      groupBy: [p.dimension],
      measures: [p.measure === 'count' ? { field: 'id', agg: 'count', as: 'value' } : { field: p.measure, agg: p.agg, as: 'value' }],
      sort: [{ field: 'value', dir: 'desc' }], limit: 15,
    });
    return (
      <div className="explorer">
        <div className="toolbar">
          <Select label="By:" value={p.dimension} onChange={(e) => updateProps(w.id, { dimension: e.target.value })} options={DIMS} />
          <Select label="Measure:" value={p.measure} onChange={(e) => updateProps(w.id, { measure: e.target.value })} options={MEASURES} />
          <Select label="Agg:" value={p.agg} onChange={(e) => updateProps(w.id, { agg: e.target.value })} options={['avg', 'sum', 'min', 'max'].map((a) => ({ value: a, label: a }))} disabled={p.measure === 'count'} />
        </div>
        <div className="explorer-chart">
          <ChartStudioView options={{ type: p.chartType, data, categoryKey: p.dimension, series: [{ key: 'value', name: p.measure === 'count' ? 'Headcount' : `${p.agg} ${labelOf(MEASURES, p.measure)}` }], height: 'fill', legend: false, valueFormat: (n) => formatKpi(n, 'compact') }}
            types={['column', 'bar', 'pie', 'donut', 'treemap', 'line']} tools={['explain', 'bestFit', 'data', 'svg', 'png']} fileName={`people-${p.dimension}`}
            onChange={(o) => o.type !== p.chartType && updateProps(w.id, { chartType: o.type })} />
        </div>
      </div>
    );
  }
  return null;
});

export default function PeopleDashboardPage() {
  const people = useMemo(() => makePeople() as Row[], []);
  const boards = {
    overview: useBoard('people.v4.overview', tabDefaults(TABS[0].ids)),
    pay: useBoard('people.v4.pay', tabDefaults(TABS[1].ids)),
    mix: useBoard('people.v4.mix', tabDefaults(TABS[2].ids)),
  };
  const [tab, setTab] = useState<TabId>('overview');
  const board = boards[tab === 'org' ? 'overview' : tab];
  const allWidgets = useMemo(() => Object.values(boards).flatMap((b) => b.widgets), [boards.overview.widgets, boards.pay.widgets, boards.mix.widgets]);
  const cf = useMemo(() => new CrossFilterState(), []);
  const [filters, setFilters] = useState<CrossFilter[]>([]);
  const [dept, setDept] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(false);
  const [api, setApi] = useState<Grid<Person> | null>(null);
  useEffect(() => cf.subscribe(setFilters), [cf]);
  const depts = useMemo(() => [...new Set(people.map((p) => p.department))].sort(), [people]);
  const base = useMemo(() => people.filter((p) => !dept || p.department === dept), [people, dept]);
  const rowsById = useMemo(() => new Map(allWidgets.map((w) => [w.id, cf.apply(base, w.id)])), [base, filters, allWidgets, cf]);
  const updateProps = useCallback((id: string, patch: Record<string, unknown>) => board.setWidgets((ws) => ws.map((w) => (w.id === id ? { ...w, props: { ...w.props, ...patch } } : w))), [board.setWidgets]);

  // The org tree follows the department picker and the dashboard's cross-filters.
  useEffect(() => {
    if (!api) return;
    const model: Record<string, unknown> = {};
    if (dept) model.department = { filterType: 'set', values: [dept] };
    for (const f of filters) model[f.field] = { filterType: 'set', values: f.values };
    api.setFilterModel(model as never);
  }, [api, dept, filters]);
  useEffect(() => api?.setQuickFilter(search), [api, search]);

  usePageMarkdown(() => `People & HR dashboard. Department: ${dept || 'all'}. ${base.length} people, ${base.filter((p) => p.status === 'Active').length} active. Cross-filters: ${filters.map((f) => `${f.field}=${f.values.join('/')}`).join(', ') || 'none'}.`);

  const current = TABS.find((t) => t.id === tab)!;
  return (
    <div className="stack">
      <PageHeader title="People & HR" actions={tab !== 'org' ? <BoardToolbar board={board} editing={editing} setEditing={setEditing} /> : undefined}>
        {people.length} employees across {depts.length} departments. Click a bar to filter every widget and the org tree.
      </PageHeader>

      <Panel id="people-filter" title={<><Icon name="filter" />Filters</>} description="Narrow every widget and the organisation tree at once.">
        <div className="ctl-row">
          <Ctl label="Department">{(id) => (
            <select id={id} className="control" value={dept} onChange={(e) => setDept(e.target.value)} data-testid="dept-filter" style={{ minWidth: 200 }}>
              {[{ value: '', label: 'All departments' }, ...depts.map((d) => ({ value: d, label: d }))].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          )}</Ctl>
          <span className="ctl grow-ctl">
            <span className="ctl-label">Active chart filters</span>
            <FilterChips cf={cf} filters={filters} label={(f) => labelOf(DIMS, f)} />
          </span>
        </div>
      </Panel>

      <div>
        <Tabs label="People views" tabs={TABS.map((t) => ({ id: t.id, label: t.label, count: t.id === 'org' ? undefined : boards[t.id as Exclude<TabId, 'org'>].widgets.length }))} value={tab} onChange={(t) => { setTab(t); setEditing(false); }} />
        <p className="hint-line tab-desc">{current.desc}</p>
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab !== 'org' ? (
          <BoardGrid key={tab} board={board} editing={editing} render={(w) => (
            <Widget w={w} rows={rowsById.get(w.id) ?? base} cf={cf} updateProps={updateProps}
              selected={w.type === 'chart' ? cf.selectedFor(String(w.props?.dimension ?? '')).join('|') : ''} />
          )} />
        ) : null}
        <div hidden={tab !== 'org'}>
          <Panel id="org" flush title="Organisation" count={`${base.length} people`} description="Managers stay visible so every match keeps its reporting line." actions={
            <>
              <SearchField label="Search people" placeholder="Name, role or manager" value={search} onChange={(e) => setSearch(e.target.value)} width={240} />
              <span className="vsep" aria-hidden="true" />
              <Btn onClick={() => api?.expandAll()}>Expand all</Btn>
              <Btn onClick={() => api?.collapseAll()}>Collapse all</Btn>
              {typeof api?.exportDataAsExcel === 'function' && <Btn onClick={() => api.exportDataAsExcel({ fileName: 'people.xlsx', sheetName: 'People' })}><Icon name="download" />Export Excel</Btn>}
            </>
          }>
            <div className="grid-frame" style={{ height: 560 }}>
              <GridView<Person>
                height="100%" onReady={setApi} columnDefs={orgColumns} rowData={people} treeData getDataPath={(p) => p.path} groupDefaultExpanded={2}
                getRowId={({ data }) => data.id}
                autoGroupColumnDef={{ headerName: 'Employee', width: 250, pinned: 'left', valueFormatter: (p) => (p.data as Person | undefined)?.name ?? String(p.value ?? '') }}
                defaultColDef={{ sortable: true, resizable: true }} statusBar ariaLabel="Organisation tree"
              />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
