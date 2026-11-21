import type { Grid } from './grid.js';
import type { RowNode } from './row-node.js';
import type { Column } from './column.js';
import { h, icon, getPath, setPath, insertAll } from './utils.js';
import { createComponent, type ComponentHandle } from './components.js';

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
  /** The leaf order before the drag, to put back when a live move is cancelled. */
  originalOrder?: RowNode<T>[];
  /** Rows were moved while dragging (managed, suppressMoveWhenRowDragging off). */
  movedLive?: boolean;
  /** The drop zone (api.addRowDropZone) the pointer is over. */
  zone?: RowDropZoneParams | null;
  /** Custom drag image (gridOptions.dragAndDropImageComponent). */
  image?: ComponentHandle | null;
  /** Started from anywhere on the row (rowDragEntireRow). */
  entireRow?: boolean;
  /** isRowValidDropPosition: the drop position it chose. */
  position?: 'above' | 'below' | 'inside' | 'none';
  dropTarget?: RowNode<T> | null;
  highlight?: boolean;
}

/** A drop zone outside the grid (AG Grid RowDropZoneParams). */
export interface RowDropZoneParams {
  getContainer: () => HTMLElement;
  onDragEnter?: (e: RowDragZoneEvent) => void;
  onDragLeave?: (e: RowDragZoneEvent) => void;
  onDragging?: (e: RowDragZoneEvent) => void;
  onDragStop?: (e: RowDragZoneEvent) => void;
  onDragCancel?: (e: RowDragZoneEvent) => void;
}

/** What a drop zone's callbacks receive. */
export interface RowDragZoneEvent {
  type: 'rowDragEnter' | 'rowDragLeave' | 'rowDragMove' | 'rowDragEnd' | 'rowDragCancel';
  node: RowNode;
  nodes: RowNode[];
  event: PointerEvent | MouseEvent | null;
  x: number;
  y: number;
  vDirection: 'up' | 'down' | null;
  overIndex: number;
  overNode: RowNode | undefined;
  api: unknown;
  context: unknown;
  /** The grid the rows come from. */
  sourceApi: unknown;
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
  private zones: RowDropZoneParams[] = [];

  constructor(private grid: Grid<T>) {}

  /** api.addRowDropZone: rows dragged from this grid can be dropped on this element. */
  addZone(params: RowDropZoneParams): void {
    if (!params || typeof params.getContainer !== 'function') return;
    // one zone per container: adding the same container again replaces it
    const el = params.getContainer();
    this.zones = this.zones.filter((z) => z !== params && z.getContainer() !== el);
    this.zones.push(params);
  }

  /** api.removeRowDropZone: by the params object, or any params with the same container. */
  removeZone(params: RowDropZoneParams | { getContainer: () => HTMLElement }): void {
    const el = params?.getContainer?.();
    this.zones = this.zones.filter((z) => z !== params && z.getContainer() !== el);
  }

  /** api.getRowDropZoneParams: this grid as a drop zone for rows dragged from another grid. */
  zoneParamsForThisGrid(events: Partial<Omit<RowDropZoneParams, 'getContainer'>> = {}): RowDropZoneParams {
    const g = this.grid;
    const local = (e: RowDragZoneEvent): RowDragZoneEvent => {
      const rect = g.eBody.getBoundingClientRect();
      const y = (e.event ? e.event.clientY : rect.top) - rect.top;
      const count = g.getDisplayedRowCount();
      const overIndex = y < 0 || y > g.rowTop(count) ? -1 : Math.min(g.rowIndexAtY(Math.max(0, y)), count - 1);
      return { ...e, y, overIndex, overNode: overIndex >= 0 ? g.getDisplayedRowAtIndex(overIndex) ?? undefined : undefined, api: g, context: g.options.context };
    };
    const relay = (type: RowDragZoneEvent['type'], cb?: (e: RowDragZoneEvent) => void) => (e: RowDragZoneEvent) => {
      const ev = local(e);
      g.dispatch(type, ev as never);
      cb?.(ev);
    };
    return {
      getContainer: () => g.eRoot,
      onDragEnter: relay('rowDragEnter', events.onDragEnter),
      onDragLeave: relay('rowDragLeave', events.onDragLeave),
      onDragging: relay('rowDragMove', events.onDragging),
      onDragStop: relay('rowDragEnd', events.onDragStop),
      onDragCancel: relay('rowDragCancel', events.onDragCancel),
    };
  }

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
    // tree data can be rearranged when the tree comes from parent ids, nested rows, or getDataPath
    if (g.options.treeData && !this.treeDrag()) return g.t('reorderRemoveGrouping', 'Remove grouping to reorder rows');
    if (g.getRowGroupColumns().length && !g.options.rowDragRegroup) return g.t('reorderRemoveGrouping', 'Remove grouping to reorder rows');
    return null;
  }

  /** Managed dragging in tree data built from treeDataParentIdField / treeDataChildrenField, or getDataPath + setDataPath. */
  treeDrag(): 'parentId' | 'children' | 'path' | null {
    const o = this.grid.options;
    if (!o.treeData || !o.rowDragManaged) return null;
    if (o.getDataPath) return o.setDataPath || this.pathWriter() ? 'path' : null;
    return o.treeDataParentIdField ? 'parentId' : o.treeDataChildrenField ? 'children' : null;
  }

  private writer: { sample: unknown; write: ((data: T, path: string[]) => void) | null } | null = null;

  /**
   * Without setDataPath: work out where getDataPath reads the path from, so dragging can write the new one
   * back. Handles an array field (`d => d.path`), a delimited string (`d => d.path.split('/')`), and either
   * one level down (`d => d.meta.path`). Checked on a copy of a row first; null if it can't be worked out.
   */
  pathWriter(): ((data: T, path: string[]) => void) | null {
    const g = this.grid;
    const get = g.options.getDataPath;
    if (!get) return null;
    const sample = g.clientModel.leafOrder().find((n) => n.data !== undefined)?.data;
    if (sample === undefined) return null;
    if (this.writer && this.writer.sample === sample) return this.writer.write;
    let write: ((data: T, path: string[]) => void) | null = null;
    try {
      const path = get(sample as T);
      const SEPS = ['/', ' / ', '\\', '|', ' > ', '>', '.', ':', ',', ' '];
      const find = (obj: Record<string, unknown>, depth: number, at: string[]): string[] | { keys: string[]; sep: string } | null => {
        for (const [k, v] of Object.entries(obj)) {
          if (v === path || (Array.isArray(v) && v.length === path.length && v.every((x, i) => String(x) === path[i]))) return [...at, k];
          if (typeof v === 'string') for (const sep of SEPS) if (v.split(sep).length === path.length && v.split(sep).every((x, i) => x === path[i])) return { keys: [...at, k], sep };
          if (depth > 0 && v && typeof v === 'object' && !Array.isArray(v)) {
            const r = find(v as Record<string, unknown>, depth - 1, [...at, k]);
            if (r) return r;
          }
        }
        return null;
      };
      const hit = sample && typeof sample === 'object' ? find(sample as Record<string, unknown>, 1, []) : null;
      if (hit) {
        const keys = Array.isArray(hit) ? hit : hit.keys;
        const sep = Array.isArray(hit) ? null : hit.sep;
        const candidate = (data: T, p: string[]) => {
          let o = data as Record<string, unknown>;
          for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
          o[keys[keys.length - 1]] = sep == null ? [...p] : p.join(sep);
        };
        // prove it on a copy: writing a path must make getDataPath return it
        const copy = JSON.parse(JSON.stringify(sample)) as T;
        const probe = ['__agr_a', '__agr_b'];
        candidate(copy, probe);
        const back = get(copy);
        if (back.length === 2 && back[0] === probe[0] && back[1] === probe[1]) write = candidate;
      }
    } catch {
      write = null;
    }
    this.writer = { sample, write };
    return write;
  }

  private hover: { node: RowNode<T> | null; since: number; timer: ReturnType<typeof setTimeout> | null } = { node: null, since: 0, timer: null };

  /**
   * Tree data: where the rows would go. Above / below a row makes them its siblings; holding the pointer over
   * a row for rowDragInsertDelay (500ms) drops them inside it (a closed parent opens).
   */
  private treeTarget(overNode: RowNode<T> | undefined, y: number, overTop: number, overH: number): { target: RowNode<T>; position: 'above' | 'below' | 'inside' } | null {
    const g = this.grid;
    const s = this.session!;
    if (!overNode) {
      const last = g.getDisplayedRowAtIndex(g.getDisplayedRowCount() - 1);
      return last ? { target: last, position: 'below' } : null;
    }
    const delay = g.options.rowDragInsertDelay ?? 500;
    if (this.hover.node !== overNode) {
      if (this.hover.timer) clearTimeout(this.hover.timer);
      this.hover = { node: overNode, since: Date.now(), timer: null };
      // re-check after the delay even if the pointer doesn't move
      this.hover.timer = setTimeout(() => {
        this.hover.timer = null;
        if (this.session === s && s.started) this.updateTarget(s.lastClientY);
      }, delay);
    }
    const held = Date.now() - this.hover.since >= delay;
    if (held && !s.nodes.includes(overNode)) {
      if (overNode.group && !overNode.expanded) g.setRowNodeExpanded(overNode, true);
      return { target: overNode, position: 'inside' };
    }
    return { target: overNode, position: y - overTop < overH / 2 ? 'above' : 'below' };
  }

  /** Tree data: is `target` one of the dragged rows or below one of them? (a row can't go inside itself) */
  private insideDragged(target: RowNode<T> | null): boolean {
    const s = this.session!;
    for (let p = target; p; p = p.parent) if (s.nodes.includes(p)) return true;
    return false;
  }

  /** Tree data drop: give the rows their new parent (in the data) and place them by the target. */
  private treeDrop(nodes: RowNode<T>[], target: RowNode<T>, position: 'above' | 'below' | 'inside'): void {
    const g = this.grid;
    const mode = this.treeDrag();
    const newParent = position === 'inside' ? target : target.parent;
    const field = g.options.treeDataParentIdField;
    if (mode === 'parentId' && field) {
      for (const n of nodes) setPath(n.data as Record<string, unknown>, field, newParent ? newParent.id : null);
      // place the rows next to the target in source order
      const order = g.clientModel.leafOrder().filter((n) => !nodes.includes(n));
      const at = position === 'inside' ? order.length : order.indexOf(target) + (position === 'below' ? 1 : 0);
      insertAll(order, Math.max(0, at), nodes);
      g.clientModel.setLeafOrder(order);
    } else if (mode === 'path') {
      const o = g.options;
      // a row's path: from its data, or (a filler group with no data) from the keys above it
      const pathOf = (n: RowNode<T> | null): string[] => {
        if (!n) return [];
        if (n.data !== undefined) return o.getDataPath!(n.data as T);
        const keys: string[] = [];
        for (let p: RowNode<T> | null = n; p && p.level >= 0; p = p.parent) if (p.key != null) keys.unshift(String(p.key));
        return keys;
      };
      const writePath = o.setDataPath ?? this.pathWriter()!;
      const parentPath = pathOf(newParent);
      const leaves = g.clientModel.leafOrder();
      const moved: RowNode<T>[] = [];
      for (const n of nodes) {
        const old = pathOf(n);
        const base = [...parentPath, old[old.length - 1]];
        for (const leaf of leaves) {
          if (leaf.data === undefined) continue;
          const lp = o.getDataPath!(leaf.data as T);
          if (lp.length < old.length || old.some((k, i) => lp[i] !== k)) continue;
          writePath(leaf.data as T, [...base, ...lp.slice(old.length)]);
          moved.push(leaf);
        }
      }
      const order = leaves.filter((n) => !moved.includes(n));
      let at = order.length;
      if (position !== 'inside') {
        // the first leaf at or under the target, or the one after its last leaf
        const tp = pathOf(target);
        const under = (n: RowNode<T>) => n.data !== undefined && tp.every((k, i) => o.getDataPath!(n.data as T)[i] === k);
        const first = order.findIndex(under);
        let last = -1;
        order.forEach((n, i) => under(n) && (last = i));
        at = position === 'above' ? (first < 0 ? order.length : first) : last < 0 ? order.length : last + 1;
      }
      insertAll(order, Math.max(0, at), moved);
      g.clientModel.setLeafOrder(order);
    } else if (mode === 'children') {
      const cf = g.options.treeDataChildrenField!;
      const kidsOf = (p: RowNode<T> | null): T[] => {
        if (!p) return (g.clientModel.rootRows ?? []) as T[];
        let arr = getPath(p.data as object, cf) as T[] | undefined;
        if (!Array.isArray(arr)) {
          arr = [];
          setPath(p.data as Record<string, unknown>, cf, arr);
        }
        return arr;
      };
      for (const n of nodes) {
        const from = kidsOf(g.clientModel.treeParentOf.get(n) ?? null);
        const i = from.indexOf(n.data as T);
        if (i >= 0) from.splice(i, 1);
      }
      const to = kidsOf(newParent);
      let at = position === 'inside' ? to.length : to.indexOf(target.data as T) + (position === 'below' ? 1 : 0);
      if (at < 0) at = to.length;
      insertAll(to, at, nodes.map((n) => n.data as T));
      g.clientModel.setRowData((g.clientModel.rootRows ?? []) as T[]);
    }
    g.refreshModel();
    g.dispatch('rowDragEnd', { node: nodes[0], nodes, overNode: target, overIndex: target.rowIndex ?? -1, newParent, position } as never, g.options.onRowDragEnd);
    g.announce(g.t('movedToPosition', 'Moved to position {0}', [(nodes[0].rowIndex ?? 0) + 1]));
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

  /** rowDragEntireRow: a press anywhere on the row can start a drag (after the pointer moves). */
  startFromRow(e: PointerEvent, node: RowNode<T>, rowEl: HTMLElement): void {
    this.onPointerDown(e, node, rowEl, null, true);
  }

  private onPointerDown(e: PointerEvent, node: RowNode<T>, handle: HTMLElement, column: Column<T> | null = null, entireRow = false): void {
    if (e.button !== 0 || this.grid.ignoresTouch(e) || this.grid.options.suppressRowDrag) return;
    if (!entireRow) {
      e.preventDefault();
      e.stopPropagation();
    }
    const g = this.grid;
    const selected = g.getSelectedNodes();
    // rowDragMultiRow: dragging a selected row takes the other selected rows with it
    const nodes = g.options.rowDragMultiRow && node.selected && selected.length > 1 ? [...selected].sort((a, b) => (a.rowIndex ?? 0) - (b.rowIndex ?? 0)) : [node];
    this.session = {
      nodes, fromIndex: node.rowIndex ?? 0, pointerId: e.pointerId, startY: e.clientY, started: false,
      ghost: null, ghostStatus: null, indicator: null, insertion: null, valid: false, reason: '', lastClientY: e.clientY, scrollRaf: null, handle, column, entireRow,
    };
    if (!entireRow) {
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        /* not supported */
      }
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
    // dragAndDropImageComponent: your drag image instead of the built-in one (setIcon / setLabel are called as it moves)
    const imageComp = g.options.dragAndDropImageComponent;
    if (imageComp) {
      const dragItemName = customText ?? defaultTextValue;
      s.image = createComponent(imageComp as never, {
        ...(g.options.dragAndDropImageComponentParams as object | undefined),
        dragSource: { type: 'RowDrag', eElement: s.handle, dragItemName, getDragItem: () => ({ rowNode: lead, rowNodes: s.nodes, columns: s.column ? [s.column] : [] }) },
        api: g,
        context: g.options.context,
      }, 'dragAndDropImageComponent');
      const inst = s.image.instance as { setLabel?(l: string): void } | null;
      inst?.setLabel?.(dragItemName);
      s.ghost = h('div', { class: 'agr-drag-ghost agr-drag-ghost-custom', role: 'presentation', 'data-testid': 'row-drag-ghost' }, [s.image.element]);
      s.ghostStatus = null;
    }
    g.eRoot.append(s.ghost);
    if (g.options.rowDragManaged && !g.options.suppressMoveWhenRowDragging) s.originalOrder = g.clientModel.leafOrder();
    s.indicator = h('div', { class: 'agr-drop-indicator', 'data-testid': 'row-drop-indicator', 'aria-hidden': 'true' }, [h('span', { class: 'agr-drop-label' })]);
    g.eBody.append(s.indicator);
    for (const n of s.nodes) g.refreshRowCells(n);
    g.dispatch('rowDragEnter', { node: lead, nodes: s.nodes, rowIndex: s.fromIndex, overIndex: s.fromIndex, overNode: lead, event: e, y: e.clientY - g.eBody.getBoundingClientRect().top, vDirection: null } as never);
    g.announce(g.t('pickedUp', 'Picked up {0}. Move the pointer to choose a position, release to drop, Escape to cancel.', [title]));
  }

  private onPointerMove(e: PointerEvent): void {
    const s = this.session;
    if (!s) return;
    s.lastClientY = e.clientY;
    s.lastX = e.clientX;
    if (!s.started) {
      if (Math.abs(e.clientY - s.startY) < 4) return;
      // a drag from anywhere on the row: don't select text or extend a selection while it moves
      if (s.entireRow) this.grid.getGridDocument().getSelection?.()?.removeAllRanges();
      this.begin(e);
    }
    this.positionGhost(e.clientX, e.clientY);
    if (this.updateZones(e)) return;
    this.updateTarget(e.clientY, e);
    this.autoScroll();
  }

  /** The drop zone under the pointer: enter / leave / dragging callbacks. Returns true while over one. */
  private updateZones(e: PointerEvent | null): boolean {
    const s = this.session!;
    const g = this.grid;
    const x = e?.clientX ?? s.lastX ?? 0;
    const y = e?.clientY ?? s.lastClientY;
    const over = this.zones.find((z) => {
      const r = z.getContainer().getBoundingClientRect();
      return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }) ?? null;
    const ev = (type: RowDragZoneEvent['type']): RowDragZoneEvent => ({
      type, node: s.nodes[0], nodes: s.nodes, event: e, x, y, vDirection: y < s.lastClientY ? 'up' : y > s.lastClientY ? 'down' : null,
      overIndex: -1, overNode: undefined, api: g, context: g.options.context, sourceApi: g,
    });
    if (over !== (s.zone ?? null)) {
      if (s.zone) s.zone.onDragLeave?.(ev('rowDragLeave'));
      s.zone = over;
      if (over) over.onDragEnter?.(ev('rowDragEnter'));
    }
    if (!over) {
      s.indicator?.classList.remove('agr-drop-hidden-zone');
      return false;
    }
    over.onDragging?.(ev('rowDragMove'));
    s.indicator?.classList.add('agr-drop-hidden-zone');
    return true;
  }

  /** Where the drop lands, for api.getRowDropPositionIndicator. */
  private setHighlight(): void {
    const s = this.session;
    const g = this.grid;
    if (!s || !s.started || !s.valid && !s.highlight) {
      g.setRowDropPositionIndicator({ row: null, dropIndicatorPosition: 'none' });
      return;
    }
    const count = g.getDisplayedRowCount();
    if (s.position && s.dropTarget) g.setRowDropPositionIndicator({ row: s.dropTarget, dropIndicatorPosition: s.position });
    else if (s.insertion != null && s.insertion >= count) g.setRowDropPositionIndicator({ row: g.getDisplayedRowAtIndex(count - 1) ?? null, dropIndicatorPosition: 'below' });
    else if (s.insertion != null) g.setRowDropPositionIndicator({ row: g.getDisplayedRowAtIndex(s.insertion) ?? null, dropIndicatorPosition: 'above' });
  }

  private positionGhost(x: number, y: number): void {
    const ghost = this.session?.ghost;
    if (!ghost) return;
    ghost.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y - 18)}px)`;
  }

  private updateTarget(clientY: number, pointerEvent: PointerEvent | null = null): void {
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
    let reason = this.blockedReason();
    let sameSpot = s.nodes.length === 1 && (insertion === s.fromIndex || insertion === s.fromIndex + 1);
    // gridOptions.isRowValidDropPosition: refuse the drop, or choose the rows, target and position
    s.position = undefined;
    s.dropTarget = null;
    s.highlight = false;
    if (this.treeDrag() && !reason) {
      const overNode0 = count && y >= 0 && y <= g.rowTop(count) ? g.getDisplayedRowAtIndex(idx) ?? undefined : undefined;
      const t = this.treeTarget(overNode0, y, overNode0 ? g.rowTop(idx) : 0, overNode0 ? g.rowTop(idx + 1) - g.rowTop(idx) : 0);
      if (t) {
        s.position = t.position;
        s.dropTarget = t.target;
        s.highlight = true;
        insertion = t.position === 'below' ? (t.target.rowIndex ?? 0) + 1 : t.target.rowIndex ?? 0;
        s.insertion = insertion;
        if (this.insideDragged(t.target) && !(t.position !== 'inside' && s.nodes.includes(t.target))) reason = g.t('dropNotAllowed', 'This position is not allowed');
        sameSpot = s.nodes.includes(t.target);
      }
    }
    const check = g.options.isRowValidDropPosition;
    if (check && !reason) {
      const overNode = count && y >= 0 && y <= g.rowTop(count) ? g.getDisplayedRowAtIndex(idx) ?? undefined : undefined;
      const atEnd = insertion >= count;
      const target = atEnd ? g.getDisplayedRowAtIndex(count - 1) ?? null : g.getDisplayedRowAtIndex(insertion) ?? null;
      const position: 'above' | 'below' = atEnd ? 'below' : 'above';
      const overTop = overNode ? g.rowTop(idx) : 0;
      const overH = overNode ? g.rowTop(idx + 1) - overTop : 0;
      const pointerPos = !overNode ? 'none' : y - overTop < overH / 2 ? 'above' : 'below';
      let res: unknown;
      try {
        res = check({
          draggingEvent: pointerEvent ? { event: pointerEvent, x: (s.lastX ?? 0) - rect.left, y, vDirection: null, hDirection: null } : null,
          rowDragManaged: !!g.options.rowDragManaged,
          suppressMoveWhenRowDragging: !!g.options.suppressMoveWhenRowDragging,
          sameGrid: true,
          withinGrid: true,
          rootNode: g.clientModel.root,
          y,
          moved: !sameSpot,
          overNode,
          overIndex: overNode ? idx : -1,
          pointerPos,
          position,
          source: s.nodes[0],
          target,
          newParent: target?.parent ?? null,
          rows: s.nodes,
          allowed: !sameSpot,
          api: g,
          context: g.options.context,
        } as never);
      } catch (err) {
        console.error('Aurum Grid: isRowValidDropPosition threw', err);
      }
      if (res === false || (res && typeof res === 'object' && ((res as { allowed?: boolean }).allowed === false || (res as { position?: string }).position === 'none' || ((res as { rows?: unknown[] }).rows && !(res as { rows: unknown[] }).rows.length)))) {
        reason = g.t('dropNotAllowed', 'This position is not allowed');
        s.highlight = !!(res && typeof res === 'object' && (res as { highlight?: boolean }).highlight);
      } else if (res && typeof res === 'object') {
        const r = res as { rows?: RowNode<T>[] | null; position?: 'above' | 'below' | 'inside'; target?: RowNode<T> | null; highlight?: boolean };
        if (r.rows?.length) s.nodes = r.rows;
        const t = r.target ?? target;
        if (r.position && t) {
          s.position = r.position;
          s.dropTarget = t;
          const ti = t.rowIndex ?? insertion;
          if (r.position === 'above') insertion = ti;
          else if (r.position === 'below') insertion = ti + 1;
          s.insertion = insertion;
        }
        s.highlight = !!r.highlight;
        sameSpot = s.nodes.length === 1 && (insertion === s.fromIndex || insertion === s.fromIndex + 1) && s.position !== 'inside';
      }
    }
    s.valid = !reason && !sameSpot;
    s.reason = reason ?? (sameSpot ? CURRENT : '');
    this.setHighlight();
    const ind = s.indicator!;
    // unmanaged dragging shows no drop line unless isRowValidDropPosition asks for one (highlight)
    ind.classList.toggle('agr-drop-hidden', !g.options.rowDragManaged && !s.highlight);
    ind.classList.toggle('agr-drop-inside', s.position === 'inside');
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
    const img = s.image?.instance as { setIcon?(name: string | null, shake: boolean): void } | null | undefined;
    img?.setIcon?.(reason ? 'notAllowed' : 'move', false);
    const overNode = g.getDisplayedRowAtIndex(Math.min(insertion, count - 1)) ?? undefined;
    g.dispatch('rowDragMove', { node: s.nodes[0], nodes: s.nodes, overIndex: insertion, overNode, y, vDirection: null, valid: s.valid, event: pointerEvent } as never);
    // managed dragging moves the rows as the pointer moves (unless suppressMoveWhenRowDragging)
    if (s.valid && g.options.rowDragManaged && !g.options.suppressMoveWhenRowDragging && !this.treeDrag() && s.position !== 'inside' && !(g.getRowGroupColumns().length && g.options.rowDragRegroup)) {
      this.moveNodes(s.nodes, insertion, s.fromIndex, true);
      s.movedLive = true;
      s.fromIndex = s.nodes[0].rowIndex ?? s.fromIndex;
      s.valid = false;
      s.reason = CURRENT;
      ind.classList.add('agr-drop-neutral');
      (ind.firstElementChild as HTMLElement).textContent = g.t('currentPosition', 'Current position');
    }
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
    s.image?.destroy();
    s.indicator?.remove();
    const g = this.grid;
    g.eRoot.classList.remove('agr-row-dragging-active', 'agr-drop-not-allowed');
    this.session = null;
    if (this.hover.timer) clearTimeout(this.hover.timer);
    this.hover = { node: null, since: 0, timer: null };
    if (!s.started) return;
    g.setRowDropPositionIndicator({ row: null, dropIndicatorPosition: 'none' });
    for (const n of s.nodes) g.refreshRowCells(n);
    const zoneEvent = (type: RowDragZoneEvent['type']): RowDragZoneEvent => ({
      type, node: s.nodes[0], nodes: s.nodes, event: null, x: s.lastX ?? 0, y: s.lastClientY, vDirection: null,
      overIndex: -1, overNode: undefined, api: g, context: g.options.context, sourceApi: g,
    });
    if (s.zone) {
      // dropped on (or cancelled over) a drop zone outside the grid
      if (cancel) s.zone.onDragCancel?.(zoneEvent('rowDragCancel'));
      else s.zone.onDragStop?.(zoneEvent('rowDragEnd'));
      if (s.movedLive && s.originalOrder) this.restoreOrder(s.originalOrder);
      return;
    }
    if (cancel || s.insertion == null) {
      if (s.movedLive && s.originalOrder) this.restoreOrder(s.originalOrder);
      g.dispatch('rowDragCancel', { node: s.nodes[0], nodes: s.nodes });
      g.announce(g.t('moveCancelled', 'Move cancelled'));
      return;
    }
    if (!g.options.rowDragManaged) {
      const overNode = g.getDisplayedRowAtIndex(Math.min(s.insertion, g.getDisplayedRowCount() - 1)) ?? undefined;
      g.dispatch('rowDragEnd', { node: s.nodes[0], nodes: s.nodes, overIndex: s.insertion, overNode, fromIndex: s.fromIndex } as never, g.options.onRowDragEnd);
      return;
    }
    if (s.movedLive) {
      const at = s.nodes[0].rowIndex ?? s.fromIndex;
      g.dispatch('rowDragEnd', { node: s.nodes[0], nodes: s.nodes, overIndex: at, overNode: s.nodes[0], toIndex: at } as never, g.options.onRowDragEnd);
      g.announce(g.t('movedToPosition', 'Moved to position {0}', [at + 1]));
      return;
    }
    if (s.valid && this.treeDrag() && s.dropTarget && s.position && s.position !== 'none') {
      this.treeDrop(s.nodes, s.dropTarget, s.position);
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

  /** Put the rows back in the order they had before a live move (Escape, or a drop outside). */
  private restoreOrder(order: RowNode<T>[]): void {
    this.grid.clientModel.setLeafOrder(order);
    this.grid.refreshModel();
  }

  /** Move nodes so they land before displayed row `insertion`. `quiet`: a live move while dragging (no event yet). */
  moveNodes(nodes: RowNode<T>[], insertion: number, fromIndex: number, quiet = false): void {
    const g = this.grid;
    if (!quiet && g.getRowGroupColumns().length && g.options.rowDragRegroup && this.regroup(nodes, insertion)) return;
    const pageOffset = g.options.pagination ? g.paginationGetCurrentPage() * g.paginationGetPageSize() : 0;
    const target = pageOffset + insertion;
    const before = nodes.filter((n) => n.sourceIndex < target).length;
    const toIndex = target - before;
    g.clientModel.moveLeaves(nodes, toIndex);
    g.logAudit({ action: 'rowMove', rowId: nodes[0].id, detail: `${fromIndex} → ${toIndex - pageOffset}` });
    g.refreshModel();
    if (quiet) return;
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
    if (!f || f.rowIndex < 0 || !hasHandle || !g.options.rowDragManaged || g.options.suppressRowDrag) return false;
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
