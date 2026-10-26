import { useEffect, useRef, useState } from 'react';
import { createGantt, duration, type GanttApi, type GanttTask, type GanttZoom } from '@aurum-grid/gantt';
import { PageHeader, Btn, Select, Toggle, Panel, Field } from '../components';
import { makeProject } from '../data';
import { useTheme } from '../theme';

export default function GanttPage() {
  const host = useRef<HTMLDivElement>(null);
  const gantt = useRef<GanttApi | null>(null);
  const { tokens } = useTheme();
  const [zoom, setZoom] = useState<GanttZoom>('week');
  const [critical, setCritical] = useState(true);
  const [selected, setSelected] = useState<GanttTask | null>(null);
  const [tasks, setTasks] = useState<GanttTask[]>(makeProject);
  const [log, setLog] = useState('Drag a bar to move it, drag its right edge to resize, or focus a bar and use ←/→ (Shift to resize). Dependent tasks move automatically.');
  const [form, setForm] = useState({ name: '', start: '2026-11-20', days: 3, after: '' });

  useEffect(() => {
    gantt.current = createGantt(host.current!, {
      tasks, zoom, theme: tokens, today: '2026-10-24', showCriticalPath: critical,
      onTasksChange: (next, info) => {
        setTasks(next);
        setLog(`Updated ${next.find((t) => t.id === info.changed)?.name ?? info.changed}${info.moved.length ? ` — rescheduled ${info.moved.map((id) => next.find((t) => t.id === id)?.name).join(', ')}` : ''}.`);
      },
      onSelect: setSelected,
    });
    return () => gantt.current?.destroy();
  }, []);
  useEffect(() => gantt.current?.grid.setTheme(tokens), [tokens]);
  useEffect(() => gantt.current?.setZoom(zoom), [zoom]);
  useEffect(() => gantt.current?.setShowCriticalPath(critical), [critical]);

  const addTask = () => {
    if (!form.name.trim() || !gantt.current) return;
    const id = `T${Date.now().toString(36)}`;
    const start = form.start;
    const end = new Date(Date.parse(`${start}T00:00:00Z`) + (Math.max(1, form.days) - 1) * 86_400_000).toISOString().slice(0, 10);
    const next = [...gantt.current.getTasks(), { id, name: form.name.trim().slice(0, 80), start, end, progress: 0, parent: 'L', dependencies: form.after ? [form.after] : [] }];
    gantt.current.setTasks(next);
    setTasks(gantt.current.getTasks());
    setLog(`Added "${form.name.trim()}".`);
    setForm((f) => ({ ...f, name: '' }));
  };
  const issues = gantt.current?.getIssues() ?? [];
  const leafTasks = tasks.filter((t) => !tasks.some((c) => c.parent === t.id));
  const done = leafTasks.filter((t) => t.progress >= 100).length;

  return (
    <div className="stack">
      <PageHeader title="Project schedule" actions={
        <>
          <Select label="Zoom:" value={zoom} onChange={(e) => setZoom(e.target.value as GanttZoom)} options={[{ value: 'day', label: 'Days' }, { value: 'week', label: 'Weeks' }, { value: 'month', label: 'Months' }]} />
          <Toggle pressed={critical} onChange={setCritical}>Critical path</Toggle>
          <Btn onClick={() => gantt.current?.scrollToDate('2026-10-24')}>Today</Btn>
          <Btn onClick={() => gantt.current?.exportCsv('aurum-grid-launch-plan.csv')}>Export CSV</Btn>
        </>
      }>
        {leafTasks.length} tasks · {done} complete. The task list is an Aurum Grid tree; edit dates, progress or dependencies there and the timeline follows.
      </PageHeader>
      <p className="hint" role="status" style={{ margin: 0 }}>{log}</p>
      <div ref={host} style={{ height: 560 }} />
      <div className="cols-2">
        <Panel title="Selected task" id="sel">
          {selected ? (
            <table className="detail-table"><tbody>
              <tr><th scope="row">Task</th><td>{selected.name}</td></tr>
              <tr><th scope="row">Dates</th><td>{selected.start} → {selected.end} ({duration(selected)} days)</td></tr>
              <tr><th scope="row">Progress</th><td>{selected.progress}%</td></tr>
              <tr><th scope="row">Owner</th><td>{selected.assignee ?? '—'}</td></tr>
              <tr><th scope="row">Depends on</th><td>{(selected.dependencies ?? []).map((d) => tasks.find((t) => t.id === d)?.name ?? d).join(', ') || '—'}</td></tr>
            </tbody></table>
          ) : <p className="hint">Select a row or bar to see its details.</p>}
          {issues.length > 0 && <p className="notice" role="alert">{issues[0].message}</p>}
        </Panel>
        <Panel title="Add a task" id="add">
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); addTask(); }}>
            <Field label="Name:">{(id) => <input id={id} className="control" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />}</Field>
            <Field label="Start:">{(id) => <input id={id} className="control" type="date" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />}</Field>
            <Field label="Days:">{(id) => <input id={id} className="control" type="number" min={1} max={365} value={form.days} onChange={(e) => setForm({ ...form, days: Number(e.target.value) })} />}</Field>
            <Select label="After:" value={form.after} onChange={(e) => setForm({ ...form, after: e.target.value })} options={[{ value: '', label: 'No dependency' }, ...leafTasks.map((t) => ({ value: t.id, label: t.name }))]} />
            <div><Btn type="submit" variant="primary" disabled={!form.name.trim()}>Add task</Btn></div>
          </form>
        </Panel>
      </div>
    </div>
  );
}
