import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ColDef, Grid } from '@a-grid/core';
import { formatKpi } from '@a-grid/dashboard';
import type { ChartType } from '@a-grid/charts';
import { PageHeader, GridView, Btn, Select, Field, Kpi, ChartView, ChartToolbar, Panel } from '../components';
import { makePeople, type Person } from '../data';

const ratingRenderer = (p: { value: unknown }) => {
  const wrap = document.createElement('span');
  wrap.className = 'bar-cell';
  const track = document.createElement('span');
  track.className = 'bar-track';
  const fill = document.createElement('span');
  fill.className = 'bar-fill';
  fill.style.width = `${(Number(p.value) / 5) * 100}%`;
  track.append(fill);
  const t = document.createElement('span');
  t.textContent = `${p.value}/5`;
  wrap.append(track, t);
  wrap.setAttribute('aria-label', `Rating ${p.value} out of 5`);
  return wrap;
};

const columns: ColDef<Person>[] = [
  { field: 'title', width: 200, filter: 'text' },
  { field: 'department', width: 140, filter: 'set' },
  { field: 'location', width: 125, filter: 'set' },
  { field: 'salary', type: 'numericColumn', width: 120, aggFunc: 'avg', valueFormatter: (p) => (typeof p.value === 'number' ? formatKpi(p.value, 'currency', { currency: 'GBP' }) : '') },
  { field: 'tenure', headerName: 'Tenure (yrs)', type: 'numericColumn', width: 120 },
  { field: 'remote', width: 95, cellEditor: 'checkbox', filter: 'boolean', valueFormatter: (p) => (p.value ? 'Remote' : 'Office') },
  { field: 'rating', width: 150, cellRenderer: ratingRenderer, filter: 'number' },
  { field: 'id', headerName: 'Employee', width: 105 },
];

export default function PeoplePage() {
  const people = useMemo(() => makePeople(), []);
  const [api, setApi] = useState<Grid<Person> | null>(null);
  const [dept, setDept] = useState('');
  const [loc, setLoc] = useState('');
  const [search, setSearch] = useState('');
  const [chartType, setChartType] = useState<ChartType>('bar');
  const depts = useMemo(() => [...new Set(people.map((p) => p.department))].sort(), [people]);
  const locs = useMemo(() => [...new Set(people.map((p) => p.location))].sort(), [people]);
  const filtered = useMemo(() => people.filter((p) => (!dept || p.department === dept) && (!loc || p.location === loc)), [people, dept, loc]);

  useEffect(() => {
    if (!api) return;
    api.setFilterModel({
      ...(dept ? { department: { filterType: 'set', values: [dept] } } : {}),
      ...(loc ? { location: { filterType: 'set', values: [loc] } } : {}),
    });
  }, [api, dept, loc]);
  useEffect(() => api?.setQuickFilter(search), [api, search]);

  const headcount = filtered.length;
  const avgSalary = filtered.reduce((s, p) => s + p.salary, 0) / Math.max(1, headcount);
  const avgTenure = filtered.reduce((s, p) => s + p.tenure, 0) / Math.max(1, headcount);
  const remotePct = filtered.filter((p) => p.remote).length / Math.max(1, headcount);
  const byDept = useMemo(() => {
    const m = new Map<string, { n: number; salary: number }>();
    for (const p of filtered) {
      const e = m.get(p.department) ?? { n: 0, salary: 0 };
      e.n++;
      e.salary += p.salary;
      m.set(p.department, e);
    }
    return [...m.entries()].map(([department, e]) => ({ department, headcount: e.n, avgSalary: Math.round(e.salary / e.n) })).sort((a, b) => b.headcount - a.headcount);
  }, [filtered]);
  const byLoc = useMemo(() => locs.map((l) => ({ location: l, people: filtered.filter((p) => p.location === l).length })), [filtered, locs]);
  const onReady = useCallback((g: Grid<Person>) => setApi(g), []);

  return (
    <div className="stack">
      <PageHeader title="People" actions={
        <>
          <Btn onClick={() => api?.expandAll()}>Expand all</Btn>
          <Btn onClick={() => api?.collapseAll()}>Collapse all</Btn>
          <Btn onClick={() => api?.exportDataAsExcel({ fileName: 'people.xlsx', sheetName: 'People' })}>Export Excel</Btn>
        </>
      }>
        {people.length} people in a reporting tree. Filters keep managers visible so every match stays in context.
      </PageHeader>

      <div className="toolbar" role="toolbar" aria-label="People filters">
        <Select label="Department:" value={dept} onChange={(e) => setDept(e.target.value)} options={[{ value: '', label: 'All departments' }, ...depts.map((d) => ({ value: d, label: d }))]} />
        <Select label="Location:" value={loc} onChange={(e) => setLoc(e.target.value)} options={[{ value: '', label: 'All locations' }, ...locs.map((d) => ({ value: d, label: d }))]} />
        <Field label="Search:">{(id) => <input id={id} className="control" type="search" placeholder="Name or title" value={search} onChange={(e) => setSearch(e.target.value)} />}</Field>
        {(dept || loc || search) && <Btn variant="ghost" onClick={() => { setDept(''); setLoc(''); setSearch(''); }}>Clear filters</Btn>}
      </div>

      <div className="kpi-row">
        <Kpi label="Headcount" value={formatKpi(headcount, 'number')} />
        <Kpi label="Average salary" value={formatKpi(avgSalary, 'currency', { currency: 'GBP' })} />
        <Kpi label="Average tenure" value={`${avgTenure.toFixed(1)} yrs`} />
        <Kpi label="Remote" value={formatKpi(remotePct, 'percent', { decimals: 0 })} />
      </div>

      <div className="cols-main-side">
        <div className="grid-frame" style={{ height: 600 }}>
          <GridView<Person>
            height="100%"
            onReady={onReady}
            columnDefs={columns}
            rowData={people}
            treeData
            getDataPath={(p) => p.path}
            groupDefaultExpanded={2}
            getRowId={({ data }) => data.id}
            autoGroupColumnDef={{ headerName: 'Name', width: 260, pinned: 'left', valueFormatter: (p) => (p.data as Person | undefined)?.name ?? String(p.value ?? '') }}
            defaultColDef={{ sortable: true, resizable: true }}
            statusBar
            ariaLabel="Organisation"
          />
        </div>
        <div className="stack">
          <Panel title="Headcount by department" id="hc">
            <ChartToolbar value={chartType} onChange={setChartType} types={['bar', 'column', 'pie', 'donut', 'treemap', 'funnel']} />
            <ChartView options={{
              type: chartType, data: byDept, categoryKey: 'department', series: [{ key: 'headcount', name: 'Headcount' }], height: 240, legend: chartType === 'pie' || chartType === 'donut',
              selectedCategory: dept || null, onPointClick: (p) => setDept((d) => (d === p.category ? '' : p.category)),
            }} />
            <p className="hint">Click a department to filter the tree.</p>
          </Panel>
          <Panel title="People by location" id="loc">
            <ChartView options={{ type: 'column', data: byLoc, categoryKey: 'location', series: [{ key: 'people', name: 'People' }], height: 200, legend: false, selectedCategory: loc || null, onPointClick: (p) => setLoc((l) => (l === p.category ? '' : p.category)) }} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
