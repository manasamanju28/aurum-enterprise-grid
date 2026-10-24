import { describe, it, expect } from 'vitest';
import { autoSchedule, validateTasks, criticalPath, moveTask, resizeTask, rollupParents, duration, tasksToCsv, createGantt, type GanttTask } from '../src/index';

const base = (): GanttTask[] => [
  { id: 'P', name: 'Project', start: '2026-01-01', end: '2026-01-01', progress: 0 },
  { id: 'A', name: 'Design', start: '2026-01-05', end: '2026-01-09', progress: 100, parent: 'P' },
  { id: 'B', name: 'Build', start: '2026-01-06', end: '2026-01-15', progress: 40, parent: 'P', dependencies: ['A'] },
  { id: 'C', name: 'Docs', start: '2026-01-10', end: '2026-01-11', progress: 0, parent: 'P', dependencies: ['A'] },
  { id: 'D', name: 'Launch', start: '2026-01-12', end: '2026-01-12', progress: 0, parent: 'P', dependencies: ['B', 'C'], milestone: true },
];

describe('gantt scheduling', () => {
  it('pushes successors after predecessors and rolls up parents', () => {
    const { tasks, moved } = autoSchedule(base());
    const m = new Map(tasks.map((t) => [t.id, t]));
    expect(m.get('B')!.start).toBe('2026-01-10');
    expect(duration(m.get('B')!)).toBe(10);
    expect(m.get('D')!.start).toBe('2026-01-20');
    expect(moved).toEqual(expect.arrayContaining(['B', 'D']));
    expect(m.get('P')!.start).toBe('2026-01-05');
    expect(m.get('P')!.end).toBe('2026-01-20');
  });
  it('detects cycles and bad references', () => {
    const t = base();
    t[1].dependencies = ['D'];
    expect(validateTasks(t).some((i) => i.message.startsWith('Dependency cycle'))).toBe(true);
    expect(validateTasks([{ id: 'x', name: 'x', start: '2026-01-02', end: '2026-01-01', progress: 0, dependencies: ['nope'] }]).map((i) => i.message))
      .toEqual(['End date is before start date', 'Unknown dependency "nope"']);
  });
  it('finds the critical path', () => {
    expect(criticalPath(autoSchedule(base()).tasks)).toEqual(['A', 'B', 'D']);
  });
  it('moves and resizes with dependency propagation', () => {
    let { tasks } = autoSchedule(base());
    ({ tasks } = moveTask(tasks, 'A', 2));
    const m = new Map(tasks.map((t) => [t.id, t]));
    expect(m.get('A')!.start).toBe('2026-01-07');
    expect(m.get('B')!.start).toBe('2026-01-12');
    ({ tasks } = resizeTask(tasks, 'C', '2026-01-30'));
    expect(new Map(tasks.map((t) => [t.id, t])).get('D')!.start).toBe('2026-01-31');
  });
  it('rolls up progress by duration and exports CSV', () => {
    const t = rollupParents(autoSchedule(base()).tasks);
    expect(t[0].progress).toBe(Math.round((100 * 5 + 40 * 10 + 0 * 2 + 0 * 1) / 18));
    expect(tasksToCsv(t).split('\r\n')[0]).toContain('Duration (days)');
  });
  it('renders a gantt with grid + timeline bars and cleans up', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const g = createGantt(host, { tasks: base(), today: '2026-01-08', zoom: 'day' });
    expect(g.grid.getDisplayedRowCount()).toBe(5);
    expect(host.querySelectorAll('.agg-bar').length).toBe(4);
    expect(host.querySelectorAll('.agg-milestone').length).toBe(1);
    expect(host.querySelector('.agr-row[data-row-id="A"] .agr-group-label')!.textContent).toBe('Design');
    const bar = host.querySelector<HTMLElement>('.agg-bar[data-task-id="A"]')!;
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(g.getTasks().find((t) => t.id === 'A')!.start).toBe('2026-01-06');
    g.destroy();
    expect(host.childElementCount).toBe(0);
  });
});
