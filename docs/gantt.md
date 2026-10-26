# Gantt

`createGantt(el, { tasks, zoom: 'day'|'week'|'month', onTasksChange })` renders an Aurum Grid task tree beside a timeline.
Drag bars to move, drag the right edge to resize, or focus a bar and use ←/→ (Shift resizes). Finish-to-start dependencies
auto-schedule successors; parents roll up dates and duration-weighted progress; the critical path is highlighted.
Pure helpers: `autoSchedule`, `validateTasks` (cycles, bad refs), `criticalPath`, `moveTask`, `resizeTask`, `tasksToCsv`.
