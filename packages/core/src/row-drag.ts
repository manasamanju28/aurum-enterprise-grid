import type { Grid } from './grid.js';
import type { RowNode } from './row-node.js';
import type { Column } from './column.js';
import { h, icon } from './utils.js';

/** Internal marker: the drop would leave the row where it is. */
const CURRENT = '\u0000current';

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
  outside?: boolean;
  lastX?: number;
  valid: boolean;
  reason: string;
  lastClientY: number;
  scrollRaf: number | null;
  handle: HTMLElement;
  column?: Column<T> | null;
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
    if (g.isInfinite()) return g.t('reorderNotAvailable', 'Reordering is not available with server-loaded rows');
    if (g.getSortColumns().length) return g.t('reorderClearSort', 'Clear sorting to reorder rows');
    if (g.isAnyFilterPresent()) return g.t('reorderClearFilters', 'Clear filters to reorder rows');
    if (g.options.treeData) return g.t('reorderRemoveGrouping', 'Remove grouping to reorder rows');
    if (g.getRowGroupColumns().length && !g.options.rowDragRegroup) return g.t('reorderRemoveGrouping', 'Remove grouping to reorder rows');
    return null;
  }

  createHandle(node: RowNode<T>, column?: Column<T> | null): HTMLElement {
    const btn = h('span', {
      class: 'agr-row-drag-handle',
      role: 'button',
      tabindex: '-1',
      'aria-label': this.grid.t('dragToReorderAria', 'Drag to reorder row (keyboard: Alt+Shift+Up or Down)'),
      title: this.grid.t('dragToReorderTitle', 'Drag to reorder · Alt+Shift+↑/↓'),
    }, [icon('grip', 14)]);
    btn.addEventListener('pointerdown', (e) => this.onPointerDown(e, node, btn, column ?? null));
    return btn;
  }

  private onPointerDown(e: PointerEvent, node: RowNode<T>, handle: HTMLElement, column: Column<T> | null = null): void {
    if (e.button !== 0 || this.grid.ignoresTouch(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const g = this.grid;
    const selected = g.getSelectedNodes();
    const nodes = node.selected && selected.length > 1 ? [...selected].sort((a, b) => (a.rowIndex ?? 0) - (b.rowIndex ?? 0)) : [node];
    this.session = {
      nodes, fromIndex: node.rowIndex ?? 0, pointerId: e.pointerId, startY: e.clientY, started: false,
      ghost: null, ghostStatus: null, indicator: null, insertion: null, valid: false, reason: '', lastClientY: e.clientY, scrollRaf: null, handle, column,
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
    const doc = this.grid.getGridDocument();
    doc.addEventListener('pointermove', move);
    doc.addEventListener('pointerup', up);
    doc.addEventListener('keydown', key, true);
    this.cleanup = [
      () => handle.removeEventListener('pointermove', move),
      () => handle.removeEventListener('pointerup', up),
      () => handle.removeEventListener('pointercancel', up),
      () => doc.removeEventListener('pointermove', move),
      () => doc.removeEventListener('pointerup', up),
      () => doc.removeEventListener('keydown', key, true),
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
    // colDef.rowDragText / gridOptions.rowDragText: your text for the dragged row(s)
    const textFn = (s.column?.colDef.rowDragText ?? g.options.rowDragText) as ((p: unknown, n: number) => string) | undefined;
    const defaultTextValue = s.nodes.length > 1 ? g.t('rowsCount', '{0} rows', [s.nodes.length]) : s.column ? g.getCellFormatted(lead, s.column.colId) : title;
    let customText: string | null = null;
    if (typeof textFn === 'function') {
      try {
        customText = String(textFn({ rowNode: lead, rowNodes: s.nodes, columns: s.column ? [s.column] : [], defaultTextValue }, s.nodes.length) ?? '');
      } catch (err) {
        console.error('Aurum Grid: rowDragText threw', err);
      }
    }
    s.ghost = customText != null ? h('div', { class: 'agr-drag-ghost agr-drag-ghost-text', role: 'presentation', 'data-testid': 'row-drag-ghost' }, [
      h('div', { class: 'agr-ghost-head' }, [icon('grip', 14), h('strong', { class: 'agr-ghost-title', text: customText })]),
      s.ghostStatus,
    ]) : h('div', { class: 'agr-drag-ghost', role: 'presentation', 'data-testid': 'row-drag-ghost' }, [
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
    g.announce(g.t('pickedUp', 'Picked up {0}. Move the pointer to choose a position, release to drop, Escape to cancel.', [title]));
  }

  private onPointerMove(e: PointerEvent): void {
    const s = this.session;
    if (!s) return;
    s.lastClientY = e.clientY;
    s.lastX = e.clientX;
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
    // rowDragLeave / rowDragEnter as the pointer leaves and comes back over the grid
    const root = g.eRoot.getBoundingClientRect();
    const outside = root.width > 0 && (clientY < root.top || clientY > root.bottom || (s.lastX != null && (s.lastX < root.left || s.lastX > root.right)));
    if (outside !== !!s.outside) {
      s.outside = outside;
      g.dispatch(outside ? 'rowDragLeave' : 'rowDragEnter', { node: s.nodes[0], nodes: s.nodes } as never);
    }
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
    s.reason = reason ?? (sameSpot ? CURRENT : '');
    const ind = s.indicator!;
    ind.style.top = `${g.rowTop(insertion) - 2}px`;
    ind.classList.toggle('agr-drop-invalid', !!reason);
    ind.classList.toggle('agr-drop-neutral', !reason && sameSpot);
    const target = g.getDisplayedRowAtIndex(Math.min(insertion, count - 1));
    const firstCol = g.getAllDisplayedColumns().find((c) => !c.colDef.checkboxSelection || c.colDef.field);
    const targetName = target && firstCol ? g.getCellFormatted(target, firstCol.colId) : '';
    const text = reason
      ? g.t('cantDropHere', "Can't drop here — {0}", [reason])
      : sameSpot
        ? g.t('currentPosition', 'Current position')
        : insertion >= count
          ? g.t('dropAtEnd', 'Drop at the end')
          : g.t('dropBefore', 'Drop before {0}', [targetName || g.t('rowN', 'row {0}', [insertion + 1])]);
    (ind.firstElementChild as HTMLElement).textContent = text;
    if (s.ghostStatus) {
      s.ghostStatus.replaceChildren(reason ? icon('block', 12) : icon('check', 12), h('span', { text: reason ? g.t('cantDrop', "Can't drop — {0}", [reason]) : sameSpot ? g.t('currentPosition', 'Current position') : g.t('moveToPosition', 'Move to position {0}', [Math.min(insertion, count) + (insertion > s.fromIndex ? 0 : 1)]) }));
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
      g.announce(g.t('moveCancelled', 'Move cancelled'));
      return;
    }
    if (!g.options.rowDragManaged) {
      g.dispatch('rowDragEnd', { node: s.nodes[0], nodes: s.nodes, overIndex: s.insertion, fromIndex: s.fromIndex } as never, g.options.onRowDragEnd);
      return;
    }
    if (!s.valid) {
      g.announce(s.reason && s.reason !== CURRENT ? g.t('cantMoveRow', "Can't move row: {0}", [s.reason]) : g.t('rowNotMoved', 'Row not moved'));
      return;
    }
    this.moveNodes(s.nodes, s.insertion, s.fromIndex);
  }

  /**
   * rowDragRegroup: rows dropped among another group's rows move into that group — the grouped columns
   * take that group's values (one undo step). Groups made with a groupInterval can't be targeted.
   */
  private regroup(nodes: RowNode<T>[], insertion: number): boolean {
    const g = this.grid;
    const count = g.getDisplayedRowCount();
    // the row just above the drop point decides the group (a group row means "into this group")
    const above = g.getDisplayedRowAtIndex(Math.max(0, Math.min(insertion, count) - 1));
    const below = g.getDisplayedRowAtIndex(Math.min(insertion, count - 1));
    const target = above && insertion > 0 ? above : below;
    if (!target) return false;
    const group: RowNode<T> | null = target.group && target.data === undefined ? (target.footer ? target.sibling : target) : target.parent;
    if (!group) return false;
    const path: Array<{ colId: string; key: string | null }> = [];
    for (let n: RowNode<T> | null = group; n && n.group; n = n.parent) path.unshift({ colId: n.field ?? '', key: n.key });
    const cols = g.getRowGroupColumns();
    if (cols.some((c) => c.colDef.groupInterval)) {
      g.announce(g.t('cantRegroupInterval', "Can't move rows into groups made from date ranges"));
      return true;
    }
    const changes: Array<{ node: RowNode<T>; colId: string; value: unknown }> = [];
    for (const node of nodes) {
      for (const { colId, key } of path) {
        const col = g.getColumn(colId);
        if (!col) continue;
        const current = g.getCellValue(node, colId);
        const asKey = current == null || current === '' ? '(Blanks)' : current instanceof Date ? null : String(current);
        if (asKey === key) continue;
        const value = key === '(Blanks)' ? null : typeof current === 'number' ? Number(key) : key;
        changes.push({ node, colId, value });
      }
    }
    if (!changes.length) {
      g.announce(g.t('rowNotMoved', 'Row not moved'));
      return true;
    }
    const res = g.setCellValues(changes, 'rowDrag', { ignoreEditable: true });
    g.refreshModel();
    g.dispatch('rowDragEnd', { node: nodes[0], nodes, overIndex: insertion, overNode: group } as never, g.options.onRowDragEnd);
    g.announce(g.t('movedToGroup', 'Moved to {0}', [path.map((p) => p.key).join(' › ')]) + (res.rejected ? g.t('fillRejected', ', {0} not editable or invalid', [res.rejected]) : ''));
    return true;
  }

  /** Move nodes so they land before displayed row `insertion`. */
  moveNodes(nodes: RowNode<T>[], insertion: number, fromIndex: number): void {
    const g = this.grid;
    if (g.getRowGroupColumns().length && g.options.rowDragRegroup && this.regroup(nodes, insertion)) return;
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
    g.announce(g.t('movedToPosition', 'Moved to position {0}', [newIndex + 1]));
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
      g.announce(g.t('cantMoveRow', "Can't move row: {0}", [reason]));
      return true;
    }
    const node = g.getDisplayedRowAtIndex(f.rowIndex);
    if (!node) return true;
    const count = g.getDisplayedRowCount();
    const up = e.key === 'ArrowUp';
    if ((up && f.rowIndex === 0) || (!up && f.rowIndex >= count - 1)) {
      g.announce(up ? g.t('alreadyAtTop', 'Already at the top') : g.t('alreadyAtBottom', 'Already at the bottom'));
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
