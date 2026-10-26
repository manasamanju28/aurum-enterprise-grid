import { useEffect, useMemo, useRef, useState, type ReactNode, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { compact, moveItem, resizeItem, addItem, stackLayout, layoutHeight, type LayoutItem, type WidgetConfig, type CrossFilter, type CrossFilterState } from '@aurum-grid/dashboard';
import { Btn, Toggle } from './components';

export const ROW_H = 56;
export const GAP = 16;
const COLS = 12;

export interface BoardState {
  widgets: WidgetConfig[];
  layout: LayoutItem[];
}

function loadBoard(key: string, fallback: BoardState): BoardState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    if (!Array.isArray(v?.widgets) || !Array.isArray(v?.layout)) return fallback;
    const widgets = (v.widgets as WidgetConfig[]).filter((w) => w && typeof w.id === 'string' && typeof w.title === 'string' && ['kpi', 'chart', 'grid', 'text', 'insights', 'explorer'].includes(w.type));
    const ids = new Set(widgets.map((w) => w.id));
    const layout = (v.layout as LayoutItem[]).filter((l) => ids.has(l.i) && [l.x, l.y, l.w, l.h].every(Number.isFinite));
    return widgets.length ? { widgets, layout: compact(layout) } : fallback;
  } catch {
    return fallback;
  }
}

/** Board state persisted per dashboard; returns setters and a reset. */
export function useBoard(key: string, defaults: BoardState) {
  const storageKey = `aurum-grid-demo.board.${key}`;
  const [state, setState] = useState<BoardState>(() => loadBoard(storageKey, defaults));
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(state));
        setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch {
        setSavedAt(null);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [state, storageKey]);
  return {
    ...state,
    savedAt,
    setLayout: (fn: (l: LayoutItem[]) => LayoutItem[]) => setState((s) => ({ ...s, layout: fn(s.layout) })),
    setWidgets: (fn: (w: WidgetConfig[]) => WidgetConfig[]) => setState((s) => ({ ...s, widgets: fn(s.widgets) })),
    addWidget: (w: WidgetConfig, size: { w: number; h: number; minW?: number; minH?: number }) =>
      setState((s) => ({ widgets: [...s.widgets, w], layout: addItem(s.layout, { i: w.id, ...size }, COLS) })),
    removeWidget: (id: string) => setState((s) => ({ widgets: s.widgets.filter((x) => x.id !== id), layout: compact(s.layout.filter((x) => x.i !== id), COLS) })),
    reset: () => {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        /* ignore */
      }
      setState(defaults);
      setSavedAt(null);
    },
  };
}

export type Board = ReturnType<typeof useBoard>;

/** Removable cross-filter chips with a Clear all action. */
export function FilterChips({ cf, filters, label }: { cf: CrossFilterState; filters: CrossFilter[]; label: (field: string) => string }) {
  return (
    <div className="chip-row" aria-label="Active cross-filters" role="group">
      {filters.length === 0 && <span className="hint" style={{ margin: 0 }}>No cross-filters. Click a bar or slice to filter related widgets.</span>}
      {filters.flatMap((f) => f.values.map((v) => (
        <span key={`${f.field}:${v}`} className="chip chip-active">
          {label(f.field)}: {v}
          <button type="button" className="chip-x" aria-label={`Remove ${label(f.field)} ${v} filter`} onClick={() => cf.remove(f.field, v)}>×</button>
        </span>
      )))}
      {filters.length > 0 && <Btn className="btn-sm" variant="ghost" onClick={() => cf.clear()}>Clear all</Btn>}
    </div>
  );
}

export function BoardToolbar({ board, editing, setEditing, extra }: { board: Board; editing: boolean; setEditing: (v: boolean) => void; extra?: ReactNode }) {
  return (
    <>
      <Toggle pressed={editing} onChange={setEditing} data-testid="edit-layout">{editing ? 'Done editing' : 'Edit layout'}</Toggle>
      {extra}
      <Btn variant="ghost" onClick={board.reset}>Reset layout</Btn>
      <span className="hint saved-note" role="status">{board.savedAt ? `Layout saved in this browser at ${board.savedAt}` : 'Layout is saved automatically'}</span>
    </>
  );
}

/**
 * 12-column dashboard grid. In edit mode, drag a widget by its header to move it and by the
 * corner to resize; the header's move button takes arrow keys (Shift = resize).
 * Below 760px widgets stack in reading order.
 */
export function BoardGrid({ board, editing, render, kinds }: {
  board: Board;
  editing: boolean;
  render: (w: WidgetConfig, size: { width: number; height: number; stacked: boolean }) => ReactNode;
  /** Widget types that size to their content when stacked. */
  kinds?: { auto?: string[] };
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  const [drag, setDrag] = useState<{ id: string; mode: 'move' | 'resize'; target: LayoutItem } | null>(null);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const stacked = width < 760;
  const colW = (width - GAP * (COLS - 1)) / COLS;
  const shown = useMemo(() => (stacked ? stackLayout(board.layout, 1) : board.layout), [stacked, board.layout]);
  const px = (it: LayoutItem) => ({ left: it.x * (colW + GAP), top: it.y * (ROW_H + GAP), width: it.w * colW + (it.w - 1) * GAP, height: it.h * ROW_H + (it.h - 1) * GAP });
  const titleOf = (id: string) => board.widgets.find((w) => w.id === id)?.title ?? id;

  const startDrag = (e: ReactPointerEvent, id: string, mode: 'move' | 'resize') => {
    if (!editing || stacked || e.button !== 0) return;
    if (mode === 'move' && (e.target as HTMLElement).closest('button:not(.drag-handle), input, select, a')) return;
    e.preventDefault();
    const item = board.layout.find((l) => l.i === id)!;
    const sx = e.clientX;
    const sy = e.clientY;
    let target = { ...item };
    setDrag({ id, mode, target });
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - sx) / (colW + GAP));
      const dy = Math.round((ev.clientY - sy) / (ROW_H + GAP));
      target = mode === 'move'
        ? { ...item, x: Math.max(0, Math.min(COLS - item.w, item.x + dx)), y: Math.max(0, item.y + dy) }
        : { ...item, w: Math.max(item.minW ?? 2, Math.min(COLS - item.x, item.w + dx)), h: Math.max(item.minH ?? 2, item.h + dy) };
      setDrag({ id, mode, target });
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      setDrag(null);
      board.setLayout((l) => (mode === 'move' ? moveItem(l, id, target.x, target.y, COLS) : resizeItem(l, id, target.w, target.h, COLS)));
      setAnnounce(mode === 'move' ? `Moved ${titleOf(id)}` : `Resized ${titleOf(id)} to ${target.w} by ${target.h}`);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  const keyMove = (e: ReactKeyboardEvent, id: string) => {
    const dirs: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const d = dirs[e.key];
    if (!d || !editing) return;
    e.preventDefault();
    const it = board.layout.find((l) => l.i === id)!;
    if (e.shiftKey) {
      const w = Math.max(it.minW ?? 2, Math.min(COLS - it.x, it.w + d[0]));
      const hh = Math.max(it.minH ?? 2, it.h + d[1]);
      board.setLayout((l) => resizeItem(l, id, w, hh, COLS));
      setAnnounce(`${titleOf(id)} is ${w} columns wide and ${hh} rows tall`);
    } else {
      const x = Math.max(0, Math.min(COLS - it.w, it.x + d[0]));
      const y = Math.max(0, it.y + d[1]);
      board.setLayout((l) => moveItem(l, id, x, y, COLS));
      setAnnounce(`${titleOf(id)} moved to column ${x + 1}, row ${y + 1}`);
    }
  };

  return (
    <div ref={host} className={`dash-grid ${stacked ? 'dash-stacked' : ''} ${editing ? 'editing' : ''}`} style={{ height: stacked ? 'auto' : layoutHeight(board.layout) * (ROW_H + GAP) }} data-testid="board">
      <span className="sr" role="status" aria-live="polite">{announce}</span>
      {drag && !stacked && (() => {
        const g = px(drag.target);
        return <div className="drop-ghost" style={{ left: g.left, top: g.top, width: g.width, height: g.height }} />;
      })()}
      {shown.map((it) => {
        const w = board.widgets.find((x) => x.id === it.i);
        if (!w) return null;
        const live = drag?.id === it.i && drag.mode === 'resize' ? { ...it, w: drag.target.w, h: drag.target.h } : it;
        const g = px(live);
        const autoHeight = stacked && (kinds?.auto ?? ['kpi', 'text', 'insights']).includes(w.type);
        const stackedH = Math.max(w.type === 'grid' ? 380 : 300, it.h * 40);
        const style = stacked
          ? { height: autoHeight ? 'auto' : stackedH }
          : { transform: `translate(${g.left}px, ${g.top}px)`, width: g.width, height: g.height };
        const isKpi = w.type === 'kpi';
        return (
          <section key={w.id} className={`widget widget-${w.type} ${drag?.id === w.id ? 'is-dragging' : ''}`} aria-labelledby={`${w.id}-title`} style={style} data-widget={w.id}>
            <div className={`widget-head ${editing && !stacked ? 'is-draggable' : ''}`} onPointerDown={(e) => startDrag(e, w.id, 'move')}>
              {editing && !stacked && (
                <button type="button" className="icon-btn drag-handle" aria-label={`Move ${w.title}. Arrow keys move, Shift+arrows resize.`} title="Drag the header or use arrow keys"
                  onKeyDown={(e) => keyMove(e, w.id)}>⠿</button>
              )}
              <h3 className="widget-title" id={`${w.id}-title`}>{w.title}</h3>
              {editing && <Btn className="btn-sm" variant="ghost" aria-label={`Remove ${w.title}`} onClick={() => board.removeWidget(w.id)}>Remove</Btn>}
            </div>
            <div className={`widget-body ${w.type === 'grid' ? 'flush' : ''} ${isKpi ? 'kpi-body' : ''}`}>
              {render(w, { width: stacked ? width : g.width, height: stacked ? (autoHeight ? 0 : stackedH) : g.height, stacked })}
            </div>
            {editing && !stacked && <div className="resize-handle" aria-hidden="true" onPointerDown={(e) => startDrag(e, w.id, 'resize')} />}
          </section>
        );
      })}
    </div>
  );
}
