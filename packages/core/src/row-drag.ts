import type { Grid } from './grid.js';
import type { RowNode } from './row-node.js';
import { h, icon } from './utils.js';

interface DragSession<T> {
  nodes: RowNode<T>[];
  fromIndex: number;
  pointerId: number;
  startY: number;
  started: boolean;
  ghost: HTMLElement | null;
  ghostStatus: HTMLElement | null;
  indicator: HTMLElement | null;
  insertion: number | null;
  valid: boolean;
  reason: string;
  lastClientY: number;
  scrollRaf: number | null;
  handle: HTMLElement;
}

/**
 * Managed row dragging.
 * - Solid, opaque preview that follows the pointer and keeps the row's identifying values readable.
 * - The source row stays fully visible (outlined, labelled "Moving") — never faded.
 * - A labelled drop indicator shows where the row will land, and turns into a clear
 *   "can't drop" state when reordering isn't possible (e.g. while sorted or filtered).
 * - Keyboard: Alt+Shift+↑/↓ moves the focused row.
 */
export class RowDragController<T> {
  private session: DragSession<T> | null = null;
  private cleanup: Array<() => void> = [];

  constructor(private grid: Grid<T>) {}

  isDragging(node?: RowNode<T>): boolean {
    if (!this.session?.started) return false;
    return node ? this.session.nodes.includes(node) : true;
  }

  /** Why managed reordering is currently not possible, or null if it is. */
  blockedReason(): string | null {
    const g = this.grid;
    if (!g.options.rowDragManaged) return null;
    if (g.isInfinite()) return 'Reordering is not available with server-loaded rows';
    if (g.getSortColumns().length) return 'Clear sorting to reorder rows';
    if (g.isAnyFilterPresent()) return 'Clear filters to reorder rows';
    if (g.getRowGroupColumns().length || g.options.treeData) return 'Remove grouping to reorder rows';
    return null;
  }

  createHandle(node: RowNode<T>): HTMLElement {
    const btn = h('span', {
      class: 'agr-row-drag-handle',
      role: 'button',
      tabindex: '-1',
      'aria-label': 'Drag to reorder row (keyboard: Alt+Shift+Up or Down)',
      title: 'Drag to reorder · Alt+Shift+↑/↓',
    }, [icon('grip', 14)]);
    btn.addEventListener('pointerdown', (e) => this.onPointerDown(e, node, btn));
    return btn;
  }

  private onPointerDown(e: PointerEvent, node: RowNode<T>, handle: HTMLElement): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const g = this.grid;
    const selected = g.getSelectedNodes();
    const nodes = node.selected && selected.length > 1 ? [...selected].sort((a, b) => (a.rowIndex ?? 0) - (b.rowIndex ?? 0)) : [node];
    this.session = {
      nodes, fromIndex: node.rowIndex ?? 0, pointerId: e.pointerId, startY: e.clientY, started: false,
      ghost: null, ghostStatus: null, indicator: null, insertion: null, valid: false, reason: '', lastClientY: e.clientY, scrollRaf: null, handle,
    };
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* not supported */
    }
    const move = (ev: PointerEvent) => this.onPointerMove(ev);
    const up = (ev: PointerEvent) => this.finish(ev.type === 'pointercancel');
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.session) {
        ev.preventDefault();
        ev.stopPropagation();
        this.finish(true);
      }
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('keydown', key, true);
    this.cleanup = [
      () => handle.removeEventListener('pointermove', move),
      () => handle.removeEventListener('pointerup', up),
      () => handle.removeEventListener('pointercancel', up),
      () => document.removeEventListener('pointermove', move),
      () => document.removeEventListener('pointerup', up),
      () => document.removeEventListener('keydown', key, true),
    ];
  }

  private begin(e: PointerEvent): void {
    const s = this.session!;
    s.started = true;
    const g = this.grid;
    g.eRoot.classList.add('agr-row-dragging-active');
    // ghost — solid, opaque, uses theme tokens
    const lead = s.nodes[0];
    const cols = g.getAllDisplayedColumns().filter((c) => !c.colDef.checkboxSelection || c.colDef.field).slice(0, 5);
    const title = cols[0] ? g.getCellFormatted(lead, cols[0].colId) : `Row ${s.fromIndex + 1}`;
    const chips = cols.slice(1).map((c) =>
      h('span', { class: 'agr-ghost-field' }, [h('span', { class: 'agr-ghost-label', text: c.headerName }), h('span', { class: 'agr-ghost-value', text: g.getCellFormatted(lead, c.colId) })]),
    );
    s.ghostStatus = h('div', { class: 'agr-ghost-status', role: 'status' });
    s.ghost = h('div', { class: 'agr-drag-ghost', role: 'presentation', 'data-testid': 'row-drag-ghost' }, [
      h('div', { class: 'agr-ghost-head' }, [
        icon('grip', 14),
        h('strong', { class: 'agr-ghost-title', text: title }),
        s.nodes.length > 1 ? h('span', { class: 'agr-ghost-count', text: `+${s.nodes.length - 1} more` }) : null,
      ]),
      h('div', { class: 'agr-ghost-fields' }, chips),
      s.ghostStatus,
    ]);
    g.eRoot.append(s.ghost);
    s.indicator = h('div', { class: 'agr-drop-indicator', 'data-testid': 'row-drop-indicator', 'aria-hidden': 'true' }, [h('span', { class: 'agr-drop-label' })]);
    g.eBody.append(s.indicator);
    for (const n of s.nodes) g.refreshRowCells(n);
    g.dispatch('rowDragEnter', { node: lead, rowIndex: s.fromIndex, event: e });
    g.announce(`Picked up ${title}. Move the pointer to choose a position, release to drop, Escape to cancel.`);
  }

  private onPointerMove(e: PointerEvent): void {
    const s = this.session;
    if (!s) return;
    s.lastClientY = e.clientY;
    if (!s.started) {
      if (Math.abs(e.clientY - s.startY) < 4) return;
      this.begin(e);
    }
    this.positionGhost(e.clientX, e.clientY);
    this.updateTarget(e.clientY);
    this.autoScroll();
  }

  private positionGhost(x: number, y: number): void {
    const ghost = this.session?.ghost;
    if (!ghost) return;
    ghost.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y - 18)}px)`;
  }

  private updateTarget(clientY: number): void {
    const s = this.session!;
    const g = this.grid;
    const rect = g.eBody.getBoundingClientRect();
    const count = g.getDisplayedRowCount();
    const y = clientY - rect.top;
    let idx = g.rowIndexAtY(Math.max(0, y));
    const top = g.rowTop(idx);
    const bottom = g.rowTop(idx + 1);
    let insertion = y > (top + bottom) / 2 ? idx + 1 : idx;
    if (y < 0) insertion = 0;
    if (y > g.rowTop(count)) insertion = count;
    idx = Math.min(idx, count - 1);
    s.insertion = insertion;
    const reason = this.blockedReason();
    const sameSpot = s.nodes.length === 1 && (insertion === s.fromIndex || insertion === s.fromIndex + 1);
    s.valid = !reason && !sameSpot;
    s.reason = reason ?? (sameSpot ? 'Current position' : '');
    const ind = s.indicator!;
    ind.style.top = `${g.rowTop(insertion) - 2}px`;
    ind.classList.toggle('agr-drop-invalid', !!reason);
    ind.classList.toggle('agr-drop-neutral', !reason && sameSpot);
    const target = g.getDisplayedRowAtIndex(Math.min(insertion, count - 1));
    const firstCol = g.getAllDisplayedColumns().find((c) => !c.colDef.checkboxSelection || c.colDef.field);
    const targetName = target && firstCol ? g.getCellFormatted(target, firstCol.colId) : '';
    const text = reason
      ? `Can't drop here — ${reason}`
      : sameSpot
        ? 'Current position'
        : insertion >= count
          ? 'Drop at the end'
          : `Drop before ${targetName || `row ${insertion + 1}`}`;
    (ind.firstElementChild as HTMLElement).textContent = text;
    if (s.ghostStatus) {
      s.ghostStatus.replaceChildren(reason ? icon('block', 12) : icon('check', 12), h('span', { text: reason ? `Can't drop — ${reason}` : sameSpot ? 'Current position' : `Move to position ${Math.min(insertion, count) + (insertion > s.fromIndex ? 0 : 1)}` }));
    }
    s.ghost?.classList.toggle('agr-ghost-invalid', !!reason);
    g.eRoot.classList.toggle('agr-drop-not-allowed', !!reason);
    g.dispatch('rowDragMove', { node: s.nodes[0], overIndex: insertion, valid: s.valid } as never);
  }

  private autoScroll(): void {
    const s = this.session;
    if (!s || s.scrollRaf != null) return;
    const vp = this.grid.eViewport;
    const step = () => {
      if (!this.session?.started) return;
      const r = vp.getBoundingClientRect();
      const edge = 42;
      let dy = 0;
      if (s.lastClientY < r.top + edge + 40) dy = -Math.ceil((r.top + edge + 40 - s.lastClientY) / 4);
      else if (s.lastClientY > r.bottom - edge) dy = Math.ceil((s.lastClientY - (r.bottom - edge)) / 4);
      if (dy) {
        vp.scrollTop += dy;
        this.updateTarget(s.lastClientY);
        s.scrollRaf = requestAnimationFrame(step);
      } else s.scrollRaf = null;
    };
    s.scrollRaf = requestAnimationFrame(step);
  }

  private finish(cancel: boolean): void {
    const s = this.session;
    if (!s) return;
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
    try {
      s.handle.releasePointerCapture(s.pointerId);
    } catch {
      /* ignore */
    }
    if (s.scrollRaf != null) cancelAnimationFrame(s.scrollRaf);
    s.ghost?.remove();
    s.indicator?.remove();
    const g = this.grid;
    g.eRoot.classList.remove('agr-row-dragging-active', 'agr-drop-not-allowed');
    this.session = null;
    if (!s.started) return;
    for (const n of s.nodes) g.refreshRowCells(n);
    if (cancel || s.insertion == null) {
      g.dispatch('rowDragCancel', { node: s.nodes[0] });
      g.announce('Move cancelled');
      return;
    }
    if (!g.options.rowDragManaged) {
      g.dispatch('rowDragEnd', { node: s.nodes[0], nodes: s.nodes, overIndex: s.insertion, fromIndex: s.fromIndex } as never, g.options.onRowDragEnd);
      return;
    }
    if (!s.valid) {
      g.announce(s.reason && s.reason !== 'Current position' ? `Can't move row: ${s.reason}` : 'Row not moved');
      return;
    }
    this.moveNodes(s.nodes, s.insertion, s.fromIndex);
  }

  /** Move nodes so they land before displayed row `insertion`. */
  moveNodes(nodes: RowNode<T>[], insertion: number, fromIndex: number): void {
    const g = this.grid;
    const pageOffset = g.options.pagination ? g.paginationGetCurrentPage() * g.paginationGetPageSize() : 0;
    const target = pageOffset + insertion;
    const before = nodes.filter((n) => n.sourceIndex < target).length;
    const toIndex = target - before;
    g.clientModel.moveLeaves(nodes, toIndex);
    g.logAudit({ action: 'rowMove', rowId: nodes[0].id, detail: `${fromIndex} → ${toIndex - pageOffset}` });
    g.refreshModel();
    const newIndex = nodes[0].rowIndex ?? toIndex - pageOffset;
    const focus = g.getFocusedCell();
    if (focus) g.setFocusedCell(newIndex, focus.colId);
    g.dispatch('rowDragEnd', { node: nodes[0], nodes, overIndex: insertion, fromIndex, toIndex: newIndex } as never, g.options.onRowDragEnd);
    g.announce(`Moved to position ${newIndex + 1}`);
  }

  /** Keyboard reordering. Returns true if the key was handled. */
  handleKey(e: KeyboardEvent): boolean {
    const g = this.grid;
    if (!(e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))) return false;
    const f = g.getFocusedCell();
    const hasHandle = g.getAllDisplayedColumns().some((c) => c.colDef.rowDrag);
    if (!f || f.rowIndex < 0 || !hasHandle || !g.options.rowDragManaged) return false;
    e.preventDefault();
    const reason = this.blockedReason();
    if (reason) {
      g.announce(`Can't move row: ${reason}`);
      return true;
    }
    const node = g.getDisplayedRowAtIndex(f.rowIndex);
    if (!node) return true;
    const count = g.getDisplayedRowCount();
    const up = e.key === 'ArrowUp';
    if ((up && f.rowIndex === 0) || (!up && f.rowIndex >= count - 1)) {
      g.announce(up ? 'Already at the top' : 'Already at the bottom');
      return true;
    }
    this.moveNodes([node], up ? f.rowIndex - 1 : f.rowIndex + 2, f.rowIndex);
    return true;
  }

  destroy(): void {
    if (this.session) this.finish(true);
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
  }
}
