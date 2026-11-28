import { BUILT_IN_SVA_MODES, normaliseShowValuesAs, resolveModes, modeLabel, type ShowValuesAsDef } from './show-values-as.js';
import { ColumnGroup } from './column-group.js';
import { callable, classString, compileExpression, isAgExpression, tooltipText } from './expressions.js';
import type { GridApi, AuditEntry, CsvExportParams, BaseExportParams, ExportCustomCell } from './api.js';
import type { ValueGetterParams } from './types.js';
import { Column, clampWidth, type ColumnOwner } from './column.js';
import { RowNode, registerRowNodeOwner, type RowNodeOwner } from './row-node.js';
import { EventService } from './events.js';
import { inferDataType, resolveDataType, defaultTypeFormat, formatDateTime } from './data-types.js';
import { HIERARCHY_PARTS, hierarchyPartKey, hierarchyPartLabel, type HierarchyPart } from './group-keys.js';
import { ClientRowModel, AUTO_GROUP_COL_ID, ROW_NUMBER_COL_ID, SELECTION_COL_ID, aggregate, type RowModelHost } from './row-model.js';
import { InfiniteRowModel } from './infinite.js';
import type { LazyRowModel, ServerSideModel, ServerSideModelFactory, ServerSideCacheState, ViewportModelFactory } from './lazy.js';
import type { ServerSideTransaction, ServerSideTransactionResult } from './types.js';
import { hasEnterpriseFeature } from './modules.js';
import { ModuleRegistry } from './modules.js';
import { PopupManager, buildMenu, clampToViewport } from './menus.js';
import { instantiateEditor, editorOptions } from './editors.js';
import { buildFilterPanel, dateEntry, type FilterHost } from './filter-ui.js';
import { applyMask } from './mask.js';
import { filterKindFor, isFilterModelActive, evaluateColumnFilter, filterUsesText, describeFilter } from './filters.js';
import { resolveComponentNames } from './component-names.js';
import { compileFormula, type FormulaFuncs, parseA1, columnLetter, FormulaError, FORMULA_FUNCTIONS, isFormulaError } from './formula.js';
import { applyThemeVars, isGridTheme, resolveTheme, themeToCssVars, type GridTheme } from './themes.js';
import { createComponent, type ComponentHandle } from './components.js';
import { translate } from './locale.js';
import { inferColumnDefs } from './auto-columns.js';
import { RowDragController, type RowDropZoneParams } from './row-drag.js';
import { toTsv, downloadText, xmlEscape, xmlTagName, writeClipboard, parseTsv } from './export.js';
import {
  h, icon, iconFromMarkup, templateFromMarkup, getPath, setPath, formatDefault, indexAtOffset, clamp, uid, prefersReducedMotion,
  localIsoDate,
  safeJson,
  isoDate,
  insertAll,
} from './utils.js';
import type {
  AggFunc, AnyColDef, ApplyColumnStateParams, CellPosition, CellRendererParams, ColDef, ColGroupDef, ColumnFilterModel,
  ColumnState, FilterModel, FrameworkRendererResult, GridEvent, GridEventListener, GridEventType, GridOptions,
  GridState, ICellRendererComp, MenuItemDef, RowTransaction, RowTransactionResult, SortModelItem, ThemeTokens,
  GetContextMenuItemsParams, CellEditor, CellEditorParamsBase, ICellEditor, ICellEditorParams,
  HeaderComponentParams, IFilter, FilterComponentParams, GridComponent, StatusPanelDef, ShowValuesAs,
  QuickAccessItem, QuickAccessBuiltIn, CellNote, Note, DetailGridInfo, AggFuncParams, RowSelectionOptions,
  ColumnFilterDef, FilterHandler, FilterHandlerParams, FilterAction, RowDropPositionIndicator,
} from './types.js';

type CellHook<T> = (e: MouseEvent, pos: { rowIndex: number; colId: string; node: RowNode<T> }) => boolean | void;

/** Extension points used by enterprise modules. */
/**
 * AG Grid's deprecated options, mapped to the options that replaced them (enableRangeSelection → cellSelection,
 * fillOperation → cellSelection.handle.setFillValue, suppressContentVisibilityAuto → enableContentVisibilityAuto, …).
 */
export function normalizeLegacyOptions<T>(o: GridOptions<T>, patch?: Partial<GridOptions<T>>): GridOptions<T> {
  const touched = (k: string) => !patch || k in patch;
  const legacyRange = ['enableRangeSelection', 'enableRangeHandle', 'enableFillHandle', 'fillHandleDirection', 'suppressClearOnFillReduction', 'fillOperation', 'suppressMultiRangeSelection'];
  if (legacyRange.some(touched) && o.enableRangeSelection && (o.cellSelection == null || o.cellSelection === true || (o as { _legacyCs?: boolean })._legacyCs)) {
    const cs: Record<string, unknown> = {};
    if (o.suppressMultiRangeSelection) cs.suppressMultiRanges = true;
    if (o.enableFillHandle) cs.handle = { mode: 'fill', direction: o.fillHandleDirection ?? 'xy', suppressClearOnFillReduction: o.suppressClearOnFillReduction, setFillValue: o.fillOperation };
    else if (o.enableRangeHandle) cs.handle = { mode: 'range' };
    o.cellSelection = (Object.keys(cs).length ? cs : true) as GridOptions<T>['cellSelection'];
    (o as { _legacyCs?: boolean })._legacyCs = true;
  }
  if (touched('suppressContentVisibilityAuto') && o.suppressContentVisibilityAuto === false && o.enableContentVisibilityAuto == null) o.enableContentVisibilityAuto = true;
  return o;
}

/** One cell of an export (see Grid.buildExport). */
export interface ExportCell<T = any> {
  /** The text written for the cell (CSV) or used when the value isn't a number / boolean / date. */
  text: string;
  /** The cell's value (processCellCallback's result when it ran). */
  value: unknown;
  column?: Column<T>;
  node?: RowNode<T>;
  /** Columns this cell spans beyond its own (column group headers). */
  mergeAcross?: number;
  /** Covered by the cell to its left (mergeAcross). */
  covered?: boolean;
  /** Column group header cells: the group id and its headerClass. */
  groupId?: string;
  headerClass?: string;
  /** processCellCallback produced the text. */
  processed?: boolean;
}

/** An export's rows: column group headers, the header, body rows and custom content. */
export interface ExportSheet<T = any> {
  columns: Column<T>[];
  rows: Array<{ kind: 'groupHeader' | 'header' | 'body' | 'custom'; cells: ExportCell<T>[]; node?: RowNode<T>; outlineLevel?: number; custom?: unknown }>;
}

export interface GridHooks<T> {
  cellMouseDown: Set<CellHook<T>>;
  cellMouseOver: Set<CellHook<T>>;
  keyDown: Set<(e: KeyboardEvent) => boolean | void>;
  cellClass: Set<(node: RowNode<T>, col: Column<T>, rowIndex: number) => string | null>;
  /** Inline styles for a cell (applied after colDef.cellStyle): e.g. colour rules, data bars. CSS custom properties allowed. */
  cellStyle: Set<(node: RowNode<T>, col: Column<T>, rowIndex: number) => Record<string, string> | null>;
  statusBarItems: Set<() => Array<{ label: string; value: string }>>;
  /** A plain tooltip (title) for a cell, e.g. a comparison's old value. */
  cellTooltip: Set<(node: RowNode<T>, col: Column<T>) => string | null>;
  /** Inspect text before it reaches the clipboard: return the (possibly stamped) text, or null to block. */
  beforeCopy: Set<(text: string, source: 'keyboard' | 'menu' | 'api') => string | null>;
  contextMenuItems: Set<(params: GetContextMenuItemsParams<T>) => MenuItemDef[]>;
  columnMenuItems: Set<(col: Column<T>) => MenuItemDef[]>;
  copyText: Set<(includeHeaders?: boolean) => string | null>;
  /** Cells a cut clears (the cell range module answers with its cells). */
  cutCells: Set<() => Array<{ node: RowNode<any>; col: Column<any> }> | null>;
  /** Modules answer for their own menu item names (charts: chartRange, pivotChart). */
  menuItemByName: Set<(name: string, ctx: { col?: Column<any> | null; node?: RowNode<any> | null }) => MenuItemDef | null>;
  /** Modules add item names to the default context menu. */
  contextMenuNames: Set<(params: { node: RowNode<any> | null; column: Column<any> | null }) => string[]>;
  /** After setGridOption / updateGridOptions (modules react to their options). */
  optionsChanged: Set<(patch: Record<string, unknown>) => void>;
  /** Paste handlers (e.g. range selection). Return a count of cells written to take over the paste, or null to let the grid handle it. */
  paste: Set<(matrix: string[][]) => number | null>;
  afterRender: Set<() => void>;
  /** Every audit-log entry (edits, undo/redo, transactions, commits). */
  audit: Set<(entry: AuditEntry) => void>;
}

interface RenderedRow<T> {
  el: HTMLElement;
  node: RowNode<T>;
  index: number;
  cells: Map<string, HTMLElement>;
  fullWidth: boolean;
}

interface Editing<T> {
  node: RowNode<T>;
  col: Column<T>;
  rowIndex: number;
  /** Built-in editors use a native control; custom editors set comp instead. */
  input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  error: HTMLElement;
  comp?: ICellEditor<T>;
  popup?: HTMLElement;
  cleanup?: () => void;
}

type UndoEntry<T> = Array<{ node: RowNode<T>; colId: string; oldValue: unknown; newValue: unknown }>;


const raf: (cb: () => void) => number =
  typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : (cb) => setTimeout(cb, 16) as unknown as number;
const caf: (id: number) => void =
  typeof cancelAnimationFrame === 'function' ? (id) => cancelAnimationFrame(id) : (id) => clearTimeout(id);

interface ColumnSnapshot {
  width: number; left: number; visible: boolean; pinned: string | null; sort: string | null; sortIndex: number | null; filterActive: boolean; filter: string;
  rowGroup: boolean; pivot: boolean; value: boolean; displayed: boolean; firstRight: boolean; lastLeft: boolean; colDef: unknown; moving: boolean;
}
/** Column changes that aligned grids copy. */
const ALIGN_TRIGGERS = new Set<string>(['columnResized', 'columnVisible', 'columnPinned', 'columnMoved', 'columnGroupOpened']);
/** Grid events after which columns compare themselves with their last state. */
const COLUMN_EVENT_TRIGGERS = new Set<string>([
  'columnResized', 'columnVisible', 'columnPinned', 'columnMoved', 'sortChanged', 'filterChanged', 'filterModified', 'columnRowGroupChanged', 'columnPivotChanged',
  'columnValueChanged', 'displayedColumnsChanged', 'columnEverythingChanged', 'newColumnsLoaded', 'gridColumnsChanged', 'columnMenuVisibleChanged', 'columnHeaderMouseOver',
  'dragStarted', 'dragStopped', 'columnGroupOpened', 'pivotModeChanged',
]);

/** Last value each animated cell showed, to work out the change (agAnimateShowChangeCellRenderer / agAnimateSlideCellRenderer). */
const lastShown = new WeakMap<object, Map<string, unknown>>();
function changeOf(params: { node: { id?: string | null } | object; column?: { colId: string } | null; value: unknown }): { prev: unknown; delta: number | null } {
  const key = params.column?.colId ?? '';
  let m = lastShown.get(params.node as object);
  if (!m) lastShown.set(params.node as object, (m = new Map()));
  const prev = m.get(key);
  m.set(key, params.value);
  const delta = typeof prev === 'number' && typeof params.value === 'number' && prev !== params.value ? params.value - prev : null;
  return { prev, delta };
}
/** AG Grid's built-in cell renderer names that work without a components entry. */
const BUILT_IN_RENDERERS: Record<string, (p: any) => Node> = {
  /** The value, and the change since last time (↑ / ↓) that fades out. */
  agAnimateShowChangeCellRenderer: (p) => {
    const { delta } = changeOf(p);
    const wrap = document.createElement('span');
    wrap.className = 'agr-animate-show-change';
    if (delta != null) {
      const d = document.createElement('span');
      d.className = `agr-value-change-delta ${delta > 0 ? 'agr-value-change-delta-up' : 'agr-value-change-delta-down'}`;
      d.textContent = `${delta > 0 ? '↑' : '↓'}${Math.abs(delta).toLocaleString(undefined, { maximumFractionDigits: 4 })}`;
      wrap.append(d, document.createTextNode(' '));
    }
    const v = document.createElement('span');
    v.className = 'agr-value-change-value';
    v.textContent = p.valueFormatted ?? String(p.value ?? '');
    wrap.append(v);
    return wrap;
  },
  /** The new value slides in while the old one slides out. */
  agAnimateSlideCellRenderer: (p) => {
    const { prev } = changeOf(p);
    const wrap = document.createElement('span');
    wrap.className = 'agr-animate-slide';
    if (prev !== undefined && prev !== p.value) {
      const old = document.createElement('span');
      old.className = 'agr-value-slide-out';
      old.textContent = String(prev ?? '');
      old.setAttribute('aria-hidden', 'true');
      wrap.append(old);
    }
    const v = document.createElement('span');
    v.className = 'agr-value-slide-current';
    v.textContent = p.valueFormatted ?? String(p.value ?? '');
    wrap.append(v);
    return wrap;
  },
};

export class Grid<T = any> implements GridApi<T>, RowNodeOwner<T>, ColumnOwner<T> {
  /** Column groups from columnDefs, by groupId (they keep their open / closed state across rebuilds). */
  private columnGroups = new Map<string, ColumnGroup<T>>();
  /** The column whose menu is open, and the one being dragged. */
  private menuColId: string | null = null;
  private hoveredColId: string | null = null;
  private scrollEndTimer: ReturnType<typeof setTimeout> | null = null;
  private firstDataRendered = false;
  private movingColId: string | null = null;
  /** gridOptions.gridId, or a generated id. */
  readonly gridId: string;
  /** Column ids whose mask has been lifted. */
  private unmasked = new Set<string>();
  /** Full-row editing state (editType: 'fullRow' or api.startEditingRow). */
  private rowEdit: { node: RowNode<T>; rowIndex: number; drafts: Map<string, unknown>; errors: Map<string, string>; comps: Map<string, ICellEditor<T>>; popup?: () => void } | null = null;
  readonly hooks: GridHooks<T> = {
    cellMouseDown: new Set(), cellMouseOver: new Set(), keyDown: new Set(), cellClass: new Set(), cellStyle: new Set(), beforeCopy: new Set(),
    statusBarItems: new Set(), cellTooltip: new Set(), contextMenuItems: new Set(), columnMenuItems: new Set(), copyText: new Set(), cutCells: new Set(), optionsChanged: new Set(), menuItemByName: new Set(), contextMenuNames: new Set(),
    paste: new Set(), afterRender: new Set(),
    audit: new Set(),
  };
  /** Free-form per-module state, persisted in grid state under `extra`. */
  readonly moduleState = new Map<string, unknown>();

  options: GridOptions<T>;
  private events = new EventService<T>();
  private columns: Column<T>[] = [];
  private colById = new Map<string, Column<T>>();
  private initialColumnState: ColumnState[] = [];
  private autoGroupCol: Column<T> | null = null;
  /** Every auto group column (several with groupDisplayType 'multipleColumns'). */
  private autoGroupCols: Column<T>[] = [];
  /** Group toggle buttons → the row they open or close (with groupHideOpenParents it isn't the row they sit in). */
  private toggleOwner = new WeakMap<HTMLElement, RowNode<T>>();
  /** Show Values As: totals used as denominators, cleared when the rows change. */
  private pctCache = new Map<string, number>();
  private rowNumberCol: Column<T> | null = null;
  /** Heights measured for autoHeight cells, by row id. */
  private autoHeights = new Map<string, number>();
  /** Heights set with node.setRowHeight() or by dragging the row resizer, by row id. */
  private manualHeights = new Map<string, number>();
  private measuringHeights = 0;
  /** Column definitions inferred from rowData (no columnDefs given). */
  private inferredDefs: AnyColDef<T>[] | null = null;
  /** autoHeaderHeight: the measured height of the column header row (0 = normal). */
  private measuredHeaderHeight = 0;
  /** Header and floating-filter components kept between header repaints (refreshed instead of recreated). */
  private headerCompCache = new Map<string, { comp: unknown; handle: ComponentHandle }>();
  private headerCompUsed = new Set<string>();
  private overlayComp: (ComponentHandle & { kind: string }) | null = null;
  private statusComps: ComponentHandle[] = [];
  private statusConfig: unknown = null;
  private overlayForced: 'loading' | 'noRows' | null = null;
  private filterModel: FilterModel = {};
  private filterHooks = new Map<string, (node: RowNode<T>) => boolean>();
  clientModel: ClientRowModel<T>;
  /** Lazily loaded model: infinite or server-side (null for the client-side model). */
  infiniteModel: LazyRowModel<T> | null = null;
  private serverModel: ServerSideModel<T> | null = null;
  private displayed: RowNode<T>[] = [];
  private offsets: Float64Array = new Float64Array(1);
  private page = 0;
  private focused: CellPosition | null = null;
  private selectionAnchor: number | null = null;
  private editing: Editing<T> | null = null;
  private undoStack: UndoEntry<T>[] = [];
  private redoStack: UndoEntry<T>[] = [];
  private pending = new Map<string, { node: RowNode<T>; colId: string; value: unknown }>();
  private audit: AuditEntry[] = [];
  private theme: ThemeTokens;
  private viewMode = 'grid';
  private destroyed = false;
  private asyncQueue: Array<{ tx: RowTransaction<T>; cb?: (r: RowTransactionResult<T>) => void }> = [];
  private asyncTimer: ReturnType<typeof setTimeout> | null = null;
  private flashTimers = new Set<ReturnType<typeof setTimeout>>();
  private scrollRaf: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private disposers: Array<() => void> = [];
  private moduleDisposers: Array<() => void> = [];
  private loadError: string | null = null;

  // layout
  private displayedCols: Column<T>[] = [];
  private colX = new Map<string, number>();
  private leftWidth = 0;
  private centerWidth = 0;
  private rightWidth = 0;
  private totalWidth = 0;
  private headerTotalHeight = 0;
  private headerRowCount = 1;
  private renderedRows = new Map<string, RenderedRow<T>>();
  private rowPool: HTMLElement[] = [];
  private cellDestroyers = new WeakMap<HTMLElement, () => void>();
  private rendererInstances = new WeakMap<HTMLElement, unknown>();

  /** AG Grid: the cell renderer instances of the drawn cells (optionally only these rows / columns). */
  getCellRendererInstances(params: { rowNodes?: RowNode<T>[]; columns?: Array<string | Column<T>> } = {}): unknown[] {
    const ids = params.columns ? new Set(params.columns.map((c) => (typeof c === 'string' ? c : c.colId))) : null;
    const rows = params.rowNodes ? new Set(params.rowNodes.map((n) => n.id)) : null;
    const out: unknown[] = [];
    for (const r of this.renderedRows.values()) {
      if (rows && !rows.has(r.node.id)) continue;
      for (const [colId, cell] of r.cells) {
        if (ids && !ids.has(colId)) continue;
        const inst = this.rendererInstances.get(cell);
        if (inst) out.push(inst);
      }
    }
    return out;
  }
  private renderedRange = { first: 0, last: -1 };
  private visibleColIds = new Set<string>();
  private flashNext = false;
  private lastScrollTop = 0;
  private vScrollDebounce: ReturnType<typeof setTimeout> | null = null;
  private flashGroupsToo = false;

  // DOM
  readonly eGui: HTMLElement;
  readonly eRoot: HTMLElement;
  readonly eViewport: HTMLElement;
  readonly eHeader: HTMLElement;
  readonly eBody: HTMLElement;
  readonly eMain: HTMLElement;
  readonly eSideHost: HTMLElement;
  readonly eToolHost: HTMLElement;
  private eGroupPanel: HTMLElement;
  private eToolbar: HTMLElement;
  private eOverlay: HTMLElement;
  private eStatus: HTMLElement;
  private ePaging: HTMLElement;
  private eLive: HTMLElement;
  private eTotal: HTMLElement;
  private ePinnedTop: HTMLElement;
  private ePinnedBottom: HTMLElement;
  private pinnedTopNodes: RowNode<T>[] = [];
  private pinnedBottomNodes: RowNode<T>[] = [];
  /** Rows the user pinned (enableRowPinning): source row id → where. */
  private userPinned = new Map<string, 'top' | 'bottom'>();
  private pinnedComps = new Set<HTMLElement>();
  /** Pinned row nodes by id, reused so references users keep stay valid across repaints. */
  private pinnedNodeCache = new Map<string, RowNode<T>>();
  private tooltipEl: HTMLElement | null = null;
  private tooltipTimer: ReturnType<typeof setTimeout> | null = null;
  private eWatermark: HTMLElement;
  readonly popups: PopupManager;
  readonly rowDrag: RowDragController<T>;

  constructor(container: HTMLElement, options: GridOptions<T>) {
    this.eGui = container;
    this.options = normalizeLegacyOptions({ ...options });
    this.gridId = options.gridId ?? uid('agrid');
    for (const id of options.unmaskedColumns ?? []) this.unmasked.add(id);
    this.theme = resolveTheme(this.options.theme);

    const host: RowModelHost<T> & { api: Grid<T> } = {
      api: this,
      options: this.options,
      getAllColumns: () => this.allColumnsIncludingAuto(),
      getDisplayedColumns: () => this.displayedCols,
      getRowGroupColumns: () => this.groupingColumns(),
      getSortColumns: () => this.getSortColumns(),
      getFilterModel: () => this.filterModel,
      getColumn: (id) => this.getColumn(id),
      getValue: (col, node) => this.valueOf(col, node),
      getFormatted: (col, node) => this.formattedOf(col, node),
      getFilterValue: (col, node, filterType) => this.filterValueOf(col, node, filterType),
      getQuickFilterText: (col, node) => this.quickFilterTextOf(col, node),
      isExpanded: (node) => node.expanded,
      getFilterHooks: () => [...this.filterHooks.values()],
      getPivotHook: () => null,
    };
    this.clientModel = new ClientRowModel<T>(host);
    registerRowNodeOwner(this, true);

    // ---------- DOM ----------
    this.eLive = h('div', { class: 'agr-sr-only', 'aria-live': 'polite', role: 'status' });
    this.eGroupPanel = h('div', { class: 'agr-group-panel', role: 'region', 'aria-label': this.t('rowGrouping', 'Row grouping') });
    this.eHeader = h('div', { class: 'agr-header', role: 'rowgroup' });
    this.eBody = h('div', { class: 'agr-body', role: 'rowgroup' });
    this.eTotal = h('div', { class: 'agr-total-rowgroup', role: 'rowgroup', hidden: true });
    this.ePinnedTop = h('div', { class: 'agr-pinned-rowgroup agr-pinned-top', role: 'rowgroup', hidden: true });
    this.ePinnedBottom = h('div', { class: 'agr-pinned-rowgroup agr-pinned-bottom', role: 'rowgroup', hidden: true });
    this.eViewport = h('div', {
      class: 'agr-viewport', role: 'grid', tabindex: String(options.tabIndex ?? 0),
      'aria-label': this.options.ariaLabel ?? this.t('dataGrid', 'Data grid'),
    }, [this.eHeader, this.ePinnedTop, this.eBody, this.ePinnedBottom, this.eTotal]);
    this.eOverlay = h('div', { class: 'agr-overlay', hidden: true, role: 'status' });
    this.eToolHost = h('div', { class: 'agr-tool-host' });
    const center = h('div', { class: 'agr-center' }, [this.eViewport, this.eOverlay]);
    this.eSideHost = h('div', { class: 'agr-side-host' });
    this.eMain = h('div', { class: 'agr-main' }, [center, this.eSideHost]);
    this.eStatus = h('div', { class: 'agr-status-bar', role: 'status', 'aria-live': 'off' });
    this.ePaging = h('div', { class: 'agr-paging', role: 'navigation', 'aria-label': this.t('pagination', 'Pagination') });
    this.eWatermark = h('div', { class: 'agr-watermark', hidden: true, 'aria-hidden': 'true' });
    this.eToolbar = h('div', { class: 'agr-toolbar', role: 'toolbar', hidden: true, 'aria-label': this.t('toolbar', 'Toolbar') });
    this.eRoot = h('div', { class: 'agr-root', 'data-grid-id': this.gridId }, [
      this.eToolbar, this.eGroupPanel, this.eToolHost, this.eMain, this.eStatus, this.ePaging, this.eWatermark, this.eLive,
    ]);
    if (prefersReducedMotion()) this.eRoot.classList.add('agr-reduced-motion');
    this.applyRtl();
    if (this.options.enableCellTextSelection) this.eRoot.classList.add('agr-text-selectable');
    container.append(this.eRoot);
    this.popups = new PopupManager(() => this.popupHost());
    this.rowDrag = new RowDragController<T>(this);
    this.applyTheme();

    this.buildColumns(this.options.columnDefs ?? this.inferDefs());
    this.initialColumnState = this.getColumnState();
    this.setupRowModel();
    this.wireDom();
    // Enterprise: a licence key passed as a grid option goes to the licence manager.
    if (this.options.licenseKey) ModuleRegistry.getProvider<(key: string | null | undefined) => void>('setLicenseKey')?.(this.options.licenseKey);

    for (const m of ModuleRegistry.getRegistered()) {
      try {
        const dispose = m.install(this);
        if (typeof dispose === 'function') this.moduleDisposers.push(dispose);
      } catch (err) {
        console.error(`Aurum Grid: module "${m.name}" failed to install`, err);
      }
    }
    this.refreshModel({ resetScroll: true });
    this.applyAutoSizeStrategy();
    if (this.options.findBar) this.openFindBar(false);
    if (this.options.quickAccessToolbar) this.renderQuickAccessToolbar();
    if (this.options.initialState) {
      try {
        this.setState(this.options.initialState);
      } catch (err) {
        console.error('Aurum Grid: initialState could not be applied', err);
      }
    }
    this.dispatch('gridReady', {}, this.options.onGridReady);
  }

  /* ======================================================================
   * Events & options
   * ==================================================================== */

  /* ---- column.addEventListener: per-column events, worked out by comparing each column with its last state ---- */
  private colSnaps = new WeakMap<Column<T>, ColumnSnapshot>();
  private snapOf(c: Column<T>): ColumnSnapshot {
    const fm = this.filterModel?.[c.colId];
    return {
      width: c.actualWidth, left: c.getLeft(), visible: c.visible, pinned: c.pinned ?? null, sort: c.sort ?? null, sortIndex: c.sortIndex,
      filterActive: c.isFilterActive(), filter: fm ? JSON.stringify(fm) : '', rowGroup: c.rowGroupActive, pivot: c.pivotActive, value: c.isValueActive(),
      displayed: this.displayedCols.includes(c), firstRight: c.isFirstRightPinned(), lastLeft: c.isLastLeftPinned(), colDef: c.colDef, moving: c.isMoving(),
    };
  }
  private fireColumnEvents(type: GridEventType, event: GridEvent<T>): void {
    const source = (event as { source?: string }).source ?? 'api';
    for (const c of this.columns) {
      if (!c.hasListeners()) {
        this.colSnaps.delete(c);
        continue;
      }
      const now = this.snapOf(c);
      const was = this.colSnaps.get(c);
      this.colSnaps.set(c, now);
      if (type === 'columnMenuVisibleChanged' && (event as { column?: Column<T> }).column === c) c.fire('menuVisibleChanged', source);
      if (!was) continue;
      if (was.width !== now.width) c.fire('widthChanged', source);
      if (was.left !== now.left) c.fire('leftChanged', source);
      if (was.visible !== now.visible) c.fire('visibleChanged', source);
      if (was.sort !== now.sort || was.sortIndex !== now.sortIndex) c.fire('sortChanged', source);
      if (was.filterActive !== now.filterActive) c.fire('filterActiveChanged', source);
      if (was.filter !== now.filter) c.fire('filterChanged', source);
      if (was.pinned !== now.pinned) c.fire('pinnedChanged', source);
      if (was.firstRight !== now.firstRight) c.fire('firstRightPinnedChanged', source);
      if (was.lastLeft !== now.lastLeft) c.fire('lastLeftPinnedChanged', source);
      if (was.rowGroup !== now.rowGroup) c.fire('columnRowGroupChanged', source);
      if (was.pivot !== now.pivot) c.fire('columnPivotChanged', source);
      if (was.value !== now.value) c.fire('columnValueChanged', source);
      if (was.displayed !== now.displayed) c.fire('displayedChanged', source);
      if (was.moving !== now.moving) c.fire('movingChanged', source);
      if (was.colDef !== now.colDef) c.fire('colDefChanged', source);
    }
  }
  /** @internal Columns call this when a listener is added, so changes are measured from that moment. */
  primeColumnSnapshot(c: Column<T>): void {
    if (!this.colSnaps.has(c)) this.colSnaps.set(c, this.snapOf(c));
  }

  dispatch(type: GridEventType, extra: Partial<GridEvent<T>> = {}, callback?: GridEventListener<T>): void {
    // gridOptions.debug (deprecated in AG Grid): log every event
    if (this.options.debug) console.debug(`Aurum Grid [${this.gridId}]: ${type}`, extra);
    if (this.destroyed && type !== 'gridPreDestroyed') return;
    // gridOptions.on<Event> runs for every event, as in AG Grid
    const cb = callback ?? (this.options as Record<string, unknown>)[`on${type[0].toUpperCase()}${type.slice(1)}`];
    const event = { type, api: this, context: this.options.context, ...extra } as GridEvent<T>;
    if (COLUMN_EVENT_TRIGGERS.has(type)) this.fireColumnEvents(type, event);
    if (this.options.alignedGrids && ALIGN_TRIGGERS.has(type) && !Grid.aligning) queueMicrotask(() => !this.destroyed && this.alignColumns());
    this.events.dispatch(event, typeof cb === 'function' ? (cb as GridEventListener<T>) : undefined);
    for (const g of this.globalListeners) {
      try {
        g(type, event);
      } catch (err) {
        console.error('Aurum Grid: error in global listener', err);
      }
    }
    // colDef.onCellClicked / onCellDoubleClicked / onCellContextMenu / onCellValueChanged
    const colCb = (extra.column as Column<T> | null | undefined)?.colDef?.[`on${type[0].toUpperCase()}${type.slice(1)}` as 'onCellClicked'];
    if (typeof colCb === 'function' && type.startsWith('cell')) {
      try {
        colCb(event);
      } catch (err) {
        console.error(`Aurum Grid: error in colDef "on${type}" callback`, err);
      }
    }
  }

  addEventListener(type: GridEventType | '*', listener: GridEventListener<T>): () => void {
    return this.events.add(type, listener);
  }

  removeEventListener(type: GridEventType | '*', listener: GridEventListener<T>): void {
    this.events.remove(type, listener);
  }

  getGridOption<K extends keyof GridOptions<T>>(key: K): GridOptions<T>[K] {
    return this.options[key];
  }

  setGridOption<K extends keyof GridOptions<T>>(key: K, value: GridOptions<T>[K]): void {
    this.updateGridOptions({ [key]: value } as Partial<GridOptions<T>>);
  }

  updateGridOptions(patch: Partial<GridOptions<T>>): void {
    this.applyOptionPatch(patch);
    for (const hook of this.hooks.optionsChanged) hook(patch as Record<string, unknown>);
    // componentStateChanged: which options changed (for framework wrappers)
    const changes = Object.fromEntries(Object.keys(patch).map((k) => [k, { currentValue: (patch as Record<string, unknown>)[k] }]));
    this.dispatch('componentStateChanged', changes as Partial<GridEvent<T>>);
  }

  private applyOptionPatch(patch: Partial<GridOptions<T>>): void {
    // React/Vue often pass a new but identical defaultColDef object on every render: only a real change rebuilds columns
    const defaultColDefChanged = 'defaultColDef' in patch && !sameShape(this.options.defaultColDef, patch.defaultColDef);
    const prevColumnDefs = this.options.columnDefs;
    Object.assign(this.options, patch);
    normalizeLegacyOptions(this.options, patch);
    if ('toolbar' in patch) this.renderToolbar();
    if ('theme' in patch && patch.theme) this.setTheme(patch.theme);
    if ('columnDefs' in patch && patch.columnDefs) {
      // a re-render that passes an identical new array (inline in React/Vue) only refreshes the functions;
      // rebuilding would close an open editor and repaint every header
      if (prevColumnDefs && prevColumnDefs !== patch.columnDefs && sameShape(prevColumnDefs, patch.columnDefs)) this.swapColDefFunctions(patch.columnDefs);
      else this.setColumnDefs(patch.columnDefs);
    }
    else if (defaultColDefChanged && this.options.columnDefs) this.setColumnDefs(this.options.columnDefs);
    if ('rowData' in patch) this.setRowData(patch.rowData ?? []);
    if ('datasource' in patch || 'rowModelType' in patch || 'viewportDatasource' in patch || 'serverSideDatasource' in patch) {
      this.setupRowModel();
      this.refreshModel({ resetScroll: true });
    }
    if ('enableRtl' in patch) {
      this.applyRtl();
      this.ensureRowNumberColumn();
      this.setScrollX(0);
      for (const r of this.renderedRows.values()) r.el.remove();
      this.renderedRows.clear();
      this.layoutAndRender(true);
    }
    if ('pivotMode' in patch && this.serverModel) {
      this.serverModel.resetPivot();
      this.refreshModel({ resetScroll: true });
    }
    if (
      'quickFilterText' in patch ||
      'quickFilterParser' in patch ||
      'quickFilterMatcher' in patch ||
      'includeHiddenColumnsInQuickFilter' in patch ||
      'cacheQuickFilter' in patch ||
      'applyQuickFilterBeforePivotOrAgg' in patch ||
      'alwaysPassFilter' in patch ||
      'excludeChildrenWhenTreeDataFiltering' in patch
    ) {
      this.page = 0;
      this.onFilterChanged();
    }
    if ('findSearchValue' in patch || 'findOptions' in patch) {
      this.refreshFind(true);
      const input = this.eFindBar?.querySelector<HTMLInputElement>('.agr-find-input');
      if (input && document.activeElement !== input && input.value !== (patch.findSearchValue ?? '')) input.value = patch.findSearchValue ?? '';
    }
    if ('quickAccessToolbar' in patch) this.renderQuickAccessToolbar();
    if ('findBar' in patch) {
      if (patch.findBar) this.openFindBar();
      else if (this.eFindBar) this.eFindBar.hidden = true;
    }
    if ('loading' in patch) this.renderOverlay();
    if ('licenseKey' in patch) ModuleRegistry.getProvider<(key: string | null | undefined) => void>('setLicenseKey')?.(patch.licenseKey);
    if ('ariaLabel' in patch) this.eViewport.setAttribute('aria-label', patch.ariaLabel ?? this.t('dataGrid', 'Data grid'));
    if (('localeText' in patch || 'getLocaleText' in patch)) {
      // built-in text in the new language: toolbars, the find bar and the auto group column
      if (!this.options.ariaLabel) this.eViewport.setAttribute('aria-label', this.t('dataGrid', 'Data grid'));
      if (this.autoGroupCol && !this.autoGroupCol.showRowGroup && this.options.autoGroupColumnDef?.headerName == null) {
        this.autoGroupCol.colDef = { ...this.autoGroupCol.colDef, headerName: this.options.treeData ? this.t('hierarchy', 'Hierarchy') : this.t('group', 'Group') };
      }
      if (this.eQat) this.renderQuickAccessToolbar();
      if (this.eFindBar) {
        const open = !this.eFindBar.hidden;
        this.eFindBar.remove();
        this.eFindBar = null;
        if (open) this.openFindBar(false);
      }
    }
    const relayout: Array<keyof GridOptions<T>> = [
      'rowHeight', 'headerHeight', 'rowSelection', 'selectionColumnDef', 'groupHeaderHeight', 'pivotHeaderHeight', 'pivotGroupHeaderHeight', 'pagination', 'paginationPageSize', 'treeData', 'getDataPath', 'masterDetail',
      'rowGroupPanelShow', 'statusBar', 'zebraRows', 'suppressMenuHide', 'groupDefaultExpanded', 'rowSelection', 'rowDragManaged',
      'getRowHeight', 'domLayout', 'rowNumbers', 'isFullWidthRow', 'fullWidthCellRenderer',
      'pinnedTopRowData', 'pinnedBottomRowData', 'enableRowPinning', 'localeText', 'getLocaleText', 'groupTotalRow',
      'groupDisplayType', 'groupHideOpenParents', 'cellFormulas', 'columnSelection', 'cellNotes',
      'activeOverlay', 'activeOverlayParams', 'overlayComponent', 'overlayComponentParams', 'overlayComponentSelector', 'suppressOverlays',
      'overlayLoadingTemplate', 'overlayNoRowsTemplate', 'loadingRows', 'processFileInput', 'suppressNoRowsOverlay',
      'paginationAutoPageSize', 'paginateChildRows', 'suppressPaginationPanel', 'paginationPanels', 'paginationNumberFormatter',
      'alwaysShowHorizontalScroll', 'alwaysShowVerticalScroll', 'suppressHorizontalScroll', 'suppressInputClearButton',
      'rowStyle', 'getRowStyle', 'rowClass', 'suppressRowHoverHighlight', 'animateColumnResizing', 'hidePaddedHeaderRows',
      'treeDataParentIdField', 'treeDataChildrenField', 'treeDataDisplayType', 'groupAllowUnbalanced', 'initialGroupOrderComparator',
      'groupMaintainOrder', 'groupHideParentOfSingleChild', 'groupRemoveSingleChildren', 'groupRemoveLowestSingleChildren', 'groupAggFiltering',
      'alwaysShowGrandTotalRow', 'showOpenedGroup', 'groupSuppressBlankHeader', 'suppressGroupRowsSticky', 'suppressStickyTotalRow',
      'stickyRowsMaxViewportRatio', 'groupHideColumnsUntilExpanded', 'groupRowRenderer', 'groupRowRendererParams', 'grandTotalRow',
    ];
    // the nesting of the row data decides the rows with treeDataChildrenField: read the data again
    if (('treeDataChildrenField' in patch || 'treeData' in patch) && this.options.treeDataChildrenField && !('rowData' in patch)) {
      this.clientModel.setRowData(this.clientModel.rootRows ?? []);
    }
    if (relayout.some((k) => k in patch)) {
      this.ensureAutoGroupColumn();
      this.ensureRowNumberColumn();
      this.ensureSelectionColumn();
      this.refreshModel();
    }
  }

  /** A built-in string in the user's language (gridOptions.localeText / getLocaleText); "{0}" takes vars[0]. */
  t(key: string, defaultValue: string, vars?: Array<string | number>): string {
    return translate(this.options, key, defaultValue, vars);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  getRootElement(): HTMLElement {
    return this.eRoot;
  }

  defaultColDef(): ColDef<T> {
    return this.options.defaultColDef ?? {};
  }

  /* ======================================================================
   * Columns
   * ==================================================================== */


  /* ======================================================================
   * AG Grid API methods (grid, rendering, columns, filters, editing, pagination)
   * ==================================================================== */

  private globalListeners = new Set<(type: string, event: GridEvent<T>) => void>();

  getGridId(): string {
    return this.gridId;
  }
  /** The grid's root element. */
  getGridElement(): HTMLElement {
    return this.eRoot;
  }
  isModuleRegistered(moduleName: string): boolean {
    return ModuleRegistry.isRegistered(moduleName) || ModuleRegistry.isRegistered(moduleName.replace(/^Ag/, ''));
  }
  /** Fire an event of your own (or a grid event) to the grid's listeners. */
  dispatchEvent(event: { type: string } & Record<string, unknown>): void {
    const { type, ...rest } = event;
    this.dispatch(type as GridEventType, rest as Partial<GridEvent<T>>);
  }
  /** Listen to every event (listener gets the event type and the event). */
  addGlobalListener(listener: (eventType: string, event: GridEvent<T>) => void): void {
    this.globalListeners.add(listener);
  }
  removeGlobalListener(listener: (eventType: string, event: GridEvent<T>) => void): void {
    this.globalListeners.delete(listener);
  }
  /** Rows drawn in the DOM right now. */
  getRenderedNodes(): RowNode<T>[] {
    return [...this.renderedRows.values()].sort((a, b) => a.index - b.index).map((r) => r.node);
  }
  /** Listen to a rendered row: eventType 'virtualRowRemoved' fires when it leaves the DOM. */
  addRenderedRowListener(eventType: string, rowIndex: number, listener: (event: unknown) => void): void {
    const node = this.getDisplayedRowAtIndex(rowIndex);
    if (!node) return;
    const off = this.addEventListener('virtualRowRemoved', (e) => {
      if (e.node === node && eventType === 'virtualRowRemoved') {
        off();
        listener(e);
      }
    });
  }
  getFirstDisplayedRowIndex(): number {
    return this.renderedRange.first;
  }
  getLastDisplayedRowIndex(): number {
    return this.renderedRange.last;
  }
  /** The horizontal pixels of the body in view. */
  getHorizontalPixelRange(): { left: number; right: number } {
    const left = Math.abs(this.eViewport.scrollLeft);
    return { left, right: left + this.viewportWidth() };
  }
  /** Scroll a row into view: by node, or the first row a predicate accepts. */
  ensureNodeVisible(nodeSelector: RowNode<T> | T | ((node: RowNode<T>) => boolean), position?: 'top' | 'middle' | 'bottom' | null): void {
    const i = this.displayed.findIndex((n) => (typeof nodeSelector === 'function' ? (nodeSelector as (n: RowNode<T>) => boolean)(n) : n === nodeSelector || n.data === nodeSelector));
    if (i >= 0) this.ensureIndexVisible(i, position ?? undefined);
  }
  /** Delete cached values so valueGetters run again (gridOptions.valueCache). */
  expireValueCache(): void {
    this.valueCacheMap = new WeakMap();
    this.refreshCells({ force: true });
  }
  /** Open a column's menu (AG Grid showColumnMenu). */
  showColumnMenu(colKey: string | Column<T>): void {
    const col = typeof colKey === 'string' ? this.getColumn(colKey) : colKey;
    if (!col) return;
    const cell = this.eHeader.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${cssEscape(col.colId)}"]`);
    this.openColumnMenu(col, cell ?? this.eHeader);
  }
  /** Close any open grid popup menu. */
  hidePopupMenu(): void {
    this.popups.close();
  }
  /** Run a callback for every pinned row (top, then bottom). */
  forEachPinnedRow(floating: 'top' | 'bottom', callback: (node: RowNode<T>, index: number) => void): void {
    (floating === 'top' ? this.pinnedTopNodes : this.pinnedBottomNodes).forEach(callback);
  }
  /** Set an ARIA attribute on the grid (property without "aria-"); null removes it. */
  setGridAriaProperty(property: string, value: string | null): void {
    const name = `aria-${property}`;
    if (value == null) this.eViewport.removeAttribute(name);
    else this.eViewport.setAttribute(name, value);
  }
  /** Redraw the header (after you changed header names, classes or components). */
  refreshHeader(): void {
    this.renderHeader();
  }
  /** Aurum Grid draws synchronously, so there is never queued work. */
  isAnimationFrameQueueEmpty(): boolean {
    return true;
  }
  /** Draw everything now (the grid has no frame queue; this re-renders rows). */
  flushAllAnimationFrames(): void {
    this.renderRows(true);
  }
  /** Row and header heights of the current theme. */
  getSizesForCurrentTheme(): { rowHeight: number; headerHeight: number } {
    return { rowHeight: this.baseRowHeight(), headerHeight: this.headerRowHeight() };
  }
  /** Flash cells (rows and / or columns; all when none given). */
  flashCells(params: { rowNodes?: RowNode<T>[]; columns?: Array<string | Column<T>>; flashDuration?: number; fadeDuration?: number } = {}): void {
    const colIds = params.columns?.map((c) => (typeof c === 'string' ? c : c.colId));
    const nodes = params.rowNodes ?? [...this.renderedRows.values()].map((r) => r.node);
    const ms = params.flashDuration != null || params.fadeDuration != null ? (params.flashDuration ?? 500) + (params.fadeDuration ?? 400) : undefined;
    for (const n of nodes) {
      const r = this.renderedRows.get(n.id);
      if (!r) continue;
      for (const [id, cell] of r.cells) if (!colIds || colIds.includes(id)) this.flashCell(cell, 'plain', ms);
    }
  }
  /** Move the column at one index to another. */
  moveColumnByIndex(fromIndex: number, toIndex: number): void {
    const col = this.columns[fromIndex];
    if (col) this.moveColumns([col.colId], toIndex);
  }
  isColumnHovered(column: Column<T> | string): boolean {
    return this.hoveredColId === (typeof column === 'string' ? column : column.colId);
  }
  getColumnDef(key: string | Column<T>): ColDef<T> | null {
    const col = typeof key === 'string' ? this.getColumn(key) : key;
    return col?.colDef ?? null;
  }
  getDisplayNameForColumn(column: Column<T>, location: string | null): string {
    return this.displayNameFor(column, location);
  }
  isPinning(): boolean {
    return this.displayedCols.some((c) => c.pinned);
  }
  isPinningLeft(): boolean {
    return this.displayedCols.some((c) => c.pinned === 'left');
  }
  isPinningRight(): boolean {
    return this.displayedCols.some((c) => c.pinned === 'right');
  }
  getDisplayedColAfter(col: Column<T>): Column<T> | null {
    const i = this.displayedCols.indexOf(col);
    return i >= 0 ? this.displayedCols[i + 1] ?? null : null;
  }
  getDisplayedColBefore(col: Column<T>): Column<T> | null {
    const i = this.displayedCols.indexOf(col);
    return i > 0 ? this.displayedCols[i - 1] : null;
  }
  /** Every column the grid has, including auto columns and hidden ones. */
  getAllGridColumns(): Column<T>[] {
    return this.allColumnsIncludingAuto();
  }
  getDisplayedLeftColumns(): Column<T>[] {
    return this.displayedCols.filter((c) => c.pinned === 'left');
  }
  getDisplayedCenterColumns(): Column<T>[] {
    return this.displayedCols.filter((c) => !c.pinned);
  }
  getDisplayedRightColumns(): Column<T>[] {
    return this.displayedCols.filter((c) => c.pinned === 'right');
  }
  /** The displayed columns drawn in the DOM right now (column virtualisation). */
  getAllDisplayedVirtualColumns(): Column<T>[] {
    return this.displayedCols.filter((c) => this.visibleColIds.has(c.colId));
  }
  /** True while a cell is being edited (or that cell, when given). */
  isEditing(params?: { rowIndex: number; column: Column<T> | string; rowPinned?: 'top' | 'bottom' | null }): boolean {
    if (!this.editing) return false;
    if (!params) return true;
    const colId = typeof params.column === 'string' ? params.column : params.column.colId;
    return this.getEditingCells().some((c) => c.rowIndex === params.rowIndex && c.colId === colId);
  }
  isColumnFilterPresent(): boolean {
    return Object.keys(this.getFilterModel()).length > 0;
  }
  isQuickFilterPresent(): boolean {
    return !!(this.options.quickFilterText ?? '').trim();
  }
  getQuickFilter(): string | undefined {
    return this.options.quickFilterText || undefined;
  }
  /** Work the quick filter text of every row out again (after data changed in place). */
  resetQuickFilter(): void {
    this.clientModel.invalidateQuickFilter();
    this.onFilterChanged();
  }
  /** Open a column's filter (AG Grid showColumnFilter). */
  showColumnFilter(colKey: string | Column<T>): void {
    this.openFilterPopup(colKey);
  }
  hideColumnFilter(): void {
    this.popups.close();
  }
  /** Clear a column's filter and drop its filter instance. */
  destroyFilter(colKey: string | Column<T>): void {
    const id = typeof colKey === 'string' ? colKey : colKey.colId;
    const model = { ...this.getFilterModel() };
    if (id in model) {
      delete model[id];
      this.setFilterModel(model);
    }
    this.customFilters.delete(id);
  }
  /** Client-side rows always know the last page. */
  paginationIsLastPageFound(): boolean {
    return this.infiniteModel ? this.isLastRowIndexKnown() : true;
  }
  /** Rows across all pages. */
  /** Rows over all pages (AG Grid). */
  paginationGetRowCount(): number {
    if (this.options.pagination && !this.infiniteModel) return this.clientModel.flat.length;
    return this.getDisplayedRowCount();
  }
  isLastRowIndexKnown(): boolean {
    return this.infiniteModel ? this.infiniteModel.isLastRowKnown() : true;
  }
  /** Infinite row model: set the row count (and whether it is the last). */
  setRowCount(rowCount: number, maxRowFound?: boolean): void {
    this.infiniteModel?.setRowCount?.(rowCount, maxRowFound);
    this.refreshModel();
  }
  /** Open / close every group back to the default (groupDefaultExpanded / isGroupOpenByDefault). */
  resetRowGroupExpansion(): void {
    this.clientModel.resetExpansion();
    this.refreshModel();
    this.dispatch('expandOrCollapseAll', { source: 'api' } as Partial<GridEvent<T>>);
  }
  /** After you set node.expanded yourself: redraw the rows. */
  onGroupExpandedOrCollapsed(): void {
    this.refreshModel();
  }
  /** Run the client-side pipeline again from a step ('group', 'filter', 'pivot', 'aggregate', 'sort', 'map'). */
  refreshClientSideRowModel(_step?: 'everything' | 'group' | 'filter' | 'pivot' | 'aggregate' | 'sort' | 'map' | 'nothing'): void {
    if (_step === 'nothing') return;
    if (_step === 'everything' || _step === 'group' || _step === 'filter') this.clientModel.invalidateQuickFilter();
    this.refreshModel();
  }
  /** Every row that passes the filters (in data order, including group rows). */
  forEachNodeAfterFilter(callback: (node: RowNode<T>, index: number) => void): void {
    // sets built once: this was quadratic (every node rebuilt and searched the whole list)
    const leaves = new Set(this.getFilteredSortedLeaves());
    const shown = new Set(this.displayed);
    const parents = new Set<RowNode<T>>();
    for (const l of leaves) if (l.parent) parents.add(l.parent);
    let i = 0;
    this.forEachNode((n) => {
      if (n.group ? shown.has(n) || parents.has(n) : leaves.has(n)) callback(n, i++);
    });
  }
  /** True when there are no rows (no rowData, or an empty array). */
  isRowDataEmpty(): boolean {
    return this.getRowData().length === 0;
  }
  /** True when gridOptions.pivotMode is on. */
  isPivotMode(): boolean {
    return !!this.options.pivotMode;
  }
  /** The open cell editor instances. */
  getCellEditorInstances(_params?: { rowNodes?: RowNode<T>[]; columns?: Array<string | Column<T>> }): unknown[] {
    return this.editing?.comp ? [this.editing.comp] : [];
  }
  /** The batch / pending edit values of a row (field → value), or undefined. */
  getEditRowValues(rowNode: RowNode<T>): Record<string, unknown> | undefined {
    const pend = this.getPendingEdits().filter((p) => p.rowId === rowNode.id);
    if (!pend.length) return undefined;
    return Object.fromEntries(pend.map((p) => [p.colId, p.value]));
  }
  /** AG Grid batch editing: hold edits until commitBatchEdit (Aurum: batchEditing). */
  startBatchEdit(): void {
    this.setGridOption('batchEditing', true);
    this.dispatch('batchEditingStarted', {} as Partial<GridEvent<T>>);
  }
  commitBatchEdit(): void {
    this.commitPendingEdits();
    this.setGridOption('batchEditing', false);
    this.dispatch('batchEditingStopped', { changes: undefined } as Partial<GridEvent<T>>);
  }
  cancelBatchEdit(): void {
    this.cancelPendingEdits();
    this.setGridOption('batchEditing', false);
    this.dispatch('batchEditingStopped', {} as Partial<GridEvent<T>>);
  }
  isBatchEditing(): boolean {
    return !!this.options.batchEditing;
  }


  /* ---- master / detail with nested grids (AG Grid detailCellRendererParams) ---- */

  private detailGrids = new Map<string, DetailGridInfo>();
  private keptDetails = new Map<string, { el: HTMLElement }>();

  /** The default detail renderer: a grid made from detailGridOptions, rows from getDetailRowData. */
  private buildDetailGrid(master: RowNode<T>, detailNode: RowNode<T>, inner: HTMLElement): { element: HTMLElement; destroy: () => void } {
    const p = this.options.detailCellRendererParams!;
    const params = typeof p === 'function' ? p({ node: master, data: master.data as T, api: this }) : p;
    let host: HTMLElement = inner;
    let wrapper: HTMLElement = h('div', { class: 'agr-detail-grid-host' });
    if (params.template) {
      const tpl = typeof params.template === 'function' ? params.template({ node: master, data: master.data as T, api: this } as never) : params.template;
      wrapper = templateFromMarkup(String(tpl));
      wrapper.classList.add('agr-detail-template');
      host = wrapper.querySelector<HTMLElement>('[ref="eDetailGrid"], .agr-detail-grid') ?? wrapper;
    } else host = wrapper;
    const id = `detail_${master.id}`;
    const autoHeight = !!this.options.detailRowAutoHeight;
    const detailOpts = { ...params.detailGridOptions, ...(autoHeight ? { domLayout: 'autoHeight' as const } : {}), theme: params.detailGridOptions?.theme ?? this.options.theme };
    const detail = new Grid<any>(host === wrapper && !params.template ? wrapper : host, detailOpts);
    const info: DetailGridInfo = { id, api: detail };
    this.addDetailGridInfo(id, info);
    const load = () => {
      if (!params.getDetailRowData) return;
      try {
        params.getDetailRowData({
          node: master, data: master.data as T,
          successCallback: (rows: unknown[]) => {
            if (detail.isDestroyed()) return;
            detail.setGridOption('rowData', rows);
            if (autoHeight) requestAnimationFrame(() => this.sizeDetailRow(detailNode, wrapper));
          },
        });
      } catch (err) {
        console.error('Aurum Grid: getDetailRowData threw', err);
      }
    };
    load();
    (wrapper as HTMLElement & { agrDetailRefresh?: () => void }).agrDetailRefresh = () => {
      const strategy = params.refreshStrategy ?? 'rows';
      if (strategy === 'nothing') return;
      load();
    };
    return {
      element: wrapper,
      destroy: () => {
        detail.destroy();
        this.removeDetailGridInfo(id);
      },
    };
  }

  /** detailRowAutoHeight: the detail row is as tall as its content. */
  private sizeDetailRow(detailNode: RowNode<T>, content: HTMLElement): void {
    if (this.destroyed) return;
    const pad = 24;
    const height = Math.ceil(content.getBoundingClientRect().height || content.scrollHeight) + pad;
    if (height > pad && Math.abs((detailNode.rowHeight ?? 0) - height) > 1) this.setNodeRowHeight(detailNode, height);
  }

  private destroyDetailElement(el: HTMLElement, masterId: string): void {
    const destroy = this.cellDestroyers.get(el);
    destroy?.();
    this.cellDestroyers.delete(el);
    this.removeDetailGridInfo(`detail_${masterId}`);
  }

  /** Register a detail grid (done for you by the default detail renderer). */
  addDetailGridInfo(id: string, gridInfo: DetailGridInfo): void {
    this.detailGrids.set(id, gridInfo);
  }
  removeDetailGridInfo(id: string): void {
    this.detailGrids.delete(id);
  }
  /** The detail grid of a master row: id is `detail_<master row id>`. */
  getDetailGridInfo(id: string): DetailGridInfo | undefined {
    return this.detailGrids.get(id);
  }
  forEachDetailGridInfo(callback: (gridInfo: DetailGridInfo, index: number) => void): void {
    [...this.detailGrids.values()].forEach(callback);
  }

  /** A warning about how the grid is set up: logged, and fired as issueRaised. */
  raiseIssue(id: string, message: string, level: 'warning' | 'error' = 'warning'): void {
    (level === 'error' ? console.error : console.warn)(`Aurum Grid: ${message}`);
    this.dispatch('issueRaised', { issue: { id, message, level } } as Partial<GridEvent<T>>);
  }

  /* ---- column groups (AG Grid column group API) ---- */

  private groupOf(ref: ColumnGroup<T> | string | null | undefined): ColumnGroup<T> | null {
    if (!ref) return null;
    return typeof ref === 'string' ? this.columnGroups.get(ref) ?? null : ref;
  }
  /** Open or close a column group (children with columnGroupShow show and hide). */
  setColumnGroupOpened(group: ColumnGroup<T> | string, newValue: boolean): void {
    const g = this.groupOf(group);
    if (!g || g.expanded === newValue) return;
    g.expanded = newValue;
    this.layoutAndRender();
    this.dispatch('columnGroupOpened', { columnGroup: g, columnGroups: [g] } as Partial<GridEvent<T>>);
    this.dispatch('displayedColumnsChanged', { source: 'api' });
  }
  getColumnGroup(name: string, _instanceId?: number): ColumnGroup<T> | null {
    return this.columnGroups.get(name) ?? null;
  }
  getProvidedColumnGroup(name: string): ColumnGroup<T> | null {
    return this.columnGroups.get(name) ?? null;
  }
  getDisplayNameForColumnGroup(columnGroup: ColumnGroup<T>, location: string | null): string {
    const def = columnGroup.colGroupDef;
    const g = def.headerValueGetter ?? this.options.defaultColGroupDef?.headerValueGetter;
    if (g != null) {
      try {
        return String(callable(g)!({ colDef: def, columnGroup, location, api: this, context: this.options.context } as never) ?? '');
      } catch (err) {
        console.error('Aurum Grid: headerValueGetter threw', err);
      }
    }
    return columnGroup.headerName;
  }
  getColumnGroupState(): Array<{ groupId: string; open: boolean }> {
    return [...this.columnGroups.values()].filter((g) => g.isExpandable()).map((g) => ({ groupId: g.groupId, open: g.expanded }));
  }
  setColumnGroupState(stateItems: Array<{ groupId: string; open: boolean | undefined }>): void {
    const changed: ColumnGroup<T>[] = [];
    for (const s of stateItems) {
      const g = this.columnGroups.get(s.groupId);
      if (g && s.open != null && g.expanded !== s.open) {
        g.expanded = s.open;
        changed.push(g);
      }
    }
    if (!changed.length) return;
    this.layoutAndRender();
    this.dispatch('columnGroupOpened', { columnGroup: changed.length === 1 ? changed[0] : undefined, columnGroups: changed } as Partial<GridEvent<T>>);
    this.dispatch('displayedColumnsChanged', { source: 'api' });
  }
  resetColumnGroupState(): void {
    this.setColumnGroupState([...this.columnGroups.values()].map((g) => ({ groupId: g.groupId, open: !!g.colGroupDef.openByDefault })));
  }
  /** The top level of the displayed columns: groups (with their displayed children) and ungrouped columns. */
  private displayedTree(cols: Column<T>[]): Array<Column<T> | ColumnGroup<T>> {
    const out: Array<Column<T> | ColumnGroup<T>> = [];
    for (const c of cols) {
      const top = c.groupPath[0]?.group ?? c;
      if (out[out.length - 1] !== top) out.push(top);
    }
    return out;
  }
  getLeftDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>> {
    return this.displayedTree(this.displayedCols.filter((c) => c.pinned === 'left'));
  }
  getCenterDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>> {
    return this.displayedTree(this.displayedCols.filter((c) => !c.pinned));
  }
  getRightDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>> {
    return this.displayedTree(this.displayedCols.filter((c) => c.pinned === 'right'));
  }
  getAllDisplayedColumnGroups(): Array<Column<T> | ColumnGroup<T>> {
    return [...this.getLeftDisplayedColumnGroups(), ...this.getCenterDisplayedColumnGroups(), ...this.getRightDisplayedColumnGroups()];
  }

  /** defaultColDef, then the column's types (gridOptions.columnTypes), then the colDef, as in AG Grid. */
  private mergeColDef(def: ColDef<T>): ColDef<T> {
    const types = def.type == null ? [] : Array.isArray(def.type) ? def.type : String(def.type).split(',').map((t) => t.trim());
    let out: ColDef<T> = { ...this.options.defaultColDef };
    for (const t of types) {
      const custom = this.options.columnTypes?.[t];
      if (custom) out = { ...out, ...custom };
      else if (t !== 'numericColumn' && t !== 'rightAligned' && t !== 'dateColumn') this.raiseIssue('columnType', `column type '${t}' is not in gridOptions.columnTypes`);
    }
    return resolveComponentNames({ ...out, ...def, type: def.type ?? out.type }, this.options.components as Record<string, unknown> | undefined);
  }

  /** An icon: colDef.icons / gridOptions.icons (AG Grid names) override the built-in one. */
  iconFor(agName: string, builtIn: string, size: number, col?: Column<T>): Element {
    const custom = col?.colDef.icons?.[agName] ?? this.options.icons?.[agName];
    if (custom != null) {
      const v = typeof custom === 'function' ? custom() : custom;
      if (v instanceof HTMLElement) return v;
      const span = iconFromMarkup(String(v));
      span.className = `agr-icon agr-icon-custom agr-icon-${agName}`;
      span.setAttribute('aria-hidden', 'true');
      return span;
    }
    return icon(builtIn, size);
  }

  /* ---- ColumnOwner: what Column methods ask the grid ---- */
  isColumnFilterAllowed(col: Column<T>): boolean {
    return col.colDef.filter != null && col.colDef.filter !== false && !col.masked && !this.filterDefaults().advanced;
  }
  filterDefaults(): { advanced: boolean; setByDefault: boolean } {
    return {
      advanced: !!this.options.enableAdvancedFilter && typeof (this as unknown as { showAdvancedFilterBuilder?: unknown }).showAdvancedFilterBuilder === 'function',
      setByDefault: !this.options.suppressSetFilterByDefault,
    };
  }
  isColumnMenuVisible(col: Column<T>): boolean {
    return this.menuColId === col.colId;
  }
  isColumnMoving(col: Column<T>): boolean {
    return this.movingColId === col.colId;
  }
  displayedColumnsFor(): Column<T>[] {
    return this.displayedCols;
  }
  colSpanFor(col: Column<T>, node: RowNode<T>): number {
    return this.colSpanOf(col, node);
  }
  rowSpanFor(col: Column<T>, node: RowNode<T>): number {
    const fn = col.colDef.rowSpan;
    if (!fn) return 1;
    try {
      const n = Math.floor(Number(fn({ value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this } as never)));
      return n > 1 ? n : 1;
    } catch (err) {
      console.error('Aurum Grid: rowSpan threw', err);
      return 1;
    }
  }
  displayNameFor(col: Column<T>, location?: string | null): string {
    const g = col.colDef.headerValueGetter;
    if (g != null) {
      try {
        return String(callable(g)!({ colDef: col.colDef, column: col, location: location ?? null, api: this, context: this.options.context } as never) ?? '');
      } catch (err) {
        console.error('Aurum Grid: headerValueGetter threw', err);
      }
    }
    return col.baseHeaderName;
  }
  autoHeaderHeightFor(col: Column<T>): number {
    const cell = this.eHeader?.querySelector<HTMLElement>(`[data-col-id="${cssEscape(col.colId)}"]`);
    return cell ? cell.offsetHeight : this.headerRowHeight();
  }

  private buildColumns(defs: AnyColDef<T>[]): void {
    this.buildColumnsInner(defs);
    // AG Grid column lifecycle events
    this.dispatch('newColumnsLoaded', { source: 'api' } as Partial<GridEvent<T>>);
    this.dispatch('gridColumnsChanged', { source: 'api' } as Partial<GridEvent<T>>);
    this.dispatch('columnEverythingChanged', { source: 'api' } as Partial<GridEvent<T>>);
  }

  private buildColumnsInner(defs: AnyColDef<T>[]): void {
    const prevState = this.columns.length ? new Map(this.getColumnState().map((s) => [s.colId, s])) : null;
    this.columns = [];
    this.colById.clear();
    const used = new Set<string>();
    const prevGroups = this.columnGroups;
    this.columnGroups = new Map();
    const walk = (list: AnyColDef<T>[], path: Column<T>['groupPath'], parent: ColumnGroup<T> | null) => {
      list.forEach((def, i) => {
        if ('children' in def) {
          const g = def as ColGroupDef<T>;
          let gid = g.groupId ?? `${g.headerName ?? ''}_${i}`;
          let k = 1;
          while (this.columnGroups.has(gid)) gid = `${g.groupId ?? `${g.headerName ?? ''}_${i}`}_${k++}`;
          const group = new ColumnGroup<T>(gid, g, path.length);
          const prev = prevGroups.get(gid);
          if (prev) group.expanded = prev.expanded;
          group.parent = parent;
          parent?.children.push(group);
          this.columnGroups.set(gid, group);
          walk(g.children, [...path, { groupId: gid, headerName: g.headerName ?? '', headerClass: Array.isArray(g.headerClass) ? g.headerClass.join(' ') : g.headerClass, group }], group);
          return;
        }
        const merged: ColDef<T> = this.mergeColDef(def as ColDef<T>);
        let id = merged.colId ?? merged.field ?? `col_${this.columns.length}`;
        let n = 1;
        while (used.has(id)) id = `${merged.colId ?? merged.field}_${n++}`;
        used.add(id);
        const col = new Column<T>(id, merged);
        col.owner = this;
        col.userColDef = def as ColDef<T>;
        col.parent = parent;
        parent?.children.push(col);
        col.masked = !!merged.mask && !this.unmasked.has(id);
        col.groupPath = path;
        this.columns.push(col);
        this.colById.set(id, col);
      });
    };
    walk(defs, [], null);
    // normalise group indexes
    this.getRowGroupColumns().forEach((c, i) => (c.rowGroupIndex = i));
    if (prevState) {
      // new columnDefs keep what the user changed (sort, width, visibility, pinning, grouping) unless the
      // new definition sets it explicitly, as in AG Grid
      for (const col of this.columns) {
        const s = prevState.get(col.colId);
        if (!s) continue;
        const d = col.colDef;
        if (s.width != null && d.width == null && d.flex == null) col.actualWidth = s.width;
        if (d.sort === undefined && d.sortIndex === undefined) {
          col.sort = s.sort ?? null;
          col.sortIndex = s.sortIndex ?? null;
        }
        if (d.hide === undefined && s.hide != null) col.visible = !s.hide;
        if (d.pinned === undefined && s.pinned !== undefined) col.pinned = s.pinned ?? null;
        if (d.rowGroup === undefined && d.rowGroupIndex === undefined && s.rowGroup != null) {
          col.rowGroupActive = !!s.rowGroup;
          col.rowGroupIndex = s.rowGroupIndex ?? null;
        }
        if (d.aggFunc === undefined && s.aggFunc) col.aggFunc = s.aggFunc as AggFunc;
        if (d.flex === undefined && d.width == null && s.flex != null) col.flex = s.flex;
        if (d.pivot === undefined && d.pivotIndex === undefined && s.pivot != null) {
          col.pivotActive = !!s.pivot;
          col.pivotIndex = s.pivotIndex ?? null;
        }
        if (d.sort === undefined && s.sortType) col.sortType = s.sortType === 'absolute' ? 'absolute' : 'default';
      }
    }
    this.ensureAutoGroupColumn();
    this.ensureRowNumberColumn();
    this.ensureSelectionColumn();
  }

  /** gridOptions.rowNumbers: a column pinned left showing 1, 2, 3… (never exported or copied). */
  private ensureRowNumberColumn(): void {
    const opt = this.options.rowNumbers;
    if (!opt) {
      if (this.rowNumberCol) this.colById.delete(ROW_NUMBER_COL_ID);
      this.rowNumberCol = null;
      return;
    }
    const cfg = typeof opt === 'object' ? opt : {};
    const def: ColDef<T> = {
      headerName: cfg.headerName ?? '#',
      width: cfg.width ?? 56,
      minWidth: cfg.minWidth ?? 40,
      maxWidth: cfg.maxWidth ?? 160,
      sortable: false,
      filter: false,
      suppressMovable: true,
      suppressMenu: true,
      resizable: cfg.resizable ?? true,
    };
    const prevWidth = this.rowNumberCol?.actualWidth;
    const col = new Column<T>(ROW_NUMBER_COL_ID, def);
    col.isRowNumber = true;
    col.pinned = this.isRtl() ? 'right' : 'left';
    if (prevWidth && !cfg.width) col.actualWidth = prevWidth;
    this.rowNumberCol = col;
    this.colById.set(ROW_NUMBER_COL_ID, col);
  }

  /** Same shape, new function references: point each column at its new definition without rebuilding. */
  private swapColDefFunctions(defs: AnyColDef<T>[]): void {
    const used = new Set<string>();
    let index = 0;
    const walk = (list: AnyColDef<T>[]) => {
      for (const def of list) {
        if ('children' in def) {
          walk((def as ColGroupDef<T>).children);
          continue;
        }
        const merged: ColDef<T> = this.mergeColDef(def as ColDef<T>);
        let id = merged.colId ?? merged.field ?? `col_${index}`;
        let n = 1;
        while (used.has(id)) id = `${merged.colId ?? merged.field}_${n++}`;
        used.add(id);
        index++;
        const col = this.colById.get(id);
        if (col) col.colDef = merged;
      }
    };
    walk(defs);
  }

  private ensureAutoGroupColumn(): void {
    const needs = (!!this.options.treeData && hasEnterpriseFeature('treeData'))
      || (this.columns.some((c) => c.rowGroupActive) && hasEnterpriseFeature('rowGrouping'));
    // treeDataDisplayType 'custom': your columns show the tree (showRowGroup / cellRenderer 'agGroupCellRenderer')
    const display = this.options.treeData ? (this.options.treeDataDisplayType === 'custom' ? 'custom' : 'singleColumn') : this.options.groupDisplayType ?? 'singleColumn';
    for (const c of this.autoGroupCols) this.colById.delete(c.colId);
    // 'custom': no auto columns; your columns show the groups (showRowGroup / cellRenderer 'agGroupCellRenderer')
    if (!needs || display === 'groupRows' || display === 'custom') {
      this.autoGroupCol = null;
      this.autoGroupCols = [];
      return;
    }
    const base = (headerName: string): ColDef<T> => ({
      headerName,
      width: 240,
      minWidth: 120,
      sortable: true,
      filter: false,
      ...this.options.autoGroupColumnDef,
    });
    if (display === 'multipleColumns') {
      // one column per grouped field, each showing the group names at its level
      const prev = new Map(this.autoGroupCols.map((c) => [c.colId, c]));
      this.autoGroupCols = this.groupingColumns().map((g, i) => {
        const id = `${AUTO_GROUP_COL_ID}-${g.colId}`;
        const old = prev.get(id);
        if (old) {
          old.groupLevel = i;
          return old;
        }
        const def = base(g.headerName);
        if (this.options.autoGroupColumnDef?.headerName == null) def.headerName = g.headerName;
        def.width = this.options.autoGroupColumnDef?.width ?? 180;
        const col = new Column<T>(id, def);
        col.isAutoGroup = true;
        col.showRowGroup = g.colId;
        col.groupLevel = i;
        col.pinned = (def.pinned === true ? 'left' : def.pinned) || null;
        return col;
      });
      this.autoGroupCol = this.autoGroupCols[0] ?? null;
    } else {
      if (!this.autoGroupCol || this.autoGroupCol.showRowGroup) {
        const def = base(this.options.treeData ? this.t('hierarchy', 'Hierarchy') : this.t('group', 'Group'));
        const col = new Column<T>(AUTO_GROUP_COL_ID, def);
        col.isAutoGroup = true;
        col.pinned = (def.pinned === true ? 'left' : def.pinned) || null;
        this.autoGroupCol = col;
      }
      this.autoGroupCols = [this.autoGroupCol];
    }
    for (const c of this.autoGroupCols) this.colById.set(c.colId, c);
  }

  private allColumnsIncludingAuto(): Column<T>[] {
    return this.autoGroupCols.length ? [...this.autoGroupCols, ...this.columns] : this.columns;
  }

  setColumnDefs(defs: AnyColDef<T>[]): void {
    const hadFocus = typeof document !== 'undefined' && this.eRoot.contains(document.activeElement);
    if (this.editing) this.stopEditing(true); // the editor's column is about to be replaced
    this.options.columnDefs = defs;
    const prevOrder = this.options.maintainColumnOrder ? this.columns.map((c) => c.colId) : null;
    this.buildColumns(defs);
    // maintainColumnOrder: columns that were there keep their order; new ones go after them
    if (prevOrder) {
      const at = new Map(prevOrder.map((id, i) => [id, i]));
      const kept = this.columns.filter((c) => at.has(c.colId)).sort((a, b) => at.get(a.colId)! - at.get(b.colId)!);
      this.columns = [...kept, ...this.columns.filter((c) => !at.has(c.colId))];
    }
    this.clientModel.invalidateQuickFilter();
    this.refreshModel();
    this.fitBaseWidths.clear();
    this.applyAutoSizeStrategy();
    this.dispatch('displayedColumnsChanged');
    // keep keyboard users inside the grid instead of dropping focus on <body>
    if (hadFocus && !this.eRoot.contains(document.activeElement)) this.eViewport.focus({ preventScroll: true });
  }

  getColumnDefs(): AnyColDef<T>[] {
    return this.options.columnDefs ?? this.inferredDefs ?? [];
  }

  private inferDefs(): AnyColDef<T>[] {
    if (this.options.autoGenerateColumnDefs === false) return [];
    const ag = this.options.autoGenerateColumnDefs;
    this.inferredDefs = inferColumnDefs<T>(this.options.rowData, 50, typeof ag === 'object' ? ag : undefined);
    const proc = this.options.processAutoGeneratedColumnDefs;
    if (proc) {
      try {
        const out = proc({ colDefs: this.inferredDefs, api: this, context: this.options.context } as never);
        if (Array.isArray(out)) this.inferredDefs = out as ColDef<T>[];
      } catch (err) {
        console.error('Aurum Grid: processAutoGeneratedColumnDefs threw', err);
      }
    }
    return this.inferredDefs;
  }

  getColumns(): Column<T>[] {
    return this.columns.slice();
  }

  getAllDisplayedColumns(): Column<T>[] {
    return this.displayedCols.slice();
  }

  getColumn(colId: string): Column<T> | undefined {
    return this.colById.get(colId);
  }

  setColumnsVisible(colIds: string[], visible: boolean): void {
    for (const id of colIds) {
      const c = this.getColumn(id);
      if (c && !c.isAutoGroup) c.visible = visible;
    }
    this.clientModel.invalidateQuickFilter();
    this.layoutAndRender(true);
    this.dispatch('columnVisible', { source: 'api', visible } as Partial<GridEvent<T>>);
    this.dispatch('displayedColumnsChanged');
  }

  setColumnsPinned(colIds: string[], pinned: 'left' | 'right' | null): void {
    for (const id of colIds) {
      const c = this.getColumn(id);
      if (c) c.pinned = pinned;
    }
    this.layoutAndRender(true);
    this.dispatch('columnPinned', { pinned } as Partial<GridEvent<T>>);
    if (pinned) this.keepPinnedColumnsNarrowerThanViewport();
  }

  /**
   * AG Grid: pinned columns wider than the viewport (less 50px for the centre) are un-pinned, right side
   * first then left, skipping lockPinned; processUnpinnedColumns can change the list.
   */
  private keepPinnedColumnsNarrowerThanViewport(): void {
    if (this.options.domLayout === 'print') return;
    const bodyWidth = this.eViewport.clientWidth;
    if (bodyWidth <= 50) return;
    const room = bodyWidth - 50;
    const left = this.displayedCols.filter((c) => c.pinned === 'left' && !c.isRowNumber);
    const right = this.displayedCols.filter((c) => c.pinned === 'right');
    const total = [...left, ...right].reduce((s, c) => s + c.actualWidth, 0);
    if (total < room) return;
    let need = total - room;
    let li = 0;
    let ri = 0;
    let locked = false;
    let remove: Column<T>[] = [];
    while ((li < left.length || ri < right.length) && need > 0) {
      if (ri < right.length) {
        const c = right[ri++];
        if (c.colDef.lockPinned) locked = true;
        else {
          need -= c.actualWidth;
          remove.push(c);
        }
      }
      if (li < left.length && need > 0) {
        const c = left[li++];
        if (c.colDef.lockPinned) locked = true;
        else {
          need -= c.actualWidth;
          remove.push(c);
        }
      }
    }
    if (!remove.length && !locked) return;
    if (this.options.processUnpinnedColumns) {
      try {
        remove = this.options.processUnpinnedColumns({ columns: remove, viewportWidth: bodyWidth, api: this as GridApi<T>, context: this.options.context }) ?? [];
      } catch (err) {
        console.error('Aurum Grid: processUnpinnedColumns threw', err);
        return;
      }
    }
    const ids = remove.filter((c) => !c.isRowNumber && c.pinned).map((c) => c.colId);
    if (!ids.length) return;
    for (const id of ids) this.getColumn(id)!.pinned = null;
    this.layoutAndRender(true);
    this.dispatch('columnPinned', { pinned: null, columns: ids.map((id) => this.getColumn(id)), source: 'viewportSizeFeature' } as Partial<GridEvent<T>>);
  }

  setColumnWidths(widths: Array<{ key: string; newWidth: number }>, finished = true): void {
    for (const { key, newWidth } of widths) {
      const c = this.getColumn(key);
      if (!c) continue;
      c.actualWidth = clampWidth(newWidth, c.colDef);
      c.flex = null;
    }
    this.layoutAndRender(true);
    this.dispatch('columnResized', { finished } as Partial<GridEvent<T>>, finished ? this.options.onColumnResized : undefined);
  }

  /** The button beside a floating filter that opens the column's full filter (hidden by suppressFloatingFilterButton). */
  private floatingFilterButton(col: Column<T>, cell: HTMLElement): HTMLElement[] {
    const p = col.colDef.floatingFilterComponentParams as { suppressFilterButton?: boolean } | undefined;
    if (col.colDef.suppressFloatingFilterButton || p?.suppressFilterButton) return [];
    const btn = h('button', { type: 'button', class: 'agr-icon-btn agr-floating-filter-btn', 'aria-label': this.t('openFilterFor', 'Open filter for {0}', [col.headerName]) }, [icon('filter', 12)]);
    btn.addEventListener('click', () => this.openFilterPopup(col, cell));
    return [btn];
  }

  /* ---- colDef.groupHierarchy: group (or pivot) a date column by its parts ---- */
  private hierCache = new Map<string, { sig: string; cols: Column<T>[] }>();
  /** The columns rows are grouped by: the row group columns, each groupHierarchy column replaced by its parts. */
  groupingColumns(): Column<T>[] {
    return this.getRowGroupColumns().flatMap((c) => this.hierarchyColumnsFor(c));
  }
  /** The generated columns for a column's groupHierarchy (the column itself when it has none). */
  hierarchyColumnsFor(col: Column<T>): Column<T>[] {
    const parts = col.colDef.groupHierarchy ?? col.colDef.rowGroupingHierarchy;
    if (!parts?.length) return [col];
    const sig = parts.map((p) => (typeof p === 'string' ? p : p.colId ?? p.field ?? '?')).join('|');
    const hit = this.hierCache.get(col.colId);
    if (hit && hit.sig === sig) return hit.cols;
    if (hit) for (const c of hit.cols) this.colById.delete(c.colId);
    const src = (params: { data?: T; node?: RowNode<T> | null }) => (params.node ? this.valueOf(col, params.node) : col.colDef.field ? getPath(params.data, col.colDef.field) : undefined);
    const cols = parts.map((p, i) => {
      let def: ColDef<T>;
      let part: string | null = null;
      const custom = typeof p === 'string' && !(HIERARCHY_PARTS as readonly string[]).includes(p) ? this.options.groupHierarchyConfig?.[p] : undefined;
      if (typeof p === 'string' && !custom) {
        part = p;
        const label = this.t(`hierarchy_${p}`, p === 'formattedMonth' ? 'Month' : p[0].toUpperCase() + p.slice(1));
        def = { headerName: `${col.headerName} (${label})`, valueGetter: (vp) => hierarchyPartKey(src(vp), p as HierarchyPart), enableRowGroup: true, enablePivot: true };
      } else def = { headerName: col.headerName, enableRowGroup: true, enablePivot: true, ...(custom ?? (p as ColDef<T>)) };
      const id = (typeof p === 'object' && p.colId) || `ag-Grid-HierarchyColumn-${col.colId}-${typeof p === 'string' ? p : i}`;
      const c = new Column<T>(id, { ...def, colId: id });
      c.owner = this;
      c.hierarchyPart = part;
      c.hierarchySource = col;
      c.visible = false;
      this.colById.set(id, c);
      return c;
    });
    this.hierCache.set(col.colId, { sig, cols });
    return cols;
  }

  /* ---- cellDataType / dataTypeDefinitions ---- */
  /**
   * Work out each column's cell data type: cellDataType when given, else (true / unset) inferred from the
   * first row with a value (client-side rows; not with valueGetter, valueParser or refData). Settled once.
   */
  private resolveDataTypes(): void {
    const defs = this.options.dataTypeDefinitions;
    for (const col of this.columns) {
      if (col.dataTypeSettled || col.isAutoGroup || col.isRowNumber || col.isSelectionColumn) continue;
      const cdt = col.colDef.cellDataType;
      if (cdt === false) {
        col.dataTypeSettled = true;
        continue;
      }
      let name: string | null = typeof cdt === 'string' ? cdt : null;
      if (!name) {
        const d = col.colDef;
        if (this.infiniteModel || d.valueGetter || d.valueParser || d.refData || d.formula || d.calculatedExpression != null || !d.field) {
          col.dataTypeSettled = true;
          continue;
        }
        const rows = this.clientModel.leaves;
        let sample: unknown = undefined;
        for (const n of rows) {
          const v = n.data === undefined ? undefined : getPath(n.data, d.field, !!this.options.suppressFieldDotNotation);
          if (v != null) {
            sample = v;
            break;
          }
        }
        if (sample === undefined) continue; // no data yet: try again when rows arrive
        name = inferDataType(sample, defs);
      }
      col.dataTypeSettled = true;
      if (!name) continue;
      const resolved = resolveDataType(name, defs, (m) => this.raiseIssue('cellDataType', m));
      col.dataType = resolved;
      // the type's column types fill in what the column doesn't set itself
      if (resolved?.columnTypes.length) {
        const extra: Record<string, unknown> = {};
        for (const t of resolved.columnTypes) Object.assign(extra, this.options.columnTypes?.[t]);
        col.colDef = { ...extra, ...col.colDef } as ColDef<T>;
      }
    }
  }

  /** @internal The type's formatting (valueFormatter from dataTypeDefinitions, or the pre-defined date formats). */
  private typeFormat(col: Column<T>, node: RowNode<T>, value: unknown): string | null {
    const dt = col.dataType;
    if (!dt) return null;
    if (dt.valueFormatter) {
      try {
        return dt.valueFormatter({ value, column: col, colDef: col.colDef, node, data: node.data, api: this, context: this.options.context });
      } catch (err) {
        console.error('Aurum Grid: dataTypeDefinitions valueFormatter threw', err);
        return null;
      }
    }
    return dt.suppressDefaultProperties ? null : defaultTypeFormat(dt, value);
  }

  /* ---- theme styles: inline variables, or a style element (themeCssLayer / themeStyleContainer / styleNonce) ---- */
  private themeStyleEl: HTMLStyleElement | null = null;
  private applyTheme(): void {
    const o = this.options;
    if (!o.themeCssLayer && !o.themeStyleContainer) {
      this.themeStyleEl?.remove();
      this.themeStyleEl = null;
      applyThemeVars(this.eRoot, this.theme);
    } else {
      // the theme's variables go in a style element (inline styles would sit above any @layer)
      for (const k of Object.keys(themeToCssVars(this.theme))) this.eRoot.style.removeProperty(k);
      this.eRoot.dataset.agrTheme = this.theme.name;
      this.eRoot.dataset.gridId = this.gridId;
      this.eRoot.style.colorScheme = this.theme.scheme;
      const vars = Object.entries(themeToCssVars(this.theme)).map(([k, v]) => `${k}: ${v};`).join(' ');
      const rule = `.agr-root[data-grid-id="${cssEscape(this.gridId)}"] { ${vars} }`;
      const el = this.themeStyleEl ?? (document.createElement('style') as HTMLStyleElement);
      if (o.styleNonce) el.nonce = o.styleNonce;
      el.dataset.agrThemeFor = this.gridId;
      el.textContent = o.themeCssLayer ? `@layer ${o.themeCssLayer} { ${rule} }` : rule;
      let host: HTMLElement | void | null = typeof o.themeStyleContainer === 'function' ? o.themeStyleContainer() : o.themeStyleContainer;
      if (!host) host = this.eRoot;
      if (el.parentElement !== host) host.prepend(el);
      this.themeStyleEl = el;
    }
    // theme parts (withPart): their CSS, scoped to grids with this theme
    const partCss = isGridTheme(o.theme) ? o.theme.css : '';
    if (partCss) {
      const el = this.themePartsEl ?? (document.createElement('style') as HTMLStyleElement);
      if (o.styleNonce) el.nonce = o.styleNonce;
      el.dataset.agrThemeParts = this.gridId;
      el.textContent = o.themeCssLayer ? `@layer ${o.themeCssLayer} { ${partCss} }` : partCss;
      if (el.parentElement !== this.eRoot) this.eRoot.prepend(el);
      this.themePartsEl = el;
    } else {
      this.themePartsEl?.remove();
      this.themePartsEl = null;
    }
    if (o.loadThemeGoogleFonts) this.loadGoogleFont();
  }
  private themePartsEl: HTMLStyleElement | null = null;
  /** loadThemeGoogleFonts: a link to the theme's first font on Google Fonts (once per document). */
  private loadGoogleFont(): void {
    const first = (this.theme.font ?? '').split(',')[0]?.trim().replace(/^["']|["']$/g, '');
    const generic = /^(system-ui|-apple-system|sans-serif|serif|monospace|cursive|fantasy|ui-[a-z-]+|BlinkMacSystemFont|inherit|Arial|Helvetica|Segoe UI|Roboto Mono)$/i;
    if (!first || generic.test(first)) return;
    const href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(first).replace(/%20/g, '+')}:wght@400;500;600;700&display=swap`;
    const doc = this.getGridDocument();
    if (doc.head.querySelector(`link[data-agr-font="${cssEscape(first)}"]`)) return;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.agrFont = first;
    if (this.options.styleNonce) link.nonce = this.options.styleNonce;
    doc.head.append(link);
  }

  /** gridOptions.getDocument, else the page's document. */
  getGridDocument(): Document {
    try {
      return this.options.getDocument?.() ?? document;
    } catch {
      return document;
    }
  }
  /** suppressTouch: touch pointers don't start drags or resizes. */
  ignoresTouch(e: PointerEvent): boolean {
    return !!this.options.suppressTouch && e.pointerType === 'touch';
  }

  /** columnHoverHighlight: the hovered column's cells and header get agr-column-hover. */
  private hoverColHighlight: string | null = null;
  private setHoveredColumnHighlight(colId: string | null): void {
    if (this.hoverColHighlight === colId) return;
    this.eRoot.querySelectorAll('.agr-column-hover').forEach((el) => el.classList.remove('agr-column-hover'));
    this.hoverColHighlight = colId;
    if (!colId) return;
    this.eRoot.querySelectorAll(`.agr-cell[data-col-id="${cssEscape(colId)}"], .agr-header-cell[data-col-id="${cssEscape(colId)}"]`).forEach((el) => el.classList.add('agr-column-hover'));
  }

  /* ---- column dragging in the header ---- */
  private colDragCleanup: (() => void) | null = null;
  /** The header may be redrawn while a column is dragged (it moves live), so the drag is also ended from the document. */
  private armColumnDragCleanup(col: Column<T>): void {
    this.colDragCleanup?.();
    const doc = this.getGridDocument();
    const end = (e: Event) => this.endColumnDrag(col, e as DragEvent, null);
    doc.addEventListener('dragend', end, true);
    doc.addEventListener('drop', end, true);
    this.colDragCleanup = () => {
      doc.removeEventListener('dragend', end, true);
      doc.removeEventListener('drop', end, true);
      this.colDragCleanup = null;
    };
  }
  private endColumnDrag(col: Column<T>, de: DragEvent, cell: HTMLElement | null): void {
    if (this.movingColId !== col.colId) return;
    this.colDragCleanup?.();
    this.eRoot.classList.remove('agr-col-dragging', 'agr-column-moving');
    this.movingColId = null;
    col.fire('movingChanged');
    const cancelled = de.type === 'dragend' && de.dataTransfer?.dropEffect === 'none';
    // dragged out of the grid: the column is hidden (suppressDragLeaveHidesColumns keeps it)
    if (cancelled && !this.options.suppressDragLeaveHidesColumns && !col.colDef.lockVisible && de.clientX != null && (de.clientX || de.clientY)) {
      const r = this.eRoot.getBoundingClientRect();
      const outside = de.clientX < r.left || de.clientX > r.right || de.clientY < r.top || de.clientY > r.bottom;
      if (outside && r.width) {
        this.setColumnsVisible([col.colId], false);
        this.dispatch('dragStopped', { target: cell, column: col } as Partial<GridEvent<T>>);
        return;
      }
    }
    this.dispatch(cancelled ? 'dragCancelled' : 'dragStopped', { target: cell, column: col } as Partial<GridEvent<T>>);
  }

  /* ---- grouping from the UI: the column hides when grouped and shows when un-grouped (suppressGroupChangesColumnVisibility) ---- */
  private groupHides(): boolean {
    const o = this.options.suppressGroupChangesColumnVisibility;
    return !(o === true || o === 'suppressHideOnGroup' || this.options.suppressRowGroupHidesColumns);
  }
  private ungroupShows(): boolean {
    const o = this.options.suppressGroupChangesColumnVisibility;
    return !(o === true || o === 'suppressShowOnUngroup' || this.options.suppressMakeColumnVisibleAfterUnGroup);
  }
  /** Group by a column from the UI (menu, group panel, tool panel). */
  uiGroupBy(colId: string): void {
    this.addRowGroupColumn(colId);
    const col = this.getColumn(colId);
    if (col && this.groupHides() && col.visible && !col.colDef.lockVisible) this.setColumnsVisible([colId], false);
  }
  /** groupLockGroupColumns: the first N grouped columns (-1: all) can't be un-grouped or moved from the UI. */
  isGroupColumnLocked(colId: string): boolean {
    const n = this.options.groupLockGroupColumns ?? 0;
    if (!n) return false;
    const i = this.getRowGroupColumns().findIndex((c) => c.colId === colId);
    return i >= 0 && (n === -1 || i < n);
  }
  private lockedGroupCount(): number {
    const n = this.options.groupLockGroupColumns ?? 0;
    const len = this.getRowGroupColumns().length;
    return n === -1 ? len : Math.min(n, len);
  }
  /** Un-group a column from the UI. */
  uiUngroup(colId: string): void {
    if (this.isGroupColumnLocked(colId)) return;
    this.removeRowGroupColumn(colId);
    const col = this.getColumn(colId);
    if (col && this.ungroupShows() && !col.visible) this.setColumnsVisible([colId], true);
  }

  /* ---- alignedGrids: columns (order, width, visibility, pinning, groups) and horizontal scroll kept in step ---- */
  private static aligning = false;
  private alignedTargets(): Grid<T>[] {
    const a = this.options.alignedGrids;
    if (!a) return [];
    let list: unknown[];
    try {
      list = typeof a === 'function' ? a() ?? [] : a;
    } catch (err) {
      console.error('Aurum Grid: alignedGrids threw', err);
      return [];
    }
    return list
      .map((x) => (x && typeof x === 'object' && 'api' in (x as object) ? (x as { api: unknown }).api : x))
      .filter((g): g is Grid<T> => g instanceof Grid && g !== this && !g.isDestroyed());
  }
  private alignColumns(): void {
    if (Grid.aligning) return;
    const targets = this.alignedTargets();
    if (!targets.length) return;
    const state = this.getColumnState().map((st) => ({ colId: st.colId, width: st.width, hide: st.hide, pinned: st.pinned, flex: st.flex }));
    const groups = this.getColumnGroupState();
    Grid.aligning = true;
    try {
      for (const g of targets) {
        g.applyColumnState({ state: state.filter((x) => g.getColumn(x.colId)), applyOrder: true });
        g.setColumnGroupState(groups.filter((x) => g.getColumnGroup(x.groupId)));
      }
    } finally {
      Grid.aligning = false;
    }
  }
  private alignScroll(): void {
    if (Grid.aligning || !this.options.alignedGrids) return;
    const left = this.eViewport.scrollLeft;
    Grid.aligning = true;
    try {
      for (const g of this.alignedTargets()) if (g.eViewport.scrollLeft !== left) g.eViewport.scrollLeft = left;
    } finally {
      Grid.aligning = false;
    }
  }

  /** colDef.lockPosition: true / 'left' columns stay first, 'right' columns last (AG Grid). */
  private applyLockedPositions(): void {
    const lock = (c: Column<T>) => (c.colDef.lockPosition === 'right' ? 2 : c.colDef.lockPosition ? 0 : 1);
    let ordered = true;
    for (let i = 1; i < this.columns.length; i++) if (lock(this.columns[i]) < lock(this.columns[i - 1])) {
      ordered = false;
      break;
    }
    if (ordered) return;
    this.columns = [...this.columns.filter((c) => lock(c) === 0), ...this.columns.filter((c) => lock(c) === 1), ...this.columns.filter((c) => lock(c) === 2)];
  }

  moveColumns(colIds: string[], toIndex: number): void {
    const moving = colIds.map((id) => this.getColumn(id)).filter((c): c is Column<T> => !!c && !c.isAutoGroup && !c.colDef.lockPosition);
    if (!moving.length) return;
    const rest = this.columns.filter((c) => !moving.includes(c));
    const at = clamp(toIndex, 0, rest.length);
    insertAll(rest, at, moving);
    this.columns = rest;
    this.layoutAndRender(true);
    this.dispatch('columnMoved', { toIndex: at } as Partial<GridEvent<T>>, this.options.onColumnMoved);
  }

  private measureCtx: CanvasRenderingContext2D | null | undefined;
  private measureText(text: string, bold = false): number {
    if (this.measureCtx === undefined) {
      try {
        this.measureCtx = document.createElement('canvas').getContext('2d');
      } catch {
        this.measureCtx = null;
      }
    }
    const ctx = this.measureCtx;
    if (!ctx) return text.length * (this.theme.fontSize * 0.6);
    ctx.font = `${bold ? 600 : 400} ${this.theme.fontSize}px ${this.theme.font}`;
    return ctx.measureText(text).width;
  }

  /**
   * Size columns to their content. AG Grid forms: autoSizeColumns(keys, skipHeader) or
   * autoSizeColumns({ colIds, skipHeader, defaultMinWidth, defaultMaxWidth, columnLimits }).
   * colDef.suppressAutoSize columns are left alone; gridOptions.autoSizePadding adds space.
   */
  autoSizeColumns(colIds?: Array<string | Column<T>> | { colIds?: Array<string | Column<T>>; skipHeader?: boolean; defaultMinWidth?: number; defaultMaxWidth?: number; columnLimits?: Array<{ colId?: string; key?: string | Column<T>; minWidth?: number; maxWidth?: number }> }, skipHeader?: boolean): void {
    const p = Array.isArray(colIds) || colIds == null ? { colIds, skipHeader } : colIds;
    const skip = p.skipHeader ?? this.options.skipHeaderOnAutoSize ?? false;
    const pad = this.options.autoSizePadding ?? 0;
    const ids = (p.colIds?.map((k) => (typeof k === 'string' ? k : k.colId)) ?? this.displayedCols.map((c) => c.colId))
      .filter((id) => this.getColumn(id) && !this.getColumn(id)!.colDef.suppressAutoSize);
    const sample = this.displayed.slice(0, 300);
    const limits = new Map((('columnLimits' in p && p.columnLimits) || []).map((l) => [l.colId ?? (typeof l.key === 'string' ? l.key : l.key?.colId), l]));
    const widths = ids.map((id) => {
      const col = this.getColumn(id)!;
      let w = skip ? 40 : this.measureText(col.headerName, true) + 56;
      for (const n of sample) {
        let text = this.formattedOf(col, n);
        if (col.isAutoGroup) text = '\u2003'.repeat(n.level * 2) + text + ' (0000)';
        w = Math.max(w, this.measureText(text) + 28 + (col.colDef.checkboxSelection ? 26 : 0) + (col.colDef.rowDrag ? 22 : 0));
      }
      w += pad;
      const lim = limits.get(id);
      const min = lim?.minWidth ?? ('defaultMinWidth' in p ? p.defaultMinWidth : undefined);
      const max = lim?.maxWidth ?? ('defaultMaxWidth' in p ? p.defaultMaxWidth : undefined);
      if (min != null) w = Math.max(w, min);
      if (max != null) w = Math.min(w, max);
      return { key: id, newWidth: Math.ceil(w) };
    });
    this.setColumnWidths(widths.filter((w) => this.getColumn(w.key)));
  }

  autoSizeAllColumns(params?: boolean | { skipHeader?: boolean; defaultMinWidth?: number; defaultMaxWidth?: number }): void {
    if (typeof params === 'boolean') this.autoSizeColumns(undefined, params);
    else this.autoSizeColumns({ ...params });
  }

  private userResizedColumn = false;
  private autoSizedOnce = false;
  private fitBaseWidths = new Map<string, number>();

  /** autoSizeStrategy 'fitGridWidth': share the free width between columns, in proportion to their starting widths. */
  private applyAutoSizeStrategy(reason: 'dataChanged' | 'columnsChanged' | 'viewportChanged' | 'gridSizeChanged' = 'gridSizeChanged'): void {
    const strategy = this.options.autoSizeStrategy;
    if (!strategy || this.destroyed) return;
    // continuous: keep sizing on later changes (or when shouldAutoSizeColumns says so); otherwise only the first time
    if (this.autoSizedOnce && strategy.type !== 'fitGridWidth' && !strategy.continuous && !strategy.shouldAutoSizeColumns) return;
    if (strategy.shouldAutoSizeColumns && this.autoSizedOnce && !strategy.shouldAutoSizeColumns({ reason, columns: this.displayedCols, api: this, context: this.options.context } as never)) return;
    if (strategy.type === 'fitCellContents') {
      if (!this.getDisplayedRowCount()) return; // wait for rows to measure
      this.autoSizedOnce = true;
      this.autoSizeColumns({ colIds: strategy.colIds, skipHeader: strategy.skipHeader, defaultMinWidth: strategy.defaultMinWidth, defaultMaxWidth: strategy.defaultMaxWidth, columnLimits: strategy.columnLimits });
      return;
    }
    if (strategy.type === 'fitProvidedWidth') {
      this.autoSizedOnce = true;
      this.sizeColumnsToFit({ width: strategy.width } as never);
      return;
    }
    if (strategy.type !== 'fitGridWidth' || this.userResizedColumn) return;
    this.autoSizedOnce = true;
    const cols = this.displayedCols;
    if (!cols.length || cols.some((c) => c.flex)) return; // flex columns already fill the width
    const fits = (c: Column<T>) => !c.pinned && !c.colDef.suppressSizeToFit && !(c.colDef.checkboxSelection && !c.colDef.field && !c.colDef.valueGetter);
    const flexible = cols.filter(fits);
    if (!flexible.length) return;
    for (const c of flexible) if (!this.fitBaseWidths.has(c.colId)) this.fitBaseWidths.set(c.colId, c.actualWidth);
    const fixed = cols.filter((c) => !fits(c)).reduce((s, c) => s + c.actualWidth, 0);
    const avail = this.viewportWidth() - 2 - fixed;
    const base = flexible.reduce((s, c) => s + this.fitBaseWidths.get(c.colId)!, 0);
    if (avail <= 0 || !base) return;
    const minDefault = strategy.defaultMinWidth ?? 80;
    const lim = new Map((strategy.columnLimits ?? []).map((l) => [l.colId, l]));
    let changed = false;
    for (const c of flexible) {
      const l = lim.get(c.colId);
      const want = clampWidth(Math.floor((this.fitBaseWidths.get(c.colId)! * avail) / base), { ...c.colDef, minWidth: l?.minWidth ?? c.colDef.minWidth ?? minDefault, maxWidth: l?.maxWidth ?? c.colDef.maxWidth ?? strategy.defaultMaxWidth });
      if (want !== c.actualWidth) {
        c.actualWidth = want;
        changed = true;
      }
    }
    if (changed) this.layoutAndRender(true);
  }

  /**
   * Resize the columns so they exactly fill the grid's width, in proportion to their current widths.
   * Columns with suppressSizeToFit keep their width; minWidth and maxWidth are respected.
   */
  /**
   * Fit the columns to the grid width (or params.width, as AG Grid's fitProvidedWidth),
   * within defaultMinWidth / defaultMaxWidth and per-column columnLimits.
   */
  sizeColumnsToFit(params?: number | { width?: number; defaultMinWidth?: number; defaultMaxWidth?: number; columnLimits?: Array<{ key: string | Column<T>; minWidth?: number; maxWidth?: number }> }): void {
    const p = typeof params === 'number' ? { width: params } : params ?? {};
    const cols = this.displayedCols;
    const lim = new Map((p.columnLimits ?? []).map((l) => [typeof l.key === 'string' ? l.key : l.key.colId, l]));
    let avail = (p.width ?? this.viewportWidth() - 2) - cols.filter((c) => c.colDef.suppressSizeToFit).reduce((s, c) => s + c.actualWidth, 0);
    let free = cols.filter((c) => !c.colDef.suppressSizeToFit);
    const out = new Map<string, number>();
    // columns that hit their min/max are fixed at that width, and the rest share what is left
    for (let pass = 0; pass < 10 && free.length && avail > 0; pass++) {
      const total = free.reduce((s, c) => s + c.actualWidth, 0);
      if (!total) break;
      const clamped: Column<T>[] = [];
      for (const c of free) {
        const want = (c.actualWidth * avail) / total;
        const l = lim.get(c.colId);
        const got = clampWidth(want, { ...c.colDef, minWidth: l?.minWidth ?? c.colDef.minWidth ?? p.defaultMinWidth, maxWidth: l?.maxWidth ?? c.colDef.maxWidth ?? p.defaultMaxWidth });
        out.set(c.colId, got);
        if (got !== Math.round(want) && Math.abs(got - want) >= 1) clamped.push(c);
      }
      if (!clamped.length) break;
      for (const c of clamped) avail -= out.get(c.colId)!;
      free = free.filter((c) => !clamped.includes(c));
    }
    if (!out.size) return;
    this.setColumnWidths([...out].map(([key, newWidth]) => ({ key, newWidth })));
  }

  getColumnState(): ColumnState[] {
    const sortCols = this.getSortColumns();
    return this.allColumnsIncludingAuto().map((c) => ({
      colId: c.colId,
      width: c.actualWidth,
      hide: !c.visible,
      pinned: c.pinned,
      sort: c.sort,
      sortIndex: c.sort ? sortCols.indexOf(c) : null,
      rowGroup: c.rowGroupActive,
      rowGroupIndex: c.rowGroupActive ? c.rowGroupIndex : null,
      flex: c.flex,
      aggFunc: typeof c.aggFunc === 'string' ? c.aggFunc : null,
      ...(c.showValuesAs ? { showValuesAs: c.showValuesAs } : {}),
      sortType: c.sort ? c.sortType : null,
      valueIndex: c.valueActive || c.aggFunc ? c.valueIndex : null,
      pivot: c.pivotActive,
      pivotIndex: c.pivotActive ? c.pivotIndex : null,
      pivotSort: c.pivotSort,
      ...(c.colDef.headerName !== c.userColDef.headerName && c.colDef.headerName != null ? { headerName: c.colDef.headerName } : {}),
    }));
  }

  applyColumnState(params: ApplyColumnStateParams): boolean {
    const { state = [], applyOrder, defaultState } = params;
    let ok = true;
    if (defaultState) {
      for (const c of this.columns) this.applyOneState(c, { colId: c.colId, ...defaultState });
    }
    for (const s of state) {
      if (s.colId === AUTO_GROUP_COL_ID || s.colId.startsWith(`${AUTO_GROUP_COL_ID}-`)) {
        const auto = this.autoGroupCols.find((c) => c.colId === s.colId);
        if (auto) this.applyOneState(auto, s);
        continue;
      }
      const c = this.getColumn(s.colId);
      if (!c) {
        ok = false;
        continue;
      }
      this.applyOneState(c, s);
    }
    if (applyOrder) {
      const order = new Map(state.map((s, i) => [s.colId, i]));
      this.columns.sort((a, b) => (order.get(a.colId) ?? 1e9) - (order.get(b.colId) ?? 1e9));
    }
    const groups = this.columns.filter((c) => c.rowGroupActive).sort((a, b) => (a.rowGroupIndex ?? 0) - (b.rowGroupIndex ?? 0));
    groups.forEach((c, i) => (c.rowGroupIndex = i));
    this.ensureAutoGroupColumn();
    this.clientModel.invalidateQuickFilter();
    this.refreshModel();
    this.dispatch('sortChanged', { source: 'columnState' });
    this.dispatch('displayedColumnsChanged');
    return ok;
  }

  private applyOneState(c: Column<T>, s: Partial<ColumnState>): void {
    if (s.width != null) c.actualWidth = clampWidth(s.width, c.colDef);
    if (s.hide != null) c.visible = !s.hide;
    if (s.pinned !== undefined) c.pinned = s.pinned;
    if (s.sort !== undefined) c.sort = s.sort;
    if (s.sortIndex !== undefined) c.sortIndex = s.sortIndex;
    if (s.rowGroup !== undefined) c.rowGroupActive = !!s.rowGroup;
    if (s.rowGroupIndex !== undefined) c.rowGroupIndex = s.rowGroupIndex;
    if (s.flex !== undefined) c.flex = s.flex;
    if (s.aggFunc !== undefined) c.aggFunc = s.aggFunc;
    if (s.showValuesAs !== undefined) c.showValuesAs = s.showValuesAs == null || s.showValuesAs === 'value' ? null : (s.showValuesAs as ShowValuesAs);
    if (s.sortType !== undefined) c.sortType = s.sortType === 'absolute' ? 'absolute' : 'default';
    if (s.valueIndex !== undefined) c.valueIndex = s.valueIndex;
    if (s.pivot !== undefined && s.pivot !== null) c.pivotActive = !!s.pivot;
    if (s.pivotIndex !== undefined) {
      c.pivotIndex = s.pivotIndex;
      if (s.pivotIndex != null) c.pivotActive = true;
    }
    if (s.pivotSort !== undefined) c.pivotSort = s.pivotSort;
    if (s.headerName != null) c.colDef = { ...c.colDef, headerName: s.headerName };
  }

  resetColumnState(): void {
    this.buildColumns(this.options.columnDefs ?? this.inferredDefs ?? []);
    this.applyColumnState({ state: this.initialColumnState, applyOrder: true });
    this.dispatch('columnsReset', { source: 'api' } as Partial<GridEvent<T>>);
  }

  /* ======================================================================
   * Values
   * ==================================================================== */

  private pendingKey(node: RowNode<T>, colId: string): string {
    return `${node.id}\u0001${colId}`;
  }

  /** Set while reading committed values (node.getDataValue(col, 'data')): pending batch edits are ignored. */
  private committedOnly = false;
  valueOf(col: Column<T>, node: RowNode<T>, depth = 0): unknown {
    if (node.stub) return undefined;
    if (col.isRowNumber) return node.rowPinned || node.rowIndex == null ? null : this.rowNumberOf(node.rowIndex);
    if (node.group && (node.data === undefined || node.filler)) {
      if (col.showRowGroup) return col.showRowGroup === node.field ? node.key : this.openParentAt(node, col)?.key ?? undefined;
      if (col.displaysGroups || col.colId === node.field) return node.key;
      return node.aggData?.[col.colId];
    }
    // showOpenedGroup: a data row shows the group it is in (in the group column for that level)
    if (this.options.showOpenedGroup && !node.group && node.parent && (col.showRowGroup || col.isAutoGroup) && !this.options.treeData) {
      if (col.showRowGroup) {
        for (let p: RowNode<T> | null = node.parent; p; p = p.parent) if (p.field === col.showRowGroup) return p.key ?? undefined;
        return undefined;
      }
      return node.parent.key ?? undefined;
    }
    if (col.showRowGroup) return this.openParentAt(node, col)?.key ?? undefined;
    if (col.isAutoGroup || (col.displaysGroups && node.group)) return node.key ?? undefined;
    const def = col.colDef;
    if (this.pending.size && !this.committedOnly) {
      const p = this.pending.get(this.pendingKey(node, col.colId));
      if (p) return this.isFormulaText(p.value, col) ? this.evalCellFormula(p.value as string, node, depth) : p.value;
    }
    // cellFormulas: a value such as "=price*qty" or "=SUM(C1:C10)" is worked out
    if ((this.options.cellFormulas || this.options.enableCellExpressions || def.allowFormula) && def.field && !def.valueGetter && !def.formula) {
      // gridOptions.formulaDataSource keeps formulas outside the row data
      const kept = this.options.formulaDataSource ? this.dataSourceFormula(col, node) : undefined;
      if (kept) return this.evalCellFormula(kept, node, depth, col);
      const raw = getPath(node.data, def.field);
      if (this.isFormulaText(raw, col)) return this.evalCellFormula(raw as string, node, depth, col);
    }
    // AG Grid expression strings ("data.price * data.qty", "getValue('a') + 1") run as expressions;
    // other strings ("price * qty") are Aurum formulas over field names
    const getValue = (field: string) => {
      const other = this.colById.get(field);
      return other && other !== col && depth < 8 ? this.valueOf(other, node, depth + 1) : getPath(node.data, field);
    };
    if (typeof def.valueGetter === 'string' && !def.formula && isAgExpression(def.valueGetter)) {
      try {
        return compileExpression(def.valueGetter)({ data: node.data, node, colDef: def, column: col, api: this, context: this.options.context, getValue });
      } catch {
        return '#ERR';
      }
    }
    const formula = def.formula ?? def.calculatedExpression ?? (typeof def.valueGetter === 'string' ? def.valueGetter : undefined);
    if (formula) {
      if (depth > 8) return null;
      try {
        return compileFormula(formula)((ref) => {
          const other = this.colById.get(ref);
          if (other && other !== col) return this.valueOf(other, node, depth + 1);
          return getPath(node.data, ref);
        });
      } catch {
        return '#ERR';
      }
    }
    if (typeof def.valueGetter === 'function') {
      // gridOptions.valueCache: a valueGetter runs once per row and column until the data changes
      if (this.options.valueCache) {
        let m = this.valueCacheMap.get(node);
        if (m?.has(col.colId)) return m.get(col.colId);
        const v = this.runValueGetter(col, node, depth);
        if (!m) this.valueCacheMap.set(node, (m = new Map()));
        m.set(col.colId, v);
        return v;
      }
      return this.runValueGetter(col, node, depth);
    }
    return def.field ? getPath(node.data, def.field, !!this.options.suppressFieldDotNotation) : undefined;
  }

  private valueCacheMap = new WeakMap<RowNode<T>, Map<string, unknown>>();
  /** valueCache: data changed, so cached values go (unless valueCacheNeverExpires). */
  private dataChangedForCache(): void {
    if (this.options.valueCache && !this.options.valueCacheNeverExpires) this.valueCacheMap = new WeakMap();
  }
  private runValueGetter(col: Column<T>, node: RowNode<T>, depth: number): unknown {
    const def = col.colDef;
    {
      return (def.valueGetter as (p: ValueGetterParams<T>) => unknown)({
        data: node.data, node, colDef: def, column: col, api: this,
        getValue: (field: string) => {
          const other = this.colById.get(field);
          return other && other !== col && depth < 8 ? this.valueOf(other, node, depth + 1) : getPath(node.data, field);
        },
      });
    }
  }

  /* ---------------- cell formulas (gridOptions.cellFormulas) ---------------- */

  private isFormulaText(v: unknown, col?: Column<T> | null): boolean {
    return (!!this.options.cellFormulas || !!this.options.enableCellExpressions || !!col?.colDef.allowFormula) && typeof v === 'string' && v.length > 1 && v[0] === '=';
  }

  /** True if the cell holds a formula (its data value starts with "="). */
  isFormulaCell(node: RowNode<T>, colId: string): boolean {
    const col = this.getColumn(colId);
    return !!col?.colDef.field && this.isFormulaText(getPath(node.data, col.colDef.field, !!this.options.suppressFieldDotNotation), col);
  }

  /** The formula text of a cell ("=A1+B1"), or null. */
  getCellFormula(node: RowNode<T>, colId: string): string | null {
    const col = this.getColumn(colId);
    const kept = col && this.options.formulaDataSource ? this.dataSourceFormula(col, node) : undefined;
    if (kept) return kept;
    const raw = col?.colDef.field ? getPath(node.data, col.colDef.field, !!this.options.suppressFieldDotNotation) : undefined;
    return this.isFormulaText(raw, col) ? (raw as string) : null;
  }

  /** The columns A, B, C… of A1 references: the grid's columns in definition order. */
  private formulaColumns(): Column<T>[] {
    return this.columns;
  }

  /** The A1 address of a cell, e.g. "C4" (row = position in rowData, which sorting doesn't change). */
  getCellAddress(node: RowNode<T>, colId: string): string | null {
    const ci = this.formulaColumns().findIndex((c) => c.colId === colId);
    if (ci < 0 || node.data === undefined || node.group) return null;
    return `${columnLetter(ci)}${node.sourceIndex + 1}`;
  }

  /** The column whose formula is being worked out (for formulaFuncs params). */
  private formulaCurrentCol: Column<T> | null = null;

  private evalCellFormula(src: string, node: RowNode<T>, depth: number, column?: Column<T>): unknown {
    if (column) this.formulaCurrentCol = column;
    if (depth > 16) return '#CYCLE!';
    const cols = this.formulaColumns();
    const cellAt = (ref: string): { node: RowNode<T>; col: Column<T> } | null => {
      const a = parseA1(ref);
      if (!a) return null;
      const col = cols[a.col];
      const row = this.clientModel.leaves[a.row - 1];
      return col && row ? { node: row, col } : null;
    };
    const resolve = (ref: string): unknown => {
      const other = this.colById.get(ref);
      if (other && !other.isAutoGroup && !other.isRowNumber) return this.valueOf(other, node, depth + 1);
      const a1 = parseA1(ref);
      if (a1) {
        const c = cellAt(ref);
        return c ? this.valueOf(c.col, c.node, depth + 1) : '#REF!';
      }
      const v = getPath(node.data, ref);
      return v === undefined ? '#NAME?' : v;
    };
    const resolveRange = (from: string, to: string): unknown[] => {
      const a = parseA1(from);
      const b = parseA1(to);
      if (!a || !b) throw new FormulaError('Bad range');
      const out: unknown[] = [];
      for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r++) {
        const row = this.clientModel.leaves[r - 1];
        if (!row) continue;
        for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c++) {
          const col = cols[c];
          if (col) out.push(this.valueOf(col, row, depth + 1));
        }
      }
      return out;
    };
    try {
      // gridOptions.formulaFuncs: your functions, by name
      const v = compileFormula(src, this.options.formulaFuncs as FormulaFuncs | undefined)(resolve, resolveRange, { row: node, column: this.formulaCurrentCol });
      return typeof v === 'number' && !Number.isFinite(v) ? '#NUM!' : v;
    } catch (err) {
      return err instanceof FormulaError && /Unknown function/.test(err.message) ? '#NAME?' : '#ERROR!';
    }
  }

  private formulaAssistCleanup: (() => void) | null = null;

  /**
   * The formula editor: under a cell being edited it shows the cell's address, the result (or the error)
   * as you type, and suggestions for functions and columns; Tab or a click inserts a suggestion.
   */
  private attachFormulaAssist(input: HTMLInputElement, col: Column<T>, node: RowNode<T>): void {
    this.formulaAssistCleanup?.();
    const panel = h('div', { class: 'agr-formula-assist', role: 'status', 'aria-live': 'polite', hidden: true });
    const head = h('div', { class: 'agr-formula-head' });
    const list = h('div', { class: 'agr-formula-suggestions', role: 'listbox', 'aria-label': this.t('formulaSuggestions', 'Suggestions') });
    panel.append(head, list);
    this.eRoot.append(panel);
    let suggestions: Array<{ insert: string; label: string; hint: string }> = [];
    const address = this.getCellAddress(node, col.colId);
    const place = () => {
      const r = input.getBoundingClientRect();
      const root = this.eRoot.getBoundingClientRect();
      panel.style.left = `${Math.round(r.left - root.left)}px`;
      panel.style.top = `${Math.round(r.bottom - root.top + 2)}px`;
    };
    const tokenAtCaret = () => {
      const pos = input.selectionStart ?? input.value.length;
      const m = /[A-Za-z_][A-Za-z0-9_.]*$/.exec(input.value.slice(0, pos));
      return m ? { word: m[0], start: pos - m[0].length, end: pos } : null;
    };
    const insert = (text: string) => {
      const tok = tokenAtCaret();
      const pos = input.selectionStart ?? input.value.length;
      const start = tok ? tok.start : pos;
      input.value = input.value.slice(0, start) + text + input.value.slice(pos);
      const caret = start + text.length - (text.endsWith('()') ? 1 : 0);
      input.setSelectionRange?.(caret, caret);
      update();
      input.focus();
    };
    const update = () => {
      const text = input.value;
      if (!text.startsWith('=')) {
        panel.hidden = true;
        return;
      }
      panel.hidden = false;
      let result: string;
      try {
        compileFormula(text);
        const v = this.evalCellFormula(text, node, 0);
        result = isFormulaError(v) ? String(v) : `= ${formatDefault(v)}`;
      } catch (err) {
        result = this.t('formulaError', 'Formula error: {0}', [(err as Error).message]);
      }
      head.replaceChildren(
        h('span', { class: 'agr-formula-address', text: address ?? '' }),
        h('span', { class: 'agr-formula-result', text: result }),
      );
      const tok = tokenAtCaret();
      suggestions = [];
      if (tok && tok.word.length >= 1) {
        const w = tok.word.toLowerCase();
        for (const f of FORMULA_FUNCTIONS) if (f.name.toLowerCase().startsWith(w)) suggestions.push({ insert: `${f.name}()`, label: f.syntax, hint: this.t(`fn_${f.name}`, f.description) });
        this.formulaColumns().forEach((c, i) => {
          if (c.colId.toLowerCase().startsWith(w) || c.headerName.toLowerCase().startsWith(w)) suggestions.push({ insert: c.colId, label: c.colId, hint: `${columnLetter(i)} · ${c.headerName}` });
        });
        suggestions = suggestions.slice(0, 8);
      }
      list.replaceChildren(...suggestions.map((sg, i) => {
        const item = h('div', { class: `agr-formula-item ${i === 0 ? 'is-first' : ''}`, role: 'option' }, [h('code', { text: sg.label }), h('span', { class: 'agr-muted', text: sg.hint })]);
        item.addEventListener('mousedown', (e) => {
          e.preventDefault();
          insert(sg.insert);
        });
        return item;
      }));
      list.hidden = !suggestions.length;
      place();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && suggestions.length && !panel.hidden) {
        e.preventDefault();
        e.stopImmediatePropagation();
        insert(suggestions[0].insert);
      }
    };
    input.addEventListener('input', update);
    input.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow')) update(); });
    input.addEventListener('keydown', onKey, true);
    const cleanup = () => {
      panel.remove();
      input.removeEventListener('input', update);
      input.removeEventListener('keydown', onKey, true);
      if (this.formulaAssistCleanup === cleanup) this.formulaAssistCleanup = null;
    };
    input.addEventListener('blur', () => setTimeout(() => { if (!input.isConnected || document.activeElement !== input) cleanup(); }, 0));
    this.formulaAssistCleanup = cleanup;
    setTimeout(update, 0);
  }

  /* ---------------- calculated columns (enableCalculatedColumns) ---------------- */

  /** Add a column worked out from a formula over the row, e.g. "price * qty". Returns its colId. */
  addCalculatedColumn(def: { headerName: string; formula: string; colId?: string; type?: string; valueFormatter?: ColDef<T>['valueFormatter'] }): string {
    compileFormula(def.formula); // throws FormulaError on a bad formula
    const used = new Set(this.allColumnsIncludingAuto().map((c) => c.colId));
    let colId = def.colId ?? `calc_${def.headerName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'column'}`;
    for (let n = 2; used.has(colId); n++) colId = `${def.colId ?? 'calc'}_${n}`;
    const colDef: ColDef<T> = { colId, headerName: def.headerName, formula: def.formula, calculated: true, type: def.type ?? 'numericColumn', valueFormatter: def.valueFormatter };
    this.setColumnDefs([...this.getColumnDefs(), colDef]);
    this.logAudit({ action: 'edit', colId, detail: `calculated column: ${def.formula}` });
    this.dispatch('calculatedColumnCreated', { column: this.getColumn(colId), colId, expression: def.formula, source: 'api' } as Partial<GridEvent<T>>);
    return colId;
  }

  /** Change a calculated column's name or formula. */
  updateCalculatedColumn(colId: string, patch: { headerName?: string; formula?: string }): boolean {
    if (patch.formula != null) compileFormula(patch.formula);
    let found = false;
    const walk = (list: AnyColDef<T>[]): AnyColDef<T>[] => list.map((d) => {
      if ('children' in d) return { ...d, children: walk((d as ColGroupDef<T>).children) };
      const cd = d as ColDef<T>;
      if ((cd.colId ?? cd.field) !== colId || (!cd.formula && cd.calculatedExpression == null)) return d;
      found = true;
      const key = cd.calculatedExpression != null ? 'calculatedExpression' : 'formula';
      return { ...cd, ...(patch.headerName != null ? { headerName: patch.headerName } : {}), ...(patch.formula != null ? { [key]: patch.formula } : {}) };
    });
    const next = walk(this.getColumnDefs());
    if (found) {
      this.setColumnDefs(next);
      this.dispatch('calculatedColumnChanged', { column: this.getColumn(colId), colId, source: 'api' } as Partial<GridEvent<T>>);
      if (patch.formula != null) this.dispatch('calculatedColumnExpressionChanged', { column: this.getColumn(colId), colId, expression: patch.formula, source: 'api' } as Partial<GridEvent<T>>);
    }
    return found;
  }

  removeCalculatedColumn(colId: string): boolean {
    let found = false;
    const walk = (list: AnyColDef<T>[]): AnyColDef<T>[] => list
      .filter((d) => {
        if ('children' in d) return true;
        const cd = d as ColDef<T>;
        const hit = (cd.colId ?? cd.field) === colId && (!!cd.calculated || cd.calculatedExpression != null);
        if (hit) found = true;
        return !hit;
      })
      .map((d) => ('children' in d ? { ...d, children: walk((d as ColGroupDef<T>).children) } : d));
    const next = walk(this.getColumnDefs());
    if (found) {
      this.setColumnDefs(next);
      this.dispatch('calculatedColumnRemoved', { colId, source: 'api' } as Partial<GridEvent<T>>);
    }
    return found;
  }

  /** AG Grid: open the calculated-column dialog for a column (edit, or view when read-only). */
  openCalculatedColumnDialog(colKey: string | Column<T>): void {
    const col = typeof colKey === 'string' ? this.getColumn(colKey) : colKey;
    if (!col || (!col.colDef.calculated && col.colDef.calculatedExpression == null)) return;
    this.showCalculatedColumnEditor(col.colId);
  }
  /** AG Grid: open the dialog to add a calculated column. */
  openAddCalculatedColumnDialog(): void {
    this.showCalculatedColumnEditor();
  }
  /** AG Grid: work out every calculated column again (e.g. after your formulaFuncs changed). */
  refreshCalculatedColumns(): void {
    this.pctCache.clear();
    this.clientModel.invalidateQuickFilter();
    this.refreshModel();
  }

  /** The "Add / edit calculated column" dialog. */
  showCalculatedColumnEditor(colId?: string, anchor?: HTMLElement): void {
    const existing = colId ? this.getColumn(colId) : undefined;
    const name = h('input', { class: 'agr-input', type: 'text', 'aria-label': this.t('columnName', 'Column name'), placeholder: this.t('columnName', 'Column name'), value: existing?.headerName ?? '' });
    const readOnly = !!existing?.colDef.calculatedColumnReadOnly;
    const formula = h('input', { class: 'agr-input agr-calc-formula', type: 'text', spellcheck: 'false', 'aria-label': this.t('formula', 'Formula'), placeholder: 'price * qty', value: existing?.colDef.formula ?? existing?.colDef.calculatedExpression ?? '', readonly: readOnly });
    if (readOnly) name.readOnly = true;
    const status = h('p', { class: 'agr-calc-status', role: 'status', 'aria-live': 'polite' });
    const refs = h('p', { class: 'agr-muted agr-calc-help', text: this.t('calcHelp', 'Use column ids and + − * / ^, e.g. ROUND(price * qty, 2). Functions: {0}', [FORMULA_FUNCTIONS.map((f) => f.name).join(', ')]) });
    const save = h('button', { type: 'button', class: 'agr-btn', text: existing ? this.t('save', 'Save') : this.t('addColumn', 'Add column') });
    const cancel = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: this.t('cancel', 'Cancel') });
    const first = this.getDisplayedRowAtIndex(0);
    const check = (): boolean => {
      const f = formula.value.trim();
      if (!f) {
        status.textContent = this.t('enterFormula', 'Enter a formula');
        status.className = 'agr-calc-status';
        return false;
      }
      try {
        const fn = compileFormula(f);
        let preview = '';
        if (first && first.data !== undefined) {
          const v = fn((ref) => {
            const c = this.colById.get(ref);
            return c ? this.valueOf(c, first) : getPath(first.data, ref);
          });
          preview = this.t('firstRowResult', 'First row: {0}', [formatDefault(v)]);
        }
        const unknown = [...f.matchAll(/[A-Za-z_][A-Za-z0-9_.]*/g)].map((m) => m[0])
          .filter((id) => !FORMULA_FUNCTIONS.some((fn2) => fn2.name === id.toUpperCase()) && !this.colById.has(id) && !(first?.data !== undefined && getPath(first.data, id) !== undefined));
        status.textContent = unknown.length ? this.t('unknownNames', 'Unknown names: {0}', [unknown.join(', ')]) : preview || this.t('formulaOk', 'Formula looks good');
        status.className = `agr-calc-status ${unknown.length ? 'is-warning' : 'is-ok'}`;
        this.dispatch('calculatedColumnValidationStateChanged', { colId: existing?.colId ?? null, valid: true, errors: unknown.length ? [status.textContent] : [] } as Partial<GridEvent<T>>);
        return true;
      } catch (err) {
        status.textContent = this.t('formulaError', 'Formula error: {0}', [(err as Error).message]);
        status.className = 'agr-calc-status is-error';
        this.dispatch('calculatedColumnValidationStateChanged', { colId: existing?.colId ?? null, valid: false, errors: [status.textContent] } as Partial<GridEvent<T>>);
        return false;
      }
    };
    formula.addEventListener('input', check);
    const close = () => this.popups.close();
    const submit = () => {
      if (readOnly) return close();
      if (!check()) return;
      const headerName = name.value.trim() || formula.value.trim();
      if (existing) this.updateCalculatedColumn(existing.colId, { headerName, formula: formula.value.trim() });
      else this.addCalculatedColumn({ headerName, formula: formula.value.trim() });
      close();
    };
    save.addEventListener('click', submit);
    cancel.addEventListener('click', close);
    for (const input of [name, formula]) input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') submit();
      if (e.key === 'Escape') close();
    });
    const content = h('div', { class: 'agr-calc-editor' }, [
      h('div', { class: 'agr-popup-title', text: readOnly ? this.t('viewCalculatedColumn', 'View calculated column') : existing ? this.t('editCalculatedColumn', 'Edit calculated column') : this.t('addCalculatedColumn', 'Add calculated column') }),
      h('label', { class: 'agr-calc-field' }, [h('span', { text: this.t('columnName', 'Column name') }), name]),
      h('label', { class: 'agr-calc-field' }, [h('span', { text: this.t('formula', 'Formula') }), formula]),
      status, refs,
      h('div', { class: 'agr-filter-actions' }, readOnly ? [cancel] : [cancel, save]),
    ]);
    this.popups.show(anchor ?? this.eHeader, content, { label: this.t('calculatedColumn', 'Calculated column'), restoreFocus: this.eViewport });
    if (existing) check();
    (existing ? formula : name).focus();
  }

  /** What an editor starts with: the formula text for formula cells, otherwise the value. */
  private editValueOf(col: Column<T>, node: RowNode<T>): unknown {
    const p = this.pending.get(this.pendingKey(node, col.colId));
    if (p && this.isFormulaText(p.value, col)) return p.value;
    return this.getCellFormula(node, col.colId) ?? this.valueOf(col, node);
  }

  formattedOf(col: Column<T>, node: RowNode<T>, override?: { value: unknown }): string {
    const value = override ? override.value : this.valueOf(col, node);
    // groupHideOpenParents: this row also shows the name of a hidden open group above it
    const hiddenParent = col.showRowGroup && !(node.group && node.field === col.showRowGroup) ? this.openParentAt(node, col) : null;
    if (hiddenParent) return this.formattedOf(col, hiddenParent);
    const isGroupKey = node.group && ((col.isAutoGroup && (!col.showRowGroup || col.showRowGroup === node.field)) || col.colId === node.field) && (node.data === undefined || node.filler);
    if (isGroupKey) {
      const groupCol = node.field ? this.colById.get(node.field) : null;
      if (groupCol?.hierarchyPart && value != null) return hierarchyPartLabel(String(value), groupCol.hierarchyPart);
      if (groupCol && groupCol !== col && groupCol.colDef.valueFormatter && !groupCol.colDef.groupInterval && node.allLeafChildren[0]) {
        try {
          return callable(groupCol.colDef.valueFormatter)!({
            value: this.valueOf(groupCol, node.allLeafChildren[0]), data: node.allLeafChildren[0].data, node, colDef: groupCol.colDef, column: groupCol, api: this,
          });
        } catch {
          return String(value ?? '');
        }
      }
      return value == null ? '' : String(value);
    }
    const fmt = callable(col.colDef.valueFormatter);
    let text: string;
    if (fmt) {
      try {
        text = fmt({ value, data: node.data, node, colDef: col.colDef, column: col, api: this });
      } catch {
        text = formatDefault(value);
      }
    } else if (col.dataType && (col.dataType.valueFormatter || !col.dataType.suppressDefaultProperties) && this.typeFormat(col, node, value) != null) {
      text = this.typeFormat(col, node, value)!;
    } else if (col.colDef.refData || Array.isArray(value)) {
      const ref = col.colDef.refData;
      const one = (v: unknown) => (ref && String(v) in ref ? ref[String(v)] : formatDefault(v));
      text = Array.isArray(value) ? value.map(one).join(', ') : one(value);
    } else text = formatDefault(value);
    if (col.showValuesAs && !col.masked && (typeof value === 'number' || typeof value === 'bigint')) {
      const pct = this.percentOf(col, node, Number(value));
      if (pct != null) return pct;
    }
    return col.masked && col.colDef.mask ? applyMask(col.colDef.mask, value, text) : text;
  }

  /** groupHideOpenParents: the hidden open group at this column's level whose name this row shows. */
  private openParentAt(node: RowNode<T>, col: Column<T>): RowNode<T> | null {
    if (!this.options.groupHideOpenParents || !col.showRowGroup) return null;
    const list = this.clientModel.openParentStarts.get(node.id);
    return list?.find((p) => p.field === col.showRowGroup) ?? null;
  }

  /* ---- Show Values As ---- */

  /** Show Values As: the transformed, formatted text for a cell (null to show the value as usual). */
  private percentOf(col: Column<T>, node: RowNode<T>, value: number): string | null {
    const sel = normaliseShowValuesAs(col.showValuesAs);
    if (!sel) return null;
    const def = { ...(this.options.defaultColDef?.showValuesAsDef ?? {}), ...(col.colDef.showValuesAsDef ?? {}) } as ShowValuesAsDef;
    const mode = resolveModes(def)[sel.type];
    if (!mode) return null;
    const sumOf = (key: string, compute: () => number) => {
      let v = this.pctCache.get(key);
      if (v === undefined) this.pctCache.set(key, (v = compute()));
      return v;
    };
    const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'bigint' ? Number(v) : 0);
    const leafTotal = (c: Column<T>, nodes: RowNode<T>[]) => nodes.reduce((sum, n) => sum + (n.data !== undefined && !n.filler ? num(this.rawValue(c, n)) : 0), 0);
    const root = this.clientModel.root;
    const colTotal = (c: Column<T>) => sumOf(`c\u0000${c.colId}`, () => (root.aggData && c.colId in root.aggData && c.aggFunc === 'sum' ? num(root.aggData[c.colId]) : leafTotal(c, this.getFilteredSortedLeaves())));
    // pivot result columns of the same value column (same row): row and parent-column totals
    const vc = (col.colDef.pivotValueColumn as Column<T> | null | undefined)?.colId;
    const pivotSiblings = (prefix: string[] | null) => this.columns.filter((c) => c.visible && !c.colDef.pivotTotalColumnIds && c.colDef.pivotKeys && (c.colDef.pivotValueColumn as Column<T> | null)?.colId === vc
      && (!prefix || prefix.every((k, i) => c.colDef.pivotKeys![i] === k)) && c.colDef.pivotKeys.length > 0);
    const rowVal = (c: Column<T>) => num(this.valueOf(c, node));
    const totals = {
      grandTotal: () => (vc ? sumOf(`gp\u0000${vc}`, () => pivotSiblings(null).reduce((s, c) => s + colTotal(c), 0)) : colTotal(col)),
      columnTotal: () => colTotal(col),
      rowTotal: () => (vc ? pivotSiblings(null).reduce((s, c) => s + rowVal(c), 0) : this.displayedCols.filter((c) => normaliseShowValuesAs(c.showValuesAs)?.type === sel.type).reduce((s, c) => s + rowVal(c), 0)),
      parentTotal: () => {
        const parent = node.parent;
        if (!parent || !parent.group) return colTotal(col);
        return sumOf(`p\u0000${col.colId}\u0000${parent.id}`, () => (parent.aggData && col.colId in parent.aggData ? num(parent.aggData[col.colId]) : leafTotal(col, parent.allLeafChildren)));
      },
      parentColumnTotal: () => {
        const keys = col.colDef.pivotKeys;
        if (!vc || !keys || keys.length < 2) return totals.rowTotal();
        return pivotSiblings(keys.slice(0, -1)).reduce((s, c) => s + rowVal(c), 0);
      },
    };
    let out: unknown;
    try {
      out = mode.transform ? mode.transform({ ...totals, rawValue: value, aggValue: value, node, column: col, params: sel.params ?? mode.params, api: this, context: this.options.context }) : value;
    } catch (err) {
      console.error('Aurum Grid: showValuesAs transform threw', err);
      return null;
    }
    const precision = sel.precision ?? def.precision ?? 2;
    if (mode.formatter) {
      return mode.formatter({ value: out, showValuesAsType: sel.type, rawValue: value, aggValue: value, precision, notApplicable: out == null, node, column: col, colDef: col.colDef, data: node.data, api: this });
    }
    if (out == null) return '';
    if (typeof out === 'number') {
      const isShare = BUILT_IN_SVA_MODES[sel.type as keyof typeof BUILT_IN_SVA_MODES] != null || mode.transformedDataType === 'number';
      return isShare ? `${(out * 100).toLocaleString(undefined, { maximumFractionDigits: precision, minimumFractionDigits: precision })}%` : out.toLocaleString(undefined, { maximumFractionDigits: precision });
    }
    return String(out);
  }

  /** The value without Show Values As (for totals). */
  private rawValue(col: Column<T>, node: RowNode<T>): unknown {
    return this.valueOf(col, node);
  }

  private popupLayer: HTMLElement | null = null;
  /** Where popups go: inside the grid, or under gridOptions.popupParent (in a layer that keeps the grid's theme). */
  private popupHost(): HTMLElement {
    const parent = this.options.popupParent;
    if (!parent) {
      this.popupLayer?.remove();
      this.popupLayer = null;
      return this.eRoot;
    }
    if (!this.popupLayer) this.popupLayer = h('div', {});
    this.popupLayer.className = `${this.eRoot.className} agr-popup-layer`;
    for (const k of Array.from(this.eRoot.style)) if (k.startsWith('--')) this.popupLayer.style.setProperty(k, this.eRoot.style.getPropertyValue(k));
    if (this.popupLayer.parentElement !== parent) parent.append(this.popupLayer);
    return this.popupLayer;
  }
  /** Context-menu gate shared by body, pinned rows and full-width rows: true when the grid's menu should open. */
  private contextMenuAllowed(e: MouseEvent): boolean {
    if (this.options.allowContextMenuWithControlKey && (e.ctrlKey || e.metaKey)) return false; // browser menu
    if (this.options.suppressContextMenu) {
      if (this.options.preventDefaultOnContextMenu) e.preventDefault();
      return false;
    }
    return true;
  }

  /** Show a column's values as a percentage ('value' or null shows the values themselves). */
  setColumnShowValuesAs(colId: string, mode: ShowValuesAs | { type: string; params?: unknown; precision?: number } | null): void {
    const col = this.getColumn(colId);
    if (!col) return;
    col.showValuesAs = mode == null || mode === 'value' || (typeof mode === 'object' && mode.type === 'value') ? null : (mode as ShowValuesAs);
    this.pctCache.clear();
    this.renderRows(true);
    this.renderTotalRow();
    this.dispatch('columnValueChanged', { column: col, colId, newValue: col.showValuesAs });
  }

  /** Lift (or re-apply) the mask on columns — e.g. when an authorised user clicks "Reveal". */
  setColumnsUnmasked(colIds: string[], unmasked = true): void {
    for (const id of colIds) {
      if (unmasked) this.unmasked.add(id);
      else this.unmasked.delete(id);
      const col = this.colById.get(id);
      if (!col?.colDef.mask) continue;
      col.masked = !unmasked;
      if (col.masked) {
        // masked columns can't be sorted or filtered
        if (col.sort) col.sort = null;
        if (this.filterModel[id]) delete this.filterModel[id];
      }
    }
    this.clientModel.invalidateQuickFilter();
    this.refreshModel({ keepRenderedContent: false });
    this.dispatch('displayedColumnsChanged');
  }

  isColumnMasked(colId: string): boolean {
    return !!this.colById.get(colId)?.masked;
  }

  getCellFormatted(node: RowNode<T>, colId: string): string {
    const col = this.getColumn(colId);
    return col ? this.formattedOf(col, node) : '';
  }

  /** The cell's value. For a masked column this is the masked text, so no feature can leak it. */
  /** AG Grid form getCellValue({ rowNode, colKey, useFormatter }), or getCellValue(node, colId). */
  getCellValue(params: RowNode<T> | { rowNode: RowNode<T>; colKey: string | Column<T>; useFormatter?: boolean; from?: 'edit' | 'data' | 'batch' }, colId?: string): unknown {
    const p = params instanceof RowNode ? { rowNode: params, colKey: colId!, useFormatter: false } : params;
    const col = typeof p.colKey === 'string' ? this.getColumn(p.colKey) : p.colKey;
    if (!col || !p.rowNode) return undefined;
    if (p.useFormatter || col.masked) return this.formattedOf(col, p.rowNode);
    const from = (p as { from?: string }).from;
    if (from === 'edit' || from === 'batch') {
      // 'edit': the open editor's value first; both: a pending (batch) edit, else the committed value
      const ed = this.editing;
      if (from === 'edit' && ed && ed.node === p.rowNode && ed.col === col) {
        try {
          const raw = ed.comp ? ed.comp.getValue() : ed.input?.value;
          if (ed.comp) return raw;
          const r = this.prepareValue(p.rowNode, col, raw);
          return r.ok ? r.value : raw;
        } catch {
          /* fall through to the committed value */
        }
      }
      const pend = this.pending.get(this.pendingKey(p.rowNode, col.colId));
      if (pend) return pend.value;
    }
    return this.valueOf(col, p.rowNode);
  }

  isCellEditable(col: Column<T>, node: RowNode<T>): boolean {
    if (node.group && node.data === undefined) return this.isGroupCellEditable(col, node);
    if (node.stub || node.detail || col.isAutoGroup || col.isRowNumber || col.colDef.formula || col.colDef.calculatedExpression != null || col.masked) return false;
    const e = col.colDef.editable;
    if (typeof e === 'function') return !!e({ value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this });
    return !!e;
  }

  /* ---- aggregation editing (colDef.groupRowEditable) ---- */

  /** enableGroupEdit: the grouped column behind a group row's key cell, when its rows can be edited. */
  private groupKeyColumn(col: Column<T>, node: RowNode<T>): Column<T> | null {
    if (!this.options.enableGroupEdit || !node.group || node.footer || !node.field) return null;
    const keyCol = this.getColumn(node.field);
    if (!keyCol || !(col.isAutoGroup || col === keyCol)) return null;
    const first = this.groupLeaves(node)[0];
    return first && this.isCellEditable(keyCol, first) ? keyCol : null;
  }

  private isGroupCellEditable(col: Column<T>, node: RowNode<T>): boolean {
    if (this.groupKeyColumn(col, node)) return true;
    const e = col.colDef.groupRowEditable;
    if (!e || col.isAutoGroup || col.masked || node.stub || this.infiniteModel) return false;
    if (!this.groupDistribution(col)) return false; // groupRowValueSetter rules (count / min / max / first / last need a strategy)
    try {
      return typeof e === 'function' ? !!e({ node, colDef: col.colDef }) : true;
    } catch {
      return false;
    }
  }

  /** Every data row under a group (after filtering). */
  private groupLeaves(node: RowNode<T>): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    const walk = (list: RowNode<T>[]) => {
      for (const c of list) {
        if (c.data !== undefined && !c.filler && !c.detail) out.push(c);
        if (c.childrenAfterFilter.length) walk(c.childrenAfterFilter);
      }
    };
    walk((node.sibling ?? node).childrenAfterFilter);
    return out;
  }

  /** Editing a group's aggregate spreads the change over its rows, as one undo step. */
  private setGroupValue(node: RowNode<T>, col: Column<T>, raw: unknown, source: string): boolean {
    // enableGroupEdit: a new group key is written to every row of the group (one undo step)
    const keyCol = this.groupKeyColumn(col, node);
    if (keyCol) {
      const leaves = this.groupLeaves(node);
      const res = this.setCellValues(leaves.map((n) => ({ node: n, colId: keyCol.colId, value: raw })), source === 'edit' ? 'groupEdit' : source);
      return res.applied > 0;
    }
    if (!this.isGroupCellEditable(col, node)) return false;
    const group = node.sibling ?? node;
    const how = this.groupDistribution(col);
    if (!how) return false;
    const oldValue = this.valueOf(col, group);
    let newValue: unknown = raw;
    if (typeof raw === 'string' && (col.isNumeric || col.aggFunc)) {
      const t = raw.replace(/,/g, '').trim();
      newValue = t === '' ? null : Number(t);
      if (newValue != null && Number.isNaN(newValue)) {
        this.rejectEdit(node, col, raw, this.t('enterValidNumber', 'Enter a valid number'));
        return false;
      }
    }
    const valueChanged = !this.valuesEqual(col, oldValue, newValue);
    const kidsOf = (g: RowNode<T>) => (col.aggFunc
      ? this.nodeAggregatedChildren(g, col.colId, false)
      : g.childrenAfterFilter.filter((c) => !c.filler && !c.detail && !c.footer));
    const params = (g: RowNode<T>, nv: unknown, ov: unknown) => ({
      api: this as GridApi<T>, context: this.options.context, column: col, colDef: col.colDef, oldValue: ov, newValue: nv, node: g, data: g.data,
      eventSource: source, valueChanged: !this.valuesEqual(col, ov, nv), aggregatedChildren: kidsOf(g),
      // Aurum's earlier callback shape
      leaves: this.groupLeaves(g), aggFunc: col.aggFunc,
    });
    if ('fn' in how) {
      try {
        const out = (how.fn as (p: unknown) => unknown)(params(group, newValue, oldValue));
        if (Array.isArray(out)) {
          if (!out.length) return false;
          const res = this.setCellValues(out.map((c: { node: RowNode<T>; value: unknown }) => ({ node: c.node, colId: col.colId, value: c.value })), source === 'edit' ? 'aggregateEdit' : source, { ignoreEditable: true });
          this.refreshModel();
          return res.applied > 0;
        }
        this.refreshModel();
        return out !== false;
      } catch (err) {
        console.error('Aurum Grid: groupRowValueSetter threw', err);
        return false;
      }
    }
    if (!valueChanged) return false;
    // distribute down the tree: group children get their share and pass it on; data rows are written
    const writes: Array<{ node: RowNode<T>; value: unknown }> = [];
    const customWrites: Array<() => boolean> = [];
    const readKid = (k: RowNode<T>, g: RowNode<T>) => (how.getValue ? how.getValue({ ...params(g, newValue, oldValue), node: k, groupParams: params(g, newValue, oldValue) }) : this.valueOf(col, k));
    const spread = (g: RowNode<T>, nv: unknown, ov: unknown) => {
      const kids = kidsOf(g);
      if (!kids.length) return;
      const values = this.distributeValues(how.strategy, col.aggFunc, kids.map((k) => readKid(k, g)), nv, ov, how.precision);
      kids.forEach((k, i) => {
        const v = values[i];
        if (k.group && (k.data === undefined || k.filler)) spread(k, v, this.valueOf(col, k));
        else if (how.setValue) {
          const p = { ...params(g, nv, ov), node: k, groupParams: params(g, nv, ov), value: v };
          customWrites.push(() => !!how.setValue!(p));
        } else writes.push({ node: k, value: v });
      });
    };
    spread(group, newValue, oldValue);
    let applied = 0;
    if (writes.length) applied += this.setCellValues(writes.map((c) => ({ node: c.node, colId: col.colId, value: c.value })), source === 'edit' ? 'aggregateEdit' : source, { ignoreEditable: true }).applied;
    for (const w of customWrites) if (w()) applied++;
    this.refreshModel();
    return applied > 0;
  }

  /**
   * colDef.groupRowValueSetter resolved for this column's aggFunc (AG Grid rules): a strategy with its
   * options, your function, or null when the group cell can't be edited.
   */
  private groupDistribution(col: Column<T>): ({ strategy: 'uniform' | 'percentage' | 'increment' | 'overwrite'; precision?: number | false; getValue?: (p: unknown) => unknown; setValue?: (p: unknown) => boolean }) | { fn: unknown } | null {
    type Entry = unknown;
    const agg = typeof col.aggFunc === 'string' ? col.aggFunc : col.aggFunc ? '__custom' : null;
    const BUILT_IN = ['sum', 'avg', 'count', 'min', 'max', 'first', 'last'];
    const builtin = (enableCustom: boolean): string | null => {
      if (agg == null) return 'overwrite';
      if (agg === 'sum') return 'uniform';
      if (agg === 'avg') return 'overwrite';
      if (BUILT_IN.includes(agg)) return null;
      return enableCustom ? 'overwrite' : null;
    };
    const setter = col.colDef.groupRowValueSetter as Entry;
    if (typeof setter === 'function') return { fn: setter };
    if (setter === false || setter === null) return null;
    const outer = (setter && typeof setter === 'object' ? setter : {}) as { distribution?: Entry; default?: Entry; precision?: number | false; getValue?: (p: unknown) => unknown; setValue?: (p: unknown) => boolean };
    let entry: Entry;
    if (setter === undefined || setter === true) entry = builtin(setter === true);
    else {
      const d = outer.distribution;
      if (typeof d === 'string') entry = d;
      else if (d === false || d === null) entry = null;
      else if (d === true) entry = builtin(true);
      else if (d === undefined) entry = outer.default !== undefined ? (agg && BUILT_IN.includes(agg) && builtin(false) ? builtin(false) : outer.default) : builtin(false);
      else {
        const rec = d as Record<string, Entry>;
        const key = agg ?? '';
        entry = key in rec ? rec[key] : outer.default !== undefined ? outer.default : builtin(false);
      }
    }
    if (entry === true) entry = builtin(true);
    if (entry == null || entry === false) return null;
    if (typeof entry === 'function') return { fn: entry };
    const inner = (typeof entry === 'object' ? entry : { distribution: entry }) as { distribution?: Entry; precision?: number | false; getValue?: (p: unknown) => unknown; setValue?: (p: unknown) => boolean };
    let strategy = inner.distribution;
    if (strategy === true || strategy === undefined) strategy = builtin(true);
    if (typeof strategy !== 'string' || !['uniform', 'percentage', 'increment', 'overwrite'].includes(strategy)) return null;
    const ep = col.colDef.cellEditorParams as { precision?: number; step?: number } | undefined;
    const auto = ep?.precision != null ? ep.precision : ep?.step != null && Number.isInteger(ep.step) ? 0 : undefined;
    const precision = inner.precision !== undefined ? inner.precision : outer.precision !== undefined ? outer.precision : auto;
    return { strategy: strategy as 'uniform', precision, getValue: inner.getValue ?? outer.getValue, setValue: inner.setValue ?? outer.setValue };
  }

  /** The children's new values for one distribution step (rounded with the remainder spread so a sum still adds up). */
  private distributeValues(strategy: string, aggFunc: unknown, current: unknown[], nv: unknown, ov: unknown, precision?: number | false): unknown[] {
    const n = current.length;
    if (strategy === 'overwrite' || typeof nv !== 'number') return current.map(() => nv);
    const cur = current.map((v) => Number(v) || 0);
    const isSum = aggFunc === 'sum';
    const old = typeof ov === 'number' ? ov : cur.reduce((a, b) => a + b, 0);
    let out: number[];
    if (strategy === 'percentage') {
      const total = isSum ? cur.reduce((a, b) => a + b, 0) : old;
      out = total ? cur.map((v) => (v * nv) / total) : cur.map(() => (isSum ? nv / n : nv));
    } else if (strategy === 'increment') {
      const delta = nv - old;
      out = cur.map((v) => v + (isSum ? delta / n : delta));
    } else out = cur.map(() => (isSum ? nv / n : nv)); // uniform
    if (precision === false || precision == null) return out;
    const f = 10 ** precision;
    if (!isSum) return out.map((v) => Math.round(v * f) / f);
    // largest remainder: round down, then hand the missing units to the biggest fractions
    const scaled = out.map((v) => v * f);
    const floors = scaled.map(Math.floor);
    let missing = Math.round(nv * f) - floors.reduce((a, b) => a + b, 0);
    const order = scaled.map((v, i) => [v - floors[i], i] as const).sort((a, b) => b[0] - a[0]);
    for (const [, i] of order) {
      if (missing <= 0) break;
      floors[i]++;
      missing--;
    }
    return floors.map((v) => v / f);
  }

  getDistinctValues(col: Column<T>): Array<{ value: unknown; label: string }> {
    const explicit = col.colDef.filterParams?.values;
    const seen = new Map<string, { value: unknown; label: string }>();
    const src = explicit ? explicit.map((v) => ({ v })) : this.clientModel.leaves.map((n) => ({ n }));
    for (const item of src) {
      if (seen.size >= 2000) break;
      const v = 'v' in item ? item.v : this.filterValueOf(col, item.n!, 'set');
      const key = String(v ?? '');
      if (seen.has(key)) continue;
      const label = 'n' in item && item.n && !col.colDef.filterValueGetter ? this.formattedOf(col, item.n) : formatDefault(v);
      seen.set(key, { value: v, label });
    }
    return [...seen.values()].sort((a, b) =>
      typeof a.value === 'number' && typeof b.value === 'number' ? a.value - b.value
        : a.value instanceof Date && b.value instanceof Date ? a.value.getTime() - b.value.getTime()
          : a.label.localeCompare(b.label, undefined, { numeric: true }));
  }

  /* ======================================================================
   * Row model
   * ==================================================================== */

  private setupRowModel(): void {
    this.infiniteModel?.destroy();
    this.infiniteModel = null;
    this.serverModel = null;
    const ssrm = this.options.rowModelType === 'serverSide' && hasEnterpriseFeature('serverSide')
      ? ModuleRegistry.getProvider<ServerSideModelFactory>('serverSideRowModel')
      : undefined;
    if (ssrm) {
      this.serverModel = ssrm<T>({
        options: this.options,
        api: this,
        getSortModel: () => this.getSortModel(),
        getFilterModel: () => this.filterModel,
        getRowGroupCols: () => this.getRowGroupColumns().map((c) => ({
          id: c.colId, field: c.colDef.field ?? c.colId, displayName: c.colDef.headerName ?? c.colId,
        })),
        getValueCols: () => this.ssPrimaryColumns().filter((c) => !!c.aggFunc).map((c) => ({
          id: c.colId, field: c.colDef.field ?? c.colId, displayName: c.colDef.headerName ?? c.colId,
          aggFunc: typeof c.aggFunc === 'string' ? c.aggFunc : 'custom',
        })),
        getPivotCols: () => this.ssPrimaryColumns().filter((c) => c.pivotActive).map((c) => ({
          id: c.colId, field: c.colDef.field ?? c.colId, displayName: c.colDef.headerName ?? c.colId,
        })),
        isPivotMode: () => !!this.options.pivotMode,
        onPivotResultFields: (fields) => this.setServerSidePivotResultFields(fields),
        onBlockLoaded: () => {
          if (this.destroyed) return;
          this.loadError = null;
          this.applyServerSideSelection();
          this.refreshModel({ keepRenderedContent: false });
        },
        onBlockFailed: (err) => {
          if (this.destroyed) return;
          this.loadError = err instanceof Error ? err.message : String(err ?? 'Failed to load rows');
          this.dispatch('loadError', { error: err } as Partial<GridEvent<T>>);
          this.refreshModel();
        },
      });
      this.infiniteModel = this.serverModel;
      this.ssSel = { selectAll: false, toggled: new Set() };
    } else if (this.options.rowModelType === 'viewport') {
      const vp = hasEnterpriseFeature('viewport') ? ModuleRegistry.getProvider<ViewportModelFactory>('viewportRowModel') : undefined;
      if (vp) {
        this.infiniteModel = vp<T>({
          options: this.options,
          onChanged: ({ flash, countChanged }) => {
            if (this.destroyed) return;
            this.refreshModel({ flash, keepRenderedContent: !countChanged });
          },
        });
      }
    } else if (this.options.rowModelType === 'infinite') {
      this.infiniteModel = new InfiniteRowModel<T>({
        options: this.options,
        getSortModel: () => this.getSortModel(),
        getFilterModel: () => this.filterModel,
        onBlockLoaded: () => {
          if (this.destroyed) return;
          this.loadError = null;
          this.refreshModel({ keepRenderedContent: false });
        },
        onBlockFailed: (err) => {
          if (this.destroyed) return;
          this.loadError = err instanceof Error ? err.message : String(err ?? 'Failed to load rows');
          this.dispatch('loadError', { error: err } as Partial<GridEvent<T>>);
          this.refreshModel();
        },
      });
    } else {
      this.clientModel.setRowData(this.options.rowData ?? []);
    }
  }

  isInfinite(): boolean {
    return !!this.infiniteModel;
  }

  isServerSide(): boolean {
    return !!this.serverModel;
  }

  /** Switch to the server-side row model with this datasource. */
  setServerSideDatasource(ds: GridOptions<T>['serverSideDatasource']): void {
    this.options.serverSideDatasource = ds;
    this.options.rowModelType = 'serverSide';
    this.setupRowModel();
    this.refreshModel({ resetScroll: true });
  }

  /**
   * Server-side model: reload rows from the server. `route` limits it to one group and its
   * children (e.g. `['Germany']`); `purge: true` empties the caches first instead of
   * keeping the old rows on screen until the new ones arrive.
   */
  refreshServerSide(params: { route?: string[]; purge?: boolean } = {}): void {
    if (!this.serverModel) return;
    this.serverModel.refreshServerSide(params);
    this.loadError = null;
    this.refreshModel();
  }

  /* ---- server-side pivoting ---- */

  /** Column definitions before pivot result columns replaced them (server-side pivot mode). */
  private ssPivotPrimary: { defs: AnyColDef<T>[]; columns: Column<T>[] } | null = null;

  private ssPrimaryColumns(): Column<T>[] {
    return this.ssPivotPrimary?.columns ?? this.columns;
  }

  /**
   * Build column groups from the server's pivotResultFields (AG Grid format: pivot keys and the value
   * column id joined by serverSidePivotResultFieldSeparator, e.g. "2025_gold" → 2025 › Gold).
   */
  private setServerSidePivotResultFields(fields: string[] | null): void {
    if (!fields) {
      if (!this.ssPivotPrimary) return;
      const { defs } = this.ssPivotPrimary;
      this.ssPivotPrimary = null;
      this.setColumnDefs(defs);
      return;
    }
    if (!this.ssPivotPrimary) this.ssPivotPrimary = { defs: this.getColumnDefs(), columns: this.columns.slice() };
    const primary = this.ssPivotPrimary.columns;
    const sep = this.options.serverSidePivotResultFieldSeparator ?? '_';
    const valueCols = primary.filter((c) => !!c.aggFunc);
    type Node = { key: string; children: Map<string, Node>; leaves: AnyColDef<T>[] };
    const root: Node = { key: '', children: new Map(), leaves: [] };
    for (const f of fields) {
      // the value column id is the longest known value-column suffix (ids may contain the separator)
      const vc = valueCols.find((c) => f === c.colId || f.endsWith(sep + c.colId));
      const keys = vc ? (f === vc.colId ? [] : f.slice(0, f.length - vc.colId.length - sep.length).split(sep)) : f.split(sep).slice(0, -1);
      let node = root;
      for (const k of keys) {
        let next = node.children.get(k);
        if (!next) node.children.set(k, (next = { key: k, children: new Map(), leaves: [] }));
        node = next;
      }
      const base = vc ? { ...vc.colDef } as Record<string, unknown> : {};
      for (const k of ['field', 'colId', 'aggFunc', 'pivot', 'pivotIndex', 'rowGroup', 'rowGroupIndex', 'hide', 'valueGetter']) delete base[k];
      node.leaves.push({ ...(base as object), colId: f, field: f, headerName: vc ? vc.headerName : f.split(sep).pop(), sortable: true } as AnyColDef<T>);
    }
    const toDefs = (n: Node): AnyColDef<T>[] => [
      ...n.leaves,
      ...[...n.children.values()].map((c) => ({ headerName: c.key, groupId: `pivot:${c.key}`, children: toDefs(c) }) as unknown as AnyColDef<T>),
    ];
    const keep = primary.filter((c) => c.rowGroupActive && !c.isAutoGroup).map((c) => ({ ...c.colDef, hide: true }) as AnyColDef<T>);
    this.setColumnDefs([...keep, ...toDefs(root)]);
  }

  /**
   * Server-side model: apply changes the server has already made to the rows held in the browser
   * (AG Grid applyServerSideTransaction). Needs getRowId for update and remove.
   */
  applyServerSideTransaction(tx: ServerSideTransaction<T>): ServerSideTransactionResult<T> | null {
    if (!this.serverModel) return null;
    const res = this.serverModel.applyTransaction(tx);
    // Changed cells flash, like client-side transactions.
    if (res.status === 'Applied') this.refreshModel({ flash: res.update.length > 0 });
    return res;
  }

  private ssTxQueue: Array<{ tx: ServerSideTransaction<T>; cb?: (r: ServerSideTransactionResult<T> | null) => void }> = [];
  private ssTxTimer: ReturnType<typeof setTimeout> | null = null;

  /** Batches transactions arriving within asyncTransactionWaitMillis (default 50 ms) into one redraw. */
  applyServerSideTransactionAsync(tx: ServerSideTransaction<T>, callback?: (r: ServerSideTransactionResult<T> | null) => void): void {
    this.ssTxQueue.push({ tx, cb: callback });
    if (this.ssTxTimer) return;
    this.ssTxTimer = setTimeout(() => this.flushServerSideTransactions(), this.options.asyncTransactionWaitMillis ?? 50);
  }

  /** Apply queued async transactions now. */
  flushServerSideTransactions(): void {
    if (this.ssTxTimer) clearTimeout(this.ssTxTimer);
    this.ssTxTimer = null;
    const q = this.ssTxQueue.splice(0);
    if (!this.serverModel || !q.length) { for (const { cb } of q) cb?.(null); return; }
    const results = q.map(({ tx }) => this.serverModel!.applyTransaction(tx));
    this.refreshModel({ flash: results.some((r) => r.update.length > 0) });
    q.forEach(({ cb }, i) => cb?.(results[i]));
  }

  /** Server-side model: the state of every block cache (for diagnostics and tests). */
  getCacheBlockState(): ServerSideCacheState[] | Record<number, string> {
    if (this.serverModel) return this.serverModel.getCacheState();
    return this.infiniteModel?.getBlockStates() ?? {};
  }

  setDatasource(ds: GridOptions<T>['datasource']): void {
    this.options.datasource = ds;
    this.options.rowModelType = 'infinite';
    this.setupRowModel();
    this.refreshModel({ resetScroll: true });
  }

  refreshInfiniteCache(): void {
    this.infiniteModel?.refresh();
    this.loadError = null;
    this.refreshModel();
  }

  purgeInfiniteCache(): void {
    this.infiniteModel?.purge();
    this.loadError = null;
    this.refreshModel({ resetScroll: true });
  }

  /** Re-run filter/sort/group/flatten and repaint. */
  refreshModel(opts: { resetScroll?: boolean; keepRenderedContent?: boolean; flash?: boolean } = {}): void {
    if (this.destroyed) return;
    this.pctCache.clear();
    if (!this.infiniteModel) {
      const before = this.displayed;
      this.clientModel.refresh();
      const flat = this.clientModel.flat;
      const delta = this.clientModel.lastDelta;
      if (delta && !this.options.pagination && before === flat) {
        // update-only transaction: rows before `from` kept their place; renumber and reposition the rest
        for (const n of delta.removed) n.rowIndex = null;
        this.displayed = flat;
        if (!this.variableRowHeights()) {
          // uniform heights: row i sits at i × height, so index and position are set together in one pass
          const base = this.baseRowHeight();
          if (delta.countChanged) this.computeRowOffsets();
          for (let i = delta.from; i < flat.length; i++) {
            const n = flat[i];
            if (n.rowIndex !== i || n.rowHeight !== base) n.place(i, i * base, base);
          }
        } else {
          for (let i = delta.from; i < flat.length; i++) if (flat[i].rowIndex !== i) flat[i].rowIndex = i;
          this.computeRowOffsets();
        }
        if (this.findQuery()) this.refreshFind(false);
        this.flashNext = !!opts.flash;
        this.layoutAndRender(true);
        this.flashNext = false;
        if (this.focused && this.focused.rowIndex >= this.getDisplayedRowCount()) {
          this.focused = this.getDisplayedRowCount() ? { ...this.focused, rowIndex: this.getDisplayedRowCount() - 1 } : null;
        }
        this.dispatch('modelUpdated', {}, this.options.onModelUpdated);
        return;
      }
      const size = this.pageSize();
      if (this.options.pagination) {
        const pageCount = this.paginationUnits(flat).length;
        const pages = Math.max(1, Math.ceil(pageCount / size));
        this.page = clamp(this.page, 0, pages - 1);
        const units = this.paginationUnits(flat);
        if (units.length === flat.length) this.displayed = flat.slice(this.page * size, this.page * size + size);
        else this.displayed = units.slice(this.page * size, this.page * size + size).flat();
        this.lastAutoPageSize = size;
      } else {
        this.displayed = flat;
      }
      // number the displayed rows, then clear rows that left (AG Grid: displayed = false). Each row's index is
      // only set when it changes, so rowIndexChanged fires once; no Sets, so it stays cheap at a million rows.
      const shown = this.displayed;
      for (let i = 0; i < shown.length; i++) if (shown[i].rowIndex !== i) shown[i].rowIndex = i;
      for (const n of before) if (n.rowIndex != null && shown[n.rowIndex] !== n) n.rowIndex = null;
    }
    this.computeRowOffsets();
    if (this.findQuery()) this.refreshFind(false);
    if (opts.resetScroll) this.eViewport.scrollTop = 0;
    this.flashNext = !!opts.flash;
    this.layoutAndRender(true);
    this.flashNext = false;
    if (this.focused && this.focused.rowIndex >= this.getDisplayedRowCount()) {
      this.focused = this.getDisplayedRowCount() ? { ...this.focused, rowIndex: this.getDisplayedRowCount() - 1 } : null;
    }
    this.dispatch('modelUpdated', {}, this.options.onModelUpdated);
  }

  /** Where the grand total row goes ('bottom' when groupIncludeTotalFooter is set), or null. */
  private totalRowPosition(): 'top' | 'bottom' | null {
    const o = this.options;
    // server-side model: only when the server sent the totals (success({ grandTotalData }))
    if (this.infiniteModel && !(this.serverModel?.getGrandTotalData?.())) return null;
    // no rows to total: the total row is hidden unless alwaysShowGrandTotalRow (AG Grid)
    if ((o.grandTotalRow === 'pinnedTop' || o.grandTotalRow === 'pinnedBottom') && !this.infiniteModel && !this.clientModel.filteredLeafCount && !o.alwaysShowGrandTotalRow) return null;
    // pinnedTop / pinnedBottom stay in view; 'top' / 'bottom' are rows in the body (see the row model)
    if (o.grandTotalRow === 'pinnedTop') return 'top';
    if (o.grandTotalRow === 'pinnedBottom') return 'bottom';
    // rows loaded in blocks (server-side / infinite): the total row stays in view at its end
    if (o.grandTotalRow && this.infiniteModel) return o.grandTotalRow as 'top' | 'bottom';
    if (o.grandTotalRow) return null;
    return o.groupIncludeTotalFooter ? 'bottom' : null;
  }

  /** Grand total row: aggregates (colDef.aggFunc) over every row that passes the filters, sticky at the bottom. */
  renderTotalRow(): void {
    const where = this.totalRowPosition();
    this.eTotal.hidden = !where;
    this.eViewport.classList.toggle('agr-has-total-top', where === 'top');
    if (!where) {
      this.eTotal.replaceChildren();
      return;
    }
    this.eTotal.classList.toggle('agr-total-top', where === 'top');
    this.eTotal.style.top = where === 'top' ? `${this.headerTotalHeight}px` : '';
    if (where === 'top' && this.eTotal.previousElementSibling !== this.eHeader) this.eHeader.after(this.eTotal);
    if (where === 'bottom' && this.eTotal.previousElementSibling !== this.ePinnedBottom) this.ePinnedBottom.after(this.eTotal);
    const serverTotals = this.serverModel?.getGrandTotalData?.() ?? null;
    const leaves = serverTotals ? [] : this.getFilteredSortedLeaves();
    const totalNode = serverTotals ? new RowNode<T>('grand-total', serverTotals as T) : null;
    const rh = this.options.rowHeight ?? this.theme.rowHeight;
    const row = h('div', { class: 'agr-row agr-total-row', role: 'row', 'aria-rowindex': String(where === 'top' ? 2 : this.getDisplayedRowCount() + 2), 'aria-label': this.t('grandTotal', 'Grand total') });
    row.style.width = `${this.totalWidth}px`;
    row.style.height = `${rh}px`;
    let labelled = false;
    this.displayedCols.forEach((col, i) => {
      const fn = col.colDef.aggFunc;
      let text = '';
      if (totalNode && !col.masked && !col.isAutoGroup && !col.isRowNumber && (fn || (col.colDef.field && col.colDef.field in (serverTotals as object)))) {
        text = col.colDef.field && col.colDef.field in (serverTotals as object) ? this.formattedOf(col, totalNode) : '';
      } else if (fn && !col.masked && !totalNode) {
        const value = aggregate(fn, leaves.map((n) => this.valueOf(col, n)));
        const fmt = callable(col.colDef.valueFormatter);
        try {
          text = fmt ? fmt({ value, data: undefined as unknown as T, node: undefined as unknown as RowNode<T>, colDef: col.colDef, column: col, api: this }) : formatDefault(value);
        } catch {
          text = formatDefault(value);
        }
      } else if (!labelled && !fn && !col.isRowNumber) {
        text = this.t('total', 'Total');
        labelled = true;
      }
      const cell = h('div', {
        class: `agr-cell ${this.pinClass(col)} ${col.isNumeric ? 'agr-cell-right' : ''}`, role: 'gridcell',
        'aria-colindex': String(i + 1), 'data-col-id': col.colId, text,
      });
      this.placeX(cell, this.colX.get(col.colId));
      cell.style.width = `${col.actualWidth}px`;
      row.append(cell);
    });
    this.eTotal.replaceChildren(row);
  }

  getDisplayedRowCount(): number {
    return this.infiniteModel ? this.infiniteModel.getRowCount() : this.displayed.length;
  }

  getDisplayedRowAtIndex(index: number): RowNode<T> | undefined {
    if (index < 0 || index >= this.getDisplayedRowCount()) return undefined;
    return this.infiniteModel ? this.infiniteModel.getRow(index) : this.displayed[index];
  }

  private rowHeightFor(node: RowNode<T>): number {
    const base = this.baseRowHeight();
    if (node.detail) return this.options.detailRowHeight ?? 260;
    const manual = this.manualHeights.get(node.id);
    if (manual) return manual;
    const custom = this.options.getRowHeight?.({ node, data: node.data });
    const h = custom && custom > 0 ? custom : base;
    const auto = this.autoHeights.get(node.id);
    return auto && auto > h ? auto : h;
  }

  /** True when rows can have different heights. */
  private variableRowHeights(): boolean {
    return !!this.options.getRowHeight || !!this.options.masterDetail || !!this.options.isFullWidthRow
      || this.manualHeights.size > 0 || this.autoHeights.size > 0;
  }

  /** node.setRowHeight(): a fixed height for one row (null clears it). */
  setNodeRowHeight(node: RowNode<T>, height: number | null | undefined): void {
    if (height == null || !(height > 0)) this.manualHeights.delete(node.id);
    else this.manualHeights.set(node.id, Math.max(8, Math.round(height)));
    node.rowHeight = this.rowHeightFor(node);
  }

  /** Measure autoHeight cells in the rendered rows; returns true if any row height changed. */
  private measureAutoHeights(): boolean {
    const autoCols = this.displayedCols.filter((c) => c.colDef.autoHeight);
    if (!autoCols.length) {
      if (this.autoHeights.size) {
        this.autoHeights.clear();
        return true;
      }
      return false;
    }
    let changed = false;
    for (const r of this.renderedRows.values()) {
      if (r.fullWidth || r.node.stub || r.node.detail || this.manualHeights.has(r.node.id)) continue;
      let max = 0;
      for (const col of autoCols) {
        const cell = r.cells.get(col.colId);
        if (!cell || cell.classList.contains('agr-cell-span-covered')) continue;
        const prev = cell.style.height;
        cell.style.height = 'auto';
        max = Math.max(max, Math.ceil(cell.getBoundingClientRect().height));
        cell.style.height = prev;
      }
      const want = max > 0 ? max + 1 : 0; // + the row's bottom border
      const had = this.autoHeights.get(r.node.id) ?? 0;
      if (Math.abs(want - had) > 1) {
        if (want > 0) this.autoHeights.set(r.node.id, want);
        else this.autoHeights.delete(r.node.id);
        changed = true;
      }
    }
    return changed;
  }

  baseRowHeight(): number {
    const base = this.options.rowHeight ?? this.theme.rowHeight;
    if (this.viewMode === 'compact') return Math.max(22, Math.round(base * 0.78));
    if (this.viewMode === 'comfortable') return Math.round(base * 1.3);
    return base;
  }

  private headerRowHeight(): number {
    return this.options.headerHeight ?? this.theme.headerHeight;
  }

  /** Height of each column group header row: groupHeaderHeight (pivotGroupHeaderHeight in pivot mode). */
  private groupHeaderRowHeight(): number {
    const o = this.options;
    const base = (o.pivotMode ? o.pivotGroupHeaderHeight : undefined) ?? o.groupHeaderHeight ?? this.headerRowHeight();
    return this.measuredGroupHeaderHeight ? Math.max(base, this.measuredGroupHeaderHeight) : base;
  }
  /** colGroupDef.autoHeaderHeight: the measured height of the group header rows (0 = normal). */
  private measuredGroupHeaderHeight = 0;

  /** Height of the row with the column names: taller when autoHeaderHeight wraps a label. */
  private columnHeaderRowHeight(): number {
    const hh = (this.options.pivotMode ? this.options.pivotHeaderHeight : undefined) ?? this.headerRowHeight();
    return this.displayedCols.some((c) => c.colDef.autoHeaderHeight) ? Math.max(hh, this.measuredHeaderHeight) : hh;
  }

  /** autoHeaderHeight: measure the wrapped labels; returns true if the header row height changed. */
  private measureHeaderHeight(): boolean {
    const cells = [...this.eHeader.querySelectorAll<HTMLElement>('.agr-header-cell.agr-header-auto-height')];
    let max = 0;
    for (const cell of cells) {
      const prev = cell.style.height;
      cell.style.height = 'auto';
      max = Math.max(max, Math.ceil(cell.getBoundingClientRect().height));
      cell.style.height = prev;
    }
    const want = cells.length ? max : 0;
    // group header rows (colGroupDef.autoHeaderHeight)
    const gcells = [...this.eHeader.querySelectorAll<HTMLElement>('.agr-header-group-cell.agr-header-auto-height')];
    let gmax = 0;
    for (const cell of gcells) {
      const prev = cell.style.height;
      cell.style.height = 'auto';
      gmax = Math.max(gmax, Math.ceil(cell.getBoundingClientRect().height));
      cell.style.height = prev;
    }
    const gwant = gcells.length ? gmax : 0;
    const changed = Math.abs(want - this.measuredHeaderHeight) > 1 || Math.abs(gwant - this.measuredGroupHeaderHeight) > 1;
    if (!changed) return false;
    this.measuredHeaderHeight = want;
    this.measuredGroupHeaderHeight = gwant;
    return true;
  }

  private computeRowOffsets(): void {
    const n = this.getDisplayedRowCount();
    const uniform = !this.infiniteModel && !this.variableRowHeights();
    const base = this.baseRowHeight();
    const offs = new Float64Array(n + 1);
    if (uniform || this.infiniteModel) {
      for (let i = 0; i <= n; i++) offs[i] = i * base;
      if (!this.infiniteModel) {
        for (let i = 0; i < n; i++) {
          const node = this.displayed[i];
          node.rowTop = offs[i];
          node.rowHeight = base;
        }
      }
    } else {
      let y = 0;
      for (let i = 0; i < n; i++) {
        const node = this.displayed[i];
        const hgt = this.rowHeightFor(node);
        offs[i] = y;
        node.rowTop = y;
        node.rowHeight = hgt;
        y += hgt;
      }
      offs[n] = y;
    }
    this.offsets = offs;
  }

  /** Top offset (px) of displayed row `i` within the body; `i === count` gives total height. */
  rowTop(i: number): number {
    const n = this.offsets.length - 1;
    return this.offsets[Math.max(0, Math.min(i, n))] ?? 0;
  }

  rowIndexAtY(y: number): number {
    return indexAtOffset(this.offsets, y);
  }

  resetRowHeights(): void {
    // AG Grid: forget heights set by the user or measured, then measure again
    this.manualHeights.clear();
    this.autoHeights.clear();
    this.computeRowOffsets();
    this.layoutAndRender(true);
  }

  onRowHeightChanged(): void {
    this.computeRowOffsets();
    this.layoutAndRender(true);
  }

  setRowData(rows: T[]): void {
    this.options.rowData = rows;
    if (this.infiniteModel) return;
    // no columnDefs: build columns from the first data that arrives (Automatic Column Generation)
    if (!this.options.columnDefs && !this.inferredDefs?.length && rows?.length) this.buildColumns(this.inferDefs());
    // AG Grid scrolls back to the top for new data (not for rows kept by getRowId); suppressScrollOnNewData stops it
    const kept = !!this.options.getRowId && !this.options.resetRowDataOnUpdate && this.clientModel.leaves.length > 0 && rows.length > 0;
    this.clientModel.setRowData(rows);
    this.undoStack = [];
    this.redoStack = [];
    this.pending.clear();
    this.dataChangedForCache();
    this.refreshModel({ resetScroll: !kept && !this.options.suppressScrollOnNewData });
    this.dispatch('rowDataUpdated', {}, this.options.onRowDataUpdated);
    this.applyAutoSizeStrategy('dataChanged');
  }

  /** The rowData array the grid built itself after a transaction (safe to patch; a caller's array never is). */
  private ownRowData: T[] | null = null;
  private ownRowDataVersion = -1;

  applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T> {
    const res: RowTransactionResult<T> = { add: [], update: [], remove: [] };
    if (this.infiniteModel) return res;
    if (tx.remove?.length) res.remove = this.clientModel.removeRows(tx.remove);
    if (tx.update?.length) res.update = this.clientModel.updateRows(tx.update);
    if (tx.add?.length) res.add = this.clientModel.addRows(tx.add, tx.addIndex);
    for (const n of res.remove) {
      for (const key of [...this.pending.keys()]) if (key.startsWith(n.id + '\u0001')) this.pending.delete(key);
    }
    // keep options.rowData in step: patch our own copy for update-only batches, rebuild it otherwise
    const own = this.ownRowData;
    if (own && this.options.rowData === own && !res.add.length && !res.remove.length && this.ownRowDataVersion === this.clientModel.leafVersion) {
      for (const n of res.update) own[n.sourceIndex] = n.data as T;
    } else {
      this.options.rowData = this.ownRowData = this.clientModel.leaves.map((n) => n.data as T);
      this.ownRowDataVersion = this.clientModel.leafVersion;
    }
    this.logAudit({ action: 'transaction', detail: `+${res.add.length} ~${res.update.length} -${res.remove.length}` });
    this.dataChangedForCache();
    if (this.options.suppressModelUpdateAfterUpdateTransaction && !res.add.length && !res.remove.length && res.update.length) {
      // only updates: sort, filter, groups and pivot stay as they are; just the cells are drawn again
      this.clientModel.invalidateQuickFilter();
      for (const n of res.update) this.refreshRowCells(n, this.options.enableCellChangeFlash ? this.displayedCols.map((c) => c.colId) : undefined);
    } else {
      // update-only: the row model can re-place just the changed rows
      if (!res.add.length && !res.remove.length) this.clientModel.pendingUpdates = res.update;
      this.refreshModel({ flash: !!this.options.enableCellChangeFlash && res.update.length > 0 });
    }
    this.dispatch('rowDataUpdated', { transaction: res } as Partial<GridEvent<T>>, this.options.onRowDataUpdated);
    return res;
  }

  applyTransactionAsync(tx: RowTransaction<T>, cb?: (res: RowTransactionResult<T>) => void): void {
    this.asyncQueue.push({ tx, cb });
    if (!this.asyncTimer) this.asyncTimer = setTimeout(() => this.flushAsyncTransactions(), 60);
  }

  flushAsyncTransactions(): void {
    if (this.asyncTimer) clearTimeout(this.asyncTimer);
    this.asyncTimer = null;
    const queue = this.asyncQueue;
    this.asyncQueue = [];
    if (!queue.length || this.destroyed) return;
    // merge into a single model refresh
    const merged: RowTransaction<T> = { add: [], update: [], remove: [] };
    for (const { tx } of queue) {
      for (const r of tx.add ?? []) merged.add!.push(r);
      for (const r of tx.update ?? []) merged.update!.push(r);
      for (const r of tx.remove ?? []) merged.remove!.push(r);
    }
    const res = this.applyTransaction(merged);
    for (const { cb } of queue) cb?.(res);
    this.dispatch('asyncTransactionsFlushed', { results: queue.map(() => res) } as Partial<GridEvent<T>>);
  }

  getRowNode(id: string): RowNode<T> | undefined {
    if (this.infiniteModel) return this.infiniteModel.getLoadedNodes().find((n) => n.id === id);
    return this.clientModel.getNode(id);
  }

  forEachNode(cb: (node: RowNode<T>, index: number) => void): void {
    (this.infiniteModel ? this.infiniteModel.getLoadedNodes() : this.clientModel.leaves).forEach(cb);
  }

  forEachLeafNode(cb: (node: RowNode<T>) => void): void {
    this.forEachNode((n) => cb(n));
  }

  forEachNodeAfterFilterAndSort(cb: (node: RowNode<T>, index: number) => void): void {
    if (this.infiniteModel) return this.forEachNode(cb);
    const out: RowNode<T>[] = [];
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        if (n.data !== undefined && !n.filler) out.push(n);
        if (n.childrenAfterFilter.length) walk(n.childrenAfterFilter);
      }
    };
    walk(this.clientModel.root.childrenAfterFilter);
    out.forEach(cb);
  }

  getRowData(): T[] {
    return this.clientModel.leaves.map((n) => n.data as T);
  }

  /** Visible leaf rows (after filter/sort, ignoring group expansion). */
  getFilteredSortedLeaves(): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    this.forEachNodeAfterFilterAndSort((n) => out.push(n));
    return out;
  }

  /* ======================================================================
   * Selection
   * ==================================================================== */

  private canSelect(node: RowNode<T>): boolean {
    if (!this.selMode() || node.stub || node.detail) return false;
    if (node.group && node.data === undefined) return this.selMode() === 'multiple' || this.selObj()?.groupSelects === 'self' || (!!this.selObj() && this.selObj()!.groupSelects == null);
    const fn = this.selObj()?.isRowSelectable ?? this.options.isRowSelectable;
    return fn ? !!fn(node) : true;
  }

  /** isRowSelectable for a row node (AG Grid node.selectable). */
  isNodeSelectable(node: RowNode<T>): boolean {
    return this.canSelect(node);
  }

  /** @internal RowNodeOwner hooks behind the AG Grid IRowNode members. */
  isNodeFullWidth(node: RowNode<T>): boolean {
    return this.isFullWidth(node);
  }
  private hoveredNode: RowNode<T> | null = null;
  isNodeHovered(node: RowNode<T>): boolean {
    return this.hoveredNode === node;
  }
  /** @internal */
  setHoveredNode(node: RowNode<T> | null, event?: MouseEvent): void {
    const was = this.hoveredNode;
    if (was === node) return;
    this.hoveredNode = node;
    if (was) this.renderedRows.get(was.id)?.el.classList.remove('agr-row-hover');
    if (node && !this.options.suppressRowHoverHighlight) this.renderedRows.get(node.id)?.el.classList.add('agr-row-hover');
    was?.dispatchNodeEvent('mouseLeave', { event });
    node?.dispatchNodeEvent('mouseEnter', { event });
  }
  nodeDataValue(node: RowNode<T>, colKey: string, from: 'value' | 'data' | 'data-raw' | 'edit' | 'batch'): unknown {
    const col = this.getColumn(colKey);
    if (!col) return (node.data as Record<string, unknown> | undefined)?.[colKey];
    if (from === 'data-raw') {
      const f = col.colDef.field;
      if (!f || node.data === undefined) return undefined;
      return getPath(node.data, f);
    }
    if (from === 'edit' || from === 'batch') return this.getCellValue({ rowNode: node, colKey: col, from });
    this.committedOnly = true;
    try {
      return this.valueOf(col, node);
    } finally {
      this.committedOnly = false;
    }
  }
  nodeAggregatedChildren(node: RowNode<T>, colKey: string, recursive: boolean): RowNode<T>[] {
    const col = this.getColumn(colKey);
    if (!node.group || !col || !col.aggFunc) return [];
    const all = !!this.options.suppressAggFilteredOnly;
    const kidsOf = (n: RowNode<T>) => (all ? n.childrenAfterGroup : n.childrenAfterFilter).filter((c) => !c.filler && !c.detail && !c.footer);
    if (!recursive) return kidsOf(node);
    const out: RowNode<T>[] = [];
    const walk = (n: RowNode<T>) => {
      for (const c of kidsOf(n)) {
        if (c.data !== undefined) out.push(c);
        if ((all ? c.childrenAfterGroup : c.childrenAfterFilter).length) walk(c);
      }
    };
    walk(node);
    return out;
  }
  nodeGroupInfo(node: RowNode<T>): { column: Column<T> | null; index: number; groupData: Record<string, unknown> } | null {
    if (!node.group) return null;
    const groups = this.getRowGroupColumns();
    const column = node.field ? this.getColumn(node.field) ?? null : null;
    const index = column ? groups.indexOf(column) : node.level;
    const autoId = this.autoGroupCols.length > 1 && column ? `${AUTO_GROUP_COL_ID}-${column.colId}` : this.autoGroupCols[0]?.colId ?? AUTO_GROUP_COL_ID;
    return { column, index, groupData: { [autoId]: node.key } };
  }
  resetNodeQuickFilterText(node: RowNode<T>): void {
    this.clientModel.invalidateQuickFilter(node);
  }

  /** @internal RowNodeOwner: is this node one of this grid's rows? */
  ownsNode(node: RowNode<T>): boolean {
    if (this.destroyed) return false;
    if (node.rowPinned) return this.pinnedTopNodes.includes(node) || this.pinnedBottomNodes.includes(node);
    if (this.infiniteModel) return this.infiniteModel.getLoadedNodes().includes(node) || this.displayed.includes(node);
    // footer and total rows are shown but not stored by id
    return this.clientModel.getNode(node.id) === node || this.displayed.includes(node);
  }

  /** @internal RowNodeOwner: node.setData / node.updateData */
  replaceNodeData(node: RowNode<T>, data: T): void {
    node.data = data;
    this.clientModel.invalidateQuickFilter(node);
    if (this.getRowGroupColumns().length || this.options.treeData) this.refreshModel({ keepRenderedContent: true });
    else this.refreshRowCells(node);
    this.renderStatusBar();
    if (this.totalRowPosition()) this.renderTotalRow();
  }

  setNodesSelected({ nodes, newValue }: { nodes: RowNode<T>[]; newValue: boolean }, source = 'api'): void {
    let changed = false;
    // rowSelection.groupSelects: 'self' selects the group row itself, 'descendants' / 'filteredDescendants' its rows
    // the older groupSelectsChildren / groupSelectsFiltered options still work
    const o = this.options;
    const legacy = o.groupSelectsChildren === false ? 'self' : o.groupSelectsFiltered ? 'filteredDescendants' : o.groupSelectsChildren ? 'descendants' : undefined;
    const gs = this.selObj() ? this.selObj()!.groupSelects ?? legacy ?? 'self' : legacy ?? 'descendants';
    const apply = (n: RowNode<T>) => {
      if (n.group && n.data === undefined && gs !== 'self') {
        (gs === 'filteredDescendants' ? this.filteredLeavesOf(n) : n.allLeafChildren).forEach(apply);
        return;
      }
      if (!this.canSelect(n) || n.selected === newValue) return;
      n.selected = newValue;
      changed = true;
      if (this.serverModel) {
        if (newValue !== this.ssSel.selectAll) this.ssSel.toggled.add(n.id);
        else this.ssSel.toggled.delete(n.id);
      }
      // rowSelection.masterSelects 'detail': the master row selects the rows of its detail grid
      if (n.master && this.selObj()?.masterSelects === 'detail') {
        const d = this.detailGrids.get(`detail_${n.id}`)?.api as Grid<unknown> | undefined;
        if (d && !d.isDestroyed()) {
          if (newValue) d.selectAll();
          else d.deselectAll();
        }
      }
      this.dispatch('rowSelected', { node: n, data: n.data, source }, this.options.onRowSelected);
    };
    if (this.selMode() === 'single' && newValue) {
      nodes = nodes.slice(0, 1);
      const keep = new Set(nodes);
      for (const n of this.getSelectedNodes()) if (!keep.has(n)) {
        n.selected = false;
        changed = true;
        this.dispatch('rowSelected', { node: n, data: n.data, source }, this.options.onRowSelected);
      }
    }
    nodes.forEach(apply);
    if (changed) {
      this.renderRows(true);
      this.renderHeader();
      this.renderStatusBar();
      this.dispatch('selectionChanged', { source }, this.options.onSelectionChanged);
    }
  }

  /** The rows selectAll / deselectAll act on: 'all', 'filtered' or 'currentPage'. */
  private selectionScope(mode: 'all' | 'filtered' | 'currentPage'): RowNode<T>[] {
    if (this.infiniteModel) return this.infiniteModel.getLoadedNodes().filter((n) => !n.stub && n.data !== undefined);
    if (mode === 'currentPage') return this.displayed.filter((n) => n.data !== undefined && !n.group && !n.detail && !n.footer);
    if (mode === 'filtered') return this.getFilteredSortedLeaves();
    return this.clientModel.leaves;
  }

  /** Select every row ('all', the default), the rows that pass the filters ('filtered') or the current page ('currentPage'). */
  selectAll(mode: 'all' | 'filtered' | 'currentPage' = 'all', source = 'apiSelectAll'): void {
    // server-side model: rows not loaded yet are selected too (they arrive selected)
    if (this.serverModel && mode === 'all') {
      this.ssSel = { selectAll: true, toggled: new Set() };
    }
    this.setNodesSelected({ nodes: this.selectionScope(mode), newValue: true }, source);
  }

  selectAllFiltered(source = 'apiSelectAllFiltered'): void {
    this.selectAll('filtered', source);
  }

  /** Clear the selection of every row ('all'), the filtered rows or the current page. */
  deselectAll(mode: 'all' | 'filtered' | 'currentPage' = 'all', source = 'apiSelectAll'): void {
    if (this.serverModel && mode === 'all') this.ssSel = { selectAll: false, toggled: new Set() };
    const nodes = mode === 'all' ? this.getSelectedNodes() : this.selectionScope(mode).filter((n) => n.selected);
    this.setNodesSelected({ nodes, newValue: false }, source);
  }

  /** @deprecated use deselectAll('filtered') */
  deselectAllFiltered(source = 'apiSelectAllFiltered'): void {
    this.deselectAll('filtered', source);
  }
  /** @deprecated use selectAll('currentPage') */
  selectAllOnCurrentPage(source = 'apiSelectAllCurrentPage'): void {
    this.selectAll('currentPage', source);
  }
  /** @deprecated use deselectAll('currentPage') */
  deselectAllOnCurrentPage(source = 'apiSelectAllCurrentPage'): void {
    this.deselectAll('currentPage', source);
  }

  /**
   * The selected rows at "best cost": a group whose rows are all selected appears instead of its rows
   * (client-side model; undefined otherwise).
   */
  getBestCostNodeSelection(): RowNode<T>[] | undefined {
    if (this.infiniteModel) return undefined;
    const out: RowNode<T>[] = [];
    const allSelected = (n: RowNode<T>): boolean => n.allLeafChildren.length > 0 && n.allLeafChildren.every((l) => l.selected);
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        if (n.group && n.data === undefined) {
          if (allSelected(n)) out.push(n);
          else walk(n.childrenAfterGroup);
        } else if (n.selected) out.push(n);
      }
    };
    walk(this.clientModel.root.childrenAfterGroup);
    return out;
  }

  /* ---- server-side model: selection of rows that aren't loaded (AG Grid IServerSideSelectionState) ---- */

  /** selectAll: most rows are selected; toggled: the rows with the opposite state. */
  private ssSel: { selectAll: boolean; toggled: Set<string> } = { selectAll: false, toggled: new Set() };

  /** Rows that just loaded take their selection from the server-side selection state. */
  private applyServerSideSelection(): void {
    if (!this.serverModel) return;
    for (const n of this.serverModel.getLoadedNodes()) {
      if (n.stub) continue;
      n.selected = this.ssSel.selectAll !== this.ssSel.toggled.has(n.id);
    }
  }

  /** The server-side selection: flat ({ selectAll, toggledNodes }) or, when groups select their rows, by group. */
  getServerSideSelectionState(): { selectAll: boolean; toggledNodes: string[] } | { nodeId?: string; selectAllChildren?: boolean; toggledNodes?: Array<{ nodeId: string; selectAllChildren: boolean }> } | null {
    if (!this.serverModel) return null;
    const gs = this.selObj()?.groupSelects;
    if (gs === 'descendants' || gs === 'filteredDescendants') {
      return { selectAllChildren: this.ssSel.selectAll, toggledNodes: [...this.ssSel.toggled].map((nodeId) => ({ nodeId, selectAllChildren: !this.ssSel.selectAll })) };
    }
    return { selectAll: this.ssSel.selectAll, toggledNodes: [...this.ssSel.toggled] };
  }

  setServerSideSelectionState(state: { selectAll?: boolean; toggledNodes?: unknown[]; selectAllChildren?: boolean; nodeId?: string }): void {
    if (!this.serverModel || !state) return;
    const toggled = new Set<string>();
    let selectAll: boolean;
    if ('selectAll' in state) {
      selectAll = !!state.selectAll;
      for (const id of (state.toggledNodes ?? []) as string[]) toggled.add(String(id));
    } else {
      selectAll = !!state.selectAllChildren;
      const walk = (list: unknown[] | undefined, parentAll: boolean) => {
        for (const t of (list ?? []) as Array<{ nodeId?: string; selectAllChildren?: boolean; toggledNodes?: unknown[] }>) {
          const all = t.selectAllChildren ?? !parentAll;
          if (t.nodeId != null && all !== selectAll) toggled.add(String(t.nodeId));
          walk(t.toggledNodes, all);
        }
      };
      walk(state.toggledNodes, selectAll);
    }
    this.ssSel = { selectAll, toggled };
    this.applyServerSideSelection();
    this.refreshModel({ keepRenderedContent: true });
    this.dispatch('selectionChanged', { source: 'api' } as Partial<GridEvent<T>>, this.options.onSelectionChanged);
  }

  /** @deprecated use getDisplayedRowCount() */
  getInfiniteRowCount(): number | undefined {
    return this.infiniteModel && !this.serverModel ? this.infiniteModel.getRowCount() : undefined;
  }

  /** Server-side model: load the blocks that failed again. */
  retryServerSideLoads(): void {
    this.serverModel?.retryLoads?.();
    this.loadError = null;
    this.refreshModel();
  }

  /** Server-side model: give a level rows as if the datasource had sent them. */
  applyServerSideRowData(params: { successParams: { rowData: T[]; rowCount?: number; groupLevelInfo?: unknown }; route?: string[]; startRow?: number }): void {
    if (!this.serverModel?.applyRowData) return;
    this.serverModel.applyRowData(params);
    this.applyServerSideSelection();
    this.refreshModel();
  }

  /** Server-side model: apply the queued async transactions now. */
  flushServerSideAsyncTransactions(): void {
    this.flushServerSideTransactions();
  }

  /** Server-side model: every level's route, row count, whether its end is known, info and cache settings. */
  getServerSideGroupLevelState(): Array<{ route: string[]; rowCount: number; lastRowIndexKnown: boolean; info: unknown; maxBlocksInCache?: number; cacheBlockSize: number }> {
    return this.serverModel?.getGroupLevelState?.() ?? [];
  }

  getSelectedNodes(): RowNode<T>[] {
    const src = this.infiniteModel ? this.infiniteModel.getLoadedNodes() : this.clientModel.leaves;
    const out = src.filter((n) => n.selected);
    // group rows selected themselves (rowSelection.groupSelects 'self')
    if (!this.infiniteModel) for (const g of this.clientModel.groupCache.values()) if (g.selected && g.group && g.data === undefined) out.push(g);
    return out;
  }

  getSelectedRows(): T[] {
    return this.getSelectedNodes().map((n) => n.data as T);
  }

  /* ---- AG Grid rowSelection: 'single' | 'multiple' or the RowSelectionOptions object ---- */

  /** The row selection settings as an object (null when the legacy string form is used). */
  private selObj(): RowSelectionOptions<T> | null {
    const r = this.options.rowSelection;
    return r && typeof r === 'object' ? r : null;
  }

  /** 'single' / 'multiple' / null, from either form. */
  selMode(): 'single' | 'multiple' | null {
    const r = this.options.rowSelection;
    if (!r) return null;
    if (typeof r === 'object') return r.mode === 'multiRow' ? 'multiple' : 'single';
    return r;
  }

  /** The selection column (rowSelection.checkboxes, shown in its own column): id ag-Grid-SelectionColumn. */
  private selectionCol: Column<T> | null = null;

  private ensureSelectionColumn(): void {
    const o = this.selObj();
    const wanted = !!o && o.checkboxes !== false && !(o.checkboxLocation === 'autoGroupColumn' && this.getRowGroupColumns().length > 0);
    if (!wanted) {
      if (this.selectionCol) this.colById.delete(SELECTION_COL_ID);
      this.selectionCol = null;
      return;
    }
    const def: ColDef<T> = {
      headerName: '', width: 50, minWidth: 40, maxWidth: 70, sortable: false, filter: false, resizable: false,
      suppressMovable: true, suppressMenu: true, suppressHeaderMenuButton: true, lockPosition: 'left',
      checkboxSelection: typeof o!.checkboxes === 'function' ? (o!.checkboxes as never) : true,
      headerCheckboxSelection: o!.mode === 'multiRow' && o!.headerCheckbox !== false,
      ...this.options.selectionColumnDef,
    };
    const prev = this.selectionCol?.actualWidth;
    const col = new Column<T>(SELECTION_COL_ID, def);
    col.owner = this;
    col.isSelectionColumn = true;
    col.pinned = def.pinned === 'right' ? 'right' : def.pinned === false ? null : this.isRtl() ? 'right' : 'left';
    if (prev && !this.options.selectionColumnDef?.width) col.actualWidth = prev;
    this.selectionCol = col;
    this.colById.set(SELECTION_COL_ID, col);
  }

  /** Row checkboxes in the auto group column (rowSelection.checkboxLocation 'autoGroupColumn'). */
  private checkboxesInAutoGroup(): boolean {
    const o = this.selObj();
    return !!o && o.checkboxes !== false && o.checkboxLocation === 'autoGroupColumn' && this.getRowGroupColumns().length > 0;
  }

  /** True when any column shows row checkboxes. */
  private usesCheckboxes(): boolean {
    if (this.selectionCol || this.checkboxesInAutoGroup()) return true;
    return this.displayedCols.some((c) => !!c.colDef.checkboxSelection || !!c.colDef.headerCheckboxSelection);
  }

  /**
   * Whether a plain click on a row changes the selection. With checkboxes, ticks are the
   * selection: clicking a cell to read or chart it must not throw them away (as in AG Grid's
   * current defaults). Set `enableClickSelection: true` to select by clicking anyway.
   */
  private clickSelects(e?: MouseEvent, node?: RowNode<T>): boolean {
    const o = this.selObj();
    if (o) {
      // rowSelection.enableClickSelection: true, 'enableSelection' (click selects), 'enableDeselection' (Ctrl+click deselects); default off
      const c = o.enableClickSelection ?? false;
      if (c === true) return true;
      if (c === 'enableSelection') return !(node?.selected && (e?.ctrlKey || e?.metaKey));
      if (c === 'enableDeselection') return !!(node?.selected && (e?.ctrlKey || e?.metaKey));
      return false;
    }
    if (this.options.suppressRowClickSelection) return false;
    // suppressRowDeselection (deprecated): Ctrl+click doesn't deselect a selected row
    if (this.options.suppressRowDeselection && node?.selected && (e?.ctrlKey || e?.metaKey)) return false;
    if (this.options.enableClickSelection != null) return this.options.enableClickSelection;
    return !(this.selMode() === 'multiple' && this.usesCheckboxes());
  }

  private handleRowClickSelection(node: RowNode<T>, index: number, e: MouseEvent, fromCheckbox = false): void {
    if (!this.selMode() || !this.canSelect(node)) return;
    if (!fromCheckbox && !this.clickSelects(e, node)) return;
    if (e.shiftKey && this.selectionAnchor != null && this.selMode() === 'multiple') {
      const [a, b] = [Math.min(this.selectionAnchor, index), Math.max(this.selectionAnchor, index)];
      const range: RowNode<T>[] = [];
      for (let i = a; i <= b; i++) {
        const n = this.getDisplayedRowAtIndex(i);
        if (n) range.push(n);
      }
      // Shift+tick adds the range to what is already ticked; Shift+click replaces the selection.
      if (!(e.ctrlKey || e.metaKey) && !fromCheckbox) { const inRange = new Set(range); this.setNodesSelected({ nodes: this.getSelectedNodes().filter((n) => !inRange.has(n)), newValue: false }, 'rowClicked'); }
      this.setNodesSelected({ nodes: range, newValue: true }, fromCheckbox ? 'checkboxSelected' : 'rowClicked');
      this.selectionAnchor = index;
      return;
    }
    this.selectionAnchor = index;
    const toggle = e.ctrlKey || e.metaKey || this.options.rowMultiSelectWithClick || !!this.selObj()?.enableSelectionWithoutKeys || fromCheckbox;
    if (toggle) {
      this.setNodesSelected({ nodes: [node], newValue: !node.selected }, 'rowClicked');
    } else {
      const others = this.getSelectedNodes().filter((n) => n !== node);
      if (others.length) this.setNodesSelected({ nodes: others, newValue: false }, 'rowClicked');
      if (!node.selected) this.setNodesSelected({ nodes: [node], newValue: true }, 'rowClicked');
    }
  }

  /* ======================================================================
   * Sort & filter
   * ==================================================================== */

  getSortColumns(): Column<T>[] {
    return this.allColumnsIncludingAuto()
      .filter((c) => c.sort)
      .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0));
  }

  getSortModel(): SortModelItem[] {
    return this.getSortColumns().map((c) => ({ colId: c.colId, sort: c.sort as 'asc' | 'desc' }));
  }

  setSortModel(model: SortModelItem[]): void {
    for (const c of this.allColumnsIncludingAuto()) {
      c.sort = null;
      c.sortIndex = null;
    }
    model.forEach((m, i) => {
      const c = this.getColumn(m.colId);
      if (c) {
        c.sort = m.sort;
        c.sortIndex = i;
      }
    });
    this.onSortChanged('api');
  }

  /** Header click: cycle asc → desc → none. Shift adds to multi-sort. */
  /** Is this click / key a multi-sort? suppressMultiSort, alwaysMultiSort and multiSortKey ('ctrl': Ctrl / ⌘ instead of Shift). */
  private multiSortFor(e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
    if (this.options.alwaysMultiSort) return true;
    if (this.options.suppressMultiSort) return false;
    return this.options.multiSortKey === 'ctrl' ? e.ctrlKey || e.metaKey : e.shiftKey;
  }

  cycleSort(col: Column<T>, multi: boolean): void {
    if (!col.sortable) return;
    // colDef.sortingOrder / gridOptions.sortingOrder: the steps a header click goes through
    const order = (col.colDef.sortingOrder ?? this.options.sortingOrder ?? ['asc', 'desc', null]).map((o) =>
      o && typeof o === 'object' ? { dir: o.direction, type: o.type ?? 'default' } : { dir: o, type: 'default' as const });
    const at = order.findIndex((o) => o.dir === col.sort && (o.dir === null || o.type === col.sortType));
    const step = order[(at + 1) % order.length] ?? { dir: null, type: 'default' as const };
    const next = step.dir;
    col.sortType = step.type === 'absolute' ? 'absolute' : 'default';
    if (!multi) {
      for (const c of this.allColumnsIncludingAuto()) if (c !== col) {
        c.sort = null;
        c.sortIndex = null;
      }
      col.sort = next;
      col.sortIndex = next ? 0 : null;
    } else {
      const existing = this.getSortColumns().filter((c) => c !== col);
      col.sort = next;
      existing.forEach((c, i) => (c.sortIndex = i));
      col.sortIndex = next ? existing.length : null;
    }
    this.onSortChanged('uiColumnSorted');
  }

  /** Re-sort after you changed sort state yourself (AG Grid api.onSortChanged). */
  onSortChanged(source = 'api'): void {
    // the server-side model reloads only the levels the sort affects (serverSideSortAllLevels: every level)
    if (this.serverModel?.refreshAfterSort) this.serverModel.refreshAfterSort();
    else if (this.infiniteModel) this.infiniteModel.purge();
    this.refreshModel();
    this.dispatch('sortChanged', { source }, this.options.onSortChanged);
    this.announce(this.describeSort());
  }

  private describeSort(): string {
    const m = this.getSortColumns();
    if (!m.length) return this.t('sortingCleared', 'Sorting cleared');
    return this.t('sortedBy', 'Sorted by {0}', [m.map((c) => (c.sort === 'asc' ? this.t('sortedAsc', '{0} ascending', [c.headerName]) : this.t('sortedDesc', '{0} descending', [c.headerName]))).join(this.t('thenSeparator', ', then '))]);
  }

  getFilterModel(): FilterModel {
    const out: FilterModel = JSON.parse(JSON.stringify(this.filterModel));
    // custom filter components keep their own model (AG Grid IFilter.getModel)
    for (const [colId, f] of this.customFilters) {
      if (!this.customFilterActive(colId)) continue;
      try {
        out[colId] = f.inst.getModel() as ColumnFilterModel;
      } catch (err) {
        console.error('Aurum Grid: custom filter getModel threw', err);
      }
    }
    return out;
  }

  setFilterModel(model: FilterModel | null): void {
    this.filterModel = {};
    const custom = new Set<string>();
    for (const [k, v] of Object.entries(model ?? {})) {
      const col = this.getColumn(k);
      if (col && filterKindFor(col) === 'custom') {
        custom.add(k);
        this.setCustomModel(col, v);
      } else if (isFilterModelActive(v)) this.filterModel[k] = v;
    }
    for (const [colId, f] of this.customFilters) if (!custom.has(colId)) this.setCustomModel(f.col, null);
    this.onFilterChanged();
  }

  getColumnFilterModel(colId: string): ColumnFilterModel | undefined {
    const f = this.customFilters.get(colId);
    if (f) return this.customFilterActive(colId) ? (f.inst.getModel() as ColumnFilterModel) : undefined;
    return this.filterModel[colId];
  }

  setColumnFilterModel(colId: string, model: ColumnFilterModel | null, refresh = true): void {
    const col = this.getColumn(colId);
    if (col && filterKindFor(col) === 'custom') {
      this.setCustomModel(col, model);
      if (refresh) this.onFilterChanged();
      return;
    }
    if (!model || !isFilterModelActive(model)) delete this.filterModel[colId];
    else this.filterModel[colId] = model;
    if (refresh) this.onFilterChanged();
  }

  /** True if the column has an active filter (built-in or custom component). */
  isColumnFilterActive(colId: string): boolean {
    return !!this.filterModel[colId] || this.customFilterActive(colId);
  }

  /* ---- custom filter components (colDef.filter = an IFilter class or factory) ---- */

  private customFilters = new Map<string, { col: Column<T>; handle: ComponentHandle; inst: IFilter<T> }>();

  /** The column's custom filter instance, created on first use (AG Grid getColumnFilterInstance). */
  getColumnFilterInstance(colId: string): IFilter<T> | null {
    const col = this.getColumn(colId);
    return col ? this.customFilter(col)?.inst ?? null : null;
  }

  private customFilter(col: Column<T>): { col: Column<T>; handle: ComponentHandle; inst: IFilter<T> } | null {
    const comp = col.colDef.filter;
    if (comp && typeof comp === 'object') {
      const f = this.customFilters.get(col.colId);
      if (f && f.col === col) return f;
      f?.handle.destroy();
      const made = this.handlerFilter(col, comp as ColumnFilterDef<T>);
      if (made) this.customFilters.set(col.colId, made);
      return made;
    }
    if (typeof comp !== 'function') return null;
    let f = this.customFilters.get(col.colId);
    if (f && f.col === col) return f;
    f?.handle.destroy();
    const params: FilterComponentParams<T> = {
      ...col.colDef.filterParams,
      column: col,
      colDef: col.colDef,
      filterChangedCallback: () => {
        this.syncCustomHook(col.colId);
        this.onFilterChanged();
      },
      getValue: (node: RowNode<T>) => this.valueOf(col, node),
      api: this as GridApi<T>,
    };
    const handle = createComponent(comp as GridComponent<FilterComponentParams<T>>, params, 'filter component');
    const inst = handle.instance as IFilter<T> | null;
    if (!inst || typeof inst.doesFilterPass !== 'function' || typeof inst.isFilterActive !== 'function') {
      console.error(`Aurum Grid: the filter component of column "${col.colId}" needs isFilterActive(), doesFilterPass(), getModel() and setModel() (AG Grid IFilter).`);
      handle.destroy();
      return null;
    }
    f = { col, handle, inst };
    this.customFilters.set(col.colId, f);
    return f;
  }

  /** The handlers made for colDef.filter = { component, handler, doesFilterPass } (AG Grid filter handlers). */
  private filterHandlerInstances = new Map<string, FilterHandler<T>>();

  /** colDef.filter = { component, handler | doesFilterPass }: the model lives here, the logic in the handler. */
  private handlerFilter(col: Column<T>, spec: ColumnFilterDef<T>): { col: Column<T>; handle: ComponentHandle; inst: IFilter<T> } | null {
    let model: unknown = null;
    const create = { colDef: col.colDef, column: col, api: this as GridApi<T>, context: this.options.context };
    let handler: FilterHandler<T> | undefined;
    try {
      if (spec.doesFilterPass) handler = { doesFilterPass: spec.doesFilterPass };
      else if (typeof spec.handler === 'function') handler = spec.handler(create);
      else if (typeof spec.handler === 'string') handler = this.options.filterHandlers?.[spec.handler]?.(create);
    } catch (err) {
      console.error('Aurum Grid: filter handler threw', err);
    }
    if (!handler || typeof handler.doesFilterPass !== 'function') {
      console.error(`Aurum Grid: the filter of column "${col.colId}" needs doesFilterPass or a handler (colDef.filter = { component, handler | doesFilterPass }).`);
      return null;
    }
    const h0 = handler;
    let handle: ComponentHandle | null = null;
    const changed = (source: FilterHandlerParams<T>['source']) => {
      try {
        h0.refresh?.(base(source));
      } catch (err) {
        console.error('Aurum Grid: filter handler refresh threw', err);
      }
      handle?.refresh(displayParams(source) as never);
    };
    const base = (source: FilterHandlerParams<T>['source']): FilterHandlerParams<T> => ({
      column: col,
      colDef: col.colDef,
      api: this as GridApi<T>,
      context: this.options.context,
      filterParams: col.colDef.filterParams,
      model,
      source,
      getValue: (node, colKey) => {
        const c = colKey == null ? col : typeof colKey === 'string' ? this.getColumn(colKey) : colKey;
        return c ? this.valueOf(c, node) : undefined;
      },
      onModelChange: (m) => {
        model = h0.processModelToApply ? h0.processModelToApply(m ?? null) : m ?? null;
        changed('ui');
        this.syncCustomHook(col.colId);
        this.onFilterChanged();
      },
      onModelAsStringChange: () => this.renderHeader(),
    });
    const displayParams = (source: FilterHandlerParams<T>['source']) => ({
      ...col.colDef.filterParams,
      ...base(source),
      state: { model },
      onStateChange: () => {},
      onAction: (action: FilterAction) => this.doFilterAction({ colId: col.colId, action }),
      onUiChange: () => this.dispatch('filterUiChanged', { column: col } as Partial<GridEvent<T>>),
      getHandler: () => h0,
    });
    try {
      h0.init?.(base('init'));
    } catch (err) {
      console.error('Aurum Grid: filter handler init threw', err);
    }
    this.filterHandlerInstances.set(col.colId, h0);
    if (spec.component && typeof spec.component !== 'string') {
      handle = createComponent(spec.component as GridComponent<ReturnType<typeof displayParams>>, displayParams('init'), 'filter component');
    } else {
      const el = h('p', { class: 'agr-muted', text: this.t('notFilterable', 'This column is not filterable.') });
      handle = { element: el, instance: null, refresh: () => true, destroy: () => el.remove() };
    }
    const h1 = handle;
    const inst: IFilter<T> = {
      isFilterActive: () => model != null,
      doesFilterPass: (p) => h0.doesFilterPass({ node: p.node, data: p.data, model, handlerParams: base('handler') }),
      getModel: () => model,
      setModel: (m: unknown) => {
        model = m ?? null;
        changed('api');
      },
      getModelAsString: () => (h0.getModelAsString ? h0.getModelAsString(model as never) : ''),
      getGui: () => h1.element,
      destroy: () => {
        try {
          h0.destroy?.();
        } catch (err) {
          console.error('Aurum Grid: filter handler destroy threw', err);
        }
        this.filterHandlerInstances.delete(col.colId);
      },
    } as IFilter<T>;
    const handleWithDestroy: ComponentHandle = { ...h1, destroy: () => {
      h1.destroy();
      inst.destroy?.();
    } };
    return { col, handle: handleWithDestroy, inst };
  }

  /** The column's filter handler (AG Grid getColumnFilterHandler): yours, or one wrapping a built-in filter. */
  getColumnFilterHandler(colKey: string | Column<T>): FilterHandler<T> | undefined {
    const col = typeof colKey === 'string' ? this.getColumn(colKey) : colKey;
    if (!col) return undefined;
    const kind = filterKindFor(col);
    if (!kind) return undefined;
    if (kind === 'custom') {
      this.customFilter(col);
      const own = this.filterHandlerInstances.get(col.colId);
      if (own) return own;
      const f = this.customFilters.get(col.colId);
      return f ? { doesFilterPass: (p) => !!f.inst.doesFilterPass({ node: p.node, data: p.data }), getModelAsString: () => (f.inst as { getModelAsString?: () => string }).getModelAsString?.() ?? '' } : undefined;
    }
    return {
      doesFilterPass: (p) => {
        const m = p.model as ColumnFilterModel | null;
        if (!m || !isFilterModelActive(m)) return true;
        return evaluateColumnFilter(m, this.valueOf(col, p.node), filterUsesText(m) ? this.formattedOf(col, p.node) : undefined);
      },
      getModelAsString: (m) => (m ? describeFilter(col.headerName, m as ColumnFilterModel) : ''),
    };
  }

  /* ---- row drop zones and the drop position indicator (AG Grid) ---- */

  private dropIndicator: RowDropPositionIndicator<T> = { row: null, dropIndicatorPosition: 'none' };

  /** Rows dragged from this grid can be dropped on another element (or grid: pass its getRowDropZoneParams()). */
  addRowDropZone(params: RowDropZoneParams): void {
    this.rowDrag.addZone(params);
  }
  removeRowDropZone(params: RowDropZoneParams): void {
    this.rowDrag.removeZone(params);
  }
  /** Params that make this grid a drop zone for rows dragged from another grid. */
  getRowDropZoneParams(events?: Partial<Omit<RowDropZoneParams, 'getContainer'>>): RowDropZoneParams {
    return this.rowDrag.zoneParamsForThisGrid(events);
  }
  /** The row and position the drop indicator shows. */
  getRowDropPositionIndicator(): RowDropPositionIndicator<T> {
    return { ...this.dropIndicator };
  }
  /** Show the drop indicator above, below or inside a row ('none', null or false clears it). */
  setRowDropPositionIndicator(params: { row: RowNode<T> | null | undefined; dropIndicatorPosition: RowDropPositionIndicator<T>['dropIndicatorPosition'] | null | false }): void {
    const prev = this.dropIndicator.row;
    const pos = params.dropIndicatorPosition;
    this.dropIndicator = params.row && pos && pos !== 'none' ? { row: params.row, dropIndicatorPosition: pos } : { row: null, dropIndicatorPosition: 'none' };
    if (prev && prev !== this.dropIndicator.row) this.refreshRowClass(prev);
    if (this.dropIndicator.row) this.refreshRowClass(this.dropIndicator.row);
  }
  private refreshRowClass(node: RowNode<T>): void {
    const r = this.renderedRows.get(node.id);
    if (r) r.el.className = this.rowClasses(node, r.index);
  }

  /* ---- toolbar (AG Grid gridOptions.toolbar, api.getToolbarItemInstance) ---- */

  private toolbarItems = new Map<string, { instance: unknown; destroy: () => void }>();

  /** The instance behind a toolbar item with a key (your component, or the built-in item's controller). */
  getToolbarItemInstance<I = unknown>(key: string): I | undefined {
    return this.toolbarItems.get(key)?.instance as I | undefined;
  }

  /** Render gridOptions.toolbar: buttons, menus, the find and quick filter boxes, the group / pivot panels, your items. */
  renderToolbar(): void {
    for (const it of this.toolbarItems.values()) it.destroy();
    this.toolbarItems.clear();
    const cfg = this.options.toolbar as { alignment?: 'left' | 'right'; items?: unknown[] } | undefined;
    const left = h('div', { class: 'agr-toolbar-group agr-toolbar-left' });
    const right = h('div', { class: 'agr-toolbar-group agr-toolbar-right' });
    this.eToolbar.replaceChildren(left, right);
    this.eToolbar.hidden = !cfg?.items?.length;
    if (!cfg?.items?.length) return;
    const ctx = { api: this as GridApi<T>, context: this.options.context };
    let auto = 0;
    for (const raw of cfg.items) {
      const def = (typeof raw === 'string' ? (raw === 'separator' ? { toolbarItem: 'separator' } : { toolbarItem: raw }) : raw) as Record<string, any>;
      const key: string = def.key ?? `toolbar-item-${++auto}`;
      const where = (def.alignment ?? cfg.alignment ?? 'left') === 'right' ? right : left;
      const kind = def.toolbarItem;
      const params = { key, alignment: def.alignment, toolbarItemParams: def.toolbarItemParams, label: def.label, tooltip: def.tooltip, icon: def.icon, action: def.action, ...ctx };
      let el: HTMLElement;
      let instance: unknown = null;
      let destroy = () => {};
      const button = (label?: string, iconName?: string, tooltip?: string) => {
        const b = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost agr-toolbar-btn' });
        if (iconName) b.append(icon(iconName, 14));
        if (label) b.append(h('span', { text: label }));
        const tip = tooltip ?? label ?? iconName ?? '';
        if (tip) {
          b.setAttribute('aria-label', tip);
          b.title = tip;
        }
        return b;
      };
      if (kind === 'separator') {
        el = h('span', { class: 'agr-toolbar-separator', role: 'separator' });
      } else if (kind == null || kind === 'agButtonToolbarItem') {
        const b = button(def.label, def.icon, def.tooltip);
        b.addEventListener('click', () => def.action?.({ key, ...ctx }));
        el = b;
        instance = { getGui: () => b };
      } else if (kind === 'agMenuToolbarItem') {
        const b = button(def.label, def.icon ?? 'menu', def.tooltip ?? def.label ?? this.t('menu', 'Menu'));
        b.setAttribute('aria-haspopup', 'menu');
        b.addEventListener('click', () => {
          const items = this.resolveMenuItems((def.toolbarItemParams?.menuItems ?? ['copy', 'export']) as Array<string | MenuItemDef>, { anchor: b });
          this.popups.show(b, buildMenu(items, () => this.popups.close(), def.label ?? this.t('menu', 'Menu')), { label: def.label ?? this.t('menu', 'Menu'), role: 'presentation', restoreFocus: b });
        });
        el = b;
        instance = { getGui: () => b };
      } else if (kind === 'agFindToolbarItem' || kind === 'agQuickFilterToolbarItem') {
        const find = kind === 'agFindToolbarItem';
        const input = h('input', {
          type: 'search', class: 'agr-input agr-toolbar-input', autocomplete: def.toolbarItemParams?.browserAutoComplete ? 'on' : 'off',
          placeholder: find ? this.t('findPlaceholder', 'Find in grid…') : this.t('quickFilterPlaceholder', 'Filter…'),
          'aria-label': find ? this.t('find', 'Find') : this.t('quickFilter', 'Quick filter'),
        }) as HTMLInputElement;
        input.value = String((find ? this.options.findSearchValue : this.options.quickFilterText) ?? '');
        input.addEventListener('input', () => this.setGridOption(find ? 'findSearchValue' : 'quickFilterText', input.value as never));
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (find && e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) this.findPrevious();
            else this.findNext();
          }
        });
        el = input;
        instance = { getGui: () => input, setValue: (v: string) => { input.value = v; input.dispatchEvent(new Event('input')); } };
      } else if (kind === 'agRowGroupPanelToolbarItem') {
        // the row group panel moves into the toolbar
        if (this.options.rowGroupPanelShow == null || this.options.rowGroupPanelShow === 'never') this.options.rowGroupPanelShow = 'always';
        this.renderGroupPanel();
        el = h('div', { class: 'agr-toolbar-slot' }, [this.eGroupPanel]);
        instance = { getGui: () => this.eGroupPanel };
        destroy = () => this.eToolbar.after(this.eGroupPanel);
      } else if (kind === 'agPivotPanelToolbarItem') {
        const slot = h('div', { class: 'agr-toolbar-slot agr-toolbar-pivot' });
        if (this.options.pivotPanelShow == null || this.options.pivotPanelShow === 'never') this.setGridOption('pivotPanelShow' as never, 'always' as never);
        const panel = this.eRoot.querySelector('.agr-pivot-panel');
        if (panel) slot.append(panel);
        el = slot;
        instance = { getGui: () => slot };
      } else {
        // your component (a class, a function, or a name in gridOptions.components)
        const comp = typeof kind === 'string' ? this.options.components?.[kind] : kind;
        if (!comp) {
          console.warn(`Aurum Grid: unknown toolbar item "${String(kind)}"`);
          continue;
        }
        const made = createComponent(comp as GridComponent<typeof params>, params, 'toolbar item');
        el = h('div', { class: 'agr-toolbar-item' }, [made.element]);
        instance = made.instance ?? made.element;
        destroy = () => made.destroy();
      }
      el.dataset.key = key;
      where.append(el);
      if (def.key != null) this.toolbarItems.set(key, { instance, destroy });
      else this.toolbarItems.set(key, { instance: null, destroy });
    }
  }

  /* ---- formulas: formulaFuncs, formulaDataSource, api.refreshFormulas ---- */

  /** gridOptions.formulaDataSource, once initialised. */
  private formulaSource: { getFormula(p: { column: Column<T>; rowNode: RowNode<T> }): string | undefined; setFormula(p: { column: Column<T>; rowNode: RowNode<T>; formula: string | undefined; value?: unknown }): void; destroy?(): void } | null = null;
  private formulaSourceInit(): void {
    const ds = this.options.formulaDataSource as typeof this.formulaSource | undefined;
    if (!ds || ds === this.formulaSource) return;
    this.formulaSource = ds;
    try {
      (ds as { init?(p: unknown): void }).init?.({ api: this, context: this.options.context });
    } catch (err) {
      console.error('Aurum Grid: formulaDataSource.init threw', err);
    }
  }

  /** The formula of a cell kept in gridOptions.formulaDataSource, if any. */
  private dataSourceFormula(col: Column<T>, node: RowNode<T>): string | undefined {
    this.formulaSourceInit();
    if (!this.formulaSource) return undefined;
    try {
      const f = this.formulaSource.getFormula({ column: col, rowNode: node });
      return typeof f === 'string' && f.startsWith('=') ? f : undefined;
    } catch (err) {
      console.error('Aurum Grid: formulaDataSource.getFormula threw', err);
      return undefined;
    }
  }

  /**
   * Work formulas out again (and redraw them): one row (a node or a row id) or every row. Returns false when
   * there is nothing to do (formulas off, or no such row).
   */
  refreshFormulas(rowNode?: RowNode<T> | string): boolean {
    const on = !!this.options.cellFormulas || this.columns.some((c) => c.colDef.allowFormula) || !!this.formulaSource || !!this.options.formulaDataSource;
    if (!on) return false;
    if (rowNode != null) {
      const node = typeof rowNode === 'string' ? this.getRowNode(rowNode) ?? this.pinnedTopNodes.find((n) => n.id === rowNode) ?? this.pinnedBottomNodes.find((n) => n.id === rowNode) : rowNode;
      if (!node) return false;
      this.refreshCells({ rowNodes: [node], force: true });
      return true;
    }
    this.refreshCells({ force: true });
    return true;
  }

  /* ---- AI toolkit: api.getStructuredSchema (a JSON Schema of the grid state an AI may set) ---- */

  getStructuredSchema(params: { exclude?: Array<'aggregation' | 'filter' | 'sort' | 'pivot' | 'columnVisibility' | 'columnSizing' | 'rowGroup'>; columns?: Record<string, { description?: string; includeSetValues?: boolean }> } = {}): Record<string, unknown> {
    const cols = this.columns;
    const ids = cols.map((c) => c.colId);
    const nullable = (x: Record<string, unknown>) => ({ anyOf: [x, { type: 'null' }] });
    const str = (description: string) => ({ type: 'string', description });
    const num = (description: string) => ({ type: 'number', description });
    const en = (values: unknown[], description: string) => ({ type: 'string', enum: values, description });
    const obj = (properties: Record<string, unknown>, description?: string) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false, ...(description ? { description } : {}) });
    const arr = (items: unknown, description: string) => ({ type: 'array', items, description });
    const features: Record<string, unknown> = {};
    const want = (f: string) => !params.exclude?.includes(f as never);
    if (want('aggregation')) {
      const aggs = cols.filter((c) => c.colDef.enableValue || c.colDef.aggFunc);
      const names = ['sum', 'min', 'max', 'count', 'avg', 'first', 'last', ...Object.keys(this.options.aggFuncs ?? {})];
      if (aggs.length) features.aggregation = nullable(obj({
        aggregationModel: arr({ anyOf: aggs.map((c) => obj({ colId: { const: c.colId, description: 'Column identifier' }, aggFunc: en(c.colDef.allowedAggFuncs ?? names, 'Aggregation function') })) }, 'Array of column aggregations'),
      }, 'Aggregation configuration for the grid'));
    }
    if (want('filter')) {
      const filterSchema = (c: Column<T>): Record<string, unknown> | null => {
        const kind = filterKindFor(c, true);
        const join = (one: Record<string, unknown>, type: string) => ({ anyOf: [one, obj({ filterType: { const: type }, operator: en(['AND', 'OR'], 'How the conditions combine'), conditions: { ...arr(one, 'Filter conditions'), minItems: 2, maxItems: 2 } })] });
        if (kind === 'number') {
          return join(obj({ filterType: { const: 'number' }, type: en(['equals', 'notEqual', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'inRange', 'blank', 'notBlank'], 'Number filter operation type'), filter: nullable(num('Primary filter value')), filterTo: nullable(num('Secondary filter value for range operations')) }), 'number');
        }
        if (kind === 'date') {
          const d = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}( \\d{2}:\\d{2}:\\d{2})?$', description: 'Date in YYYY-MM-DD format' };
          return join(obj({ filterType: { const: 'date' }, type: en(['equals', 'notEqual', 'lessThan', 'greaterThan', 'inRange', 'blank', 'notBlank'], 'Date filter operation type'), dateFrom: nullable(d), dateTo: nullable(d) }), 'date');
        }
        if (kind === 'set') {
          const values = params.columns?.[c.colId]?.includeSetValues ? this.getDistinctValues(c).map((v) => String(v)).filter(Boolean) : [];
          return obj({ filterType: { const: 'set' }, values: arr(values.length ? en(values, 'Available values to filter by') : str('Filter values'), 'Array of values to include in the filter') });
        }
        if (kind === 'text' || kind === 'boolean' || kind === 'multi') {
          return join(obj({ filterType: { const: 'text' }, type: en(['contains', 'notContains', 'equals', 'notEqual', 'startsWith', 'endsWith', 'blank', 'notBlank'], 'Text filter operation type'), filter: nullable(str('Primary filter value')), filterTo: nullable(str('Secondary filter value')) }), 'text');
        }
        return null;
      };
      const props: Record<string, unknown> = {};
      for (const c of cols) {
        if (!c.colDef.filter || c.masked) continue;
        const f = filterSchema(c);
        if (f) props[c.colId] = nullable(f);
      }
      if (Object.keys(props).length) features.filter = nullable(obj({ filterModel: { type: 'object', properties: props, additionalProperties: false } }));
    }
    if (want('sort')) {
      const sortable = cols.filter((c) => c.sortable).map((c) => c.colId);
      if (sortable.length) features.sort = nullable(obj({ sortModel: arr(obj({ colId: en(sortable, 'Column ID that supports sorting'), sort: en(['asc', 'desc'], 'Sort direction: ascending or descending'), type: en(['default', 'absolute'], 'Sort type: default or absolute values') }), 'Array of sort configurations') }, 'Sort configuration for the grid'));
    }
    if (want('pivot')) {
      const pivotable = cols.filter((c) => c.colDef.enablePivot || c.colDef.pivot).map((c) => c.colId);
      if (pivotable.length) features.pivot = nullable(obj({ pivotMode: { type: 'boolean', description: 'Whether pivot mode is enabled' }, pivotColIds: arr(en(pivotable, 'Column ID that supports pivoting'), 'Array of column IDs to use as pivot columns') }, 'Pivot configuration for the grid'));
    }
    if (want('columnVisibility')) features.columnVisibility = nullable(obj({ hiddenColIds: arr({ $ref: '#/$defs/allColumnIds' }, 'Array of column IDs to hide') }, 'Column visibility configuration for the grid'));
    if (want('columnSizing')) {
      const resizable = cols.filter((c) => c.colDef.resizable !== false).map((c) => c.colId);
      if (resizable.length) features.columnSizing = nullable(obj({ columnSizingModel: arr({ anyOf: [obj({ colId: en(resizable, 'Column ID'), width: num('Width in pixels') }), obj({ colId: en(resizable, 'Column ID'), flex: num('Flex ratio') })] }, 'Array of column sizes') }, 'Column sizing configuration for the grid'));
    }
    if (want('rowGroup')) {
      const groupable = cols.filter((c) => c.colDef.enableRowGroup || c.colDef.rowGroup || c.colDef.rowGroupIndex != null).map((c) => c.colId);
      if (groupable.length) features.rowGroup = nullable(obj({ groupColIds: arr(en(groupable, 'Column ID that supports row grouping'), 'Array of column IDs to group by') }, 'Row grouping configuration for the grid'));
    }
    const description = ids.map((id) => (params.columns?.[id]?.description ? `${id}: ${params.columns[id].description}` : id)).join('\n');
    return { ...obj(features), $defs: { allColumnIds: en(ids, description) } };
  }

  /** Filter models changed in a filter with an Apply button, not applied yet. */
  private pendingFilters = new Map<string, ColumnFilterModel | null>();

  /** Run a filter button's action for one, some or all columns (AG Grid doFilterAction). */
  doFilterAction(params: { colId?: string | string[]; action: FilterAction | 'clearPreservedValues' | 'clearUnselectedPreservedValues' }): void {
    const ids = params.colId == null
      ? [...new Set([...this.pendingFilters.keys(), ...Object.keys(this.getFilterModel())])]
      : Array.isArray(params.colId) ? params.colId : [params.colId];
    let applied = false;
    for (const id of ids) {
      const col = this.getColumn(id);
      if (!col) continue;
      const staged = !!col.colDef.filterParams?.buttons?.includes('apply');
      switch (params.action) {
        case 'apply':
          if (this.pendingFilters.has(id)) {
            this.setColumnFilterModel(id, this.pendingFilters.get(id) ?? null, false);
            this.pendingFilters.delete(id);
            applied = true;
          }
          break;
        case 'clear':
          // clears the filter's inputs; without an Apply button that is the filter
          if (staged) this.pendingFilters.set(id, null);
          else {
            this.setColumnFilterModel(id, null, false);
            applied = true;
          }
          break;
        case 'reset':
          this.pendingFilters.delete(id);
          this.setColumnFilterModel(id, null, false);
          applied = true;
          break;
        case 'cancel':
          this.pendingFilters.delete(id);
          break;
        default:
          // set filter preserved values: this grid keeps no hidden selections, so nothing to clear
          break;
      }
    }
    if (applied) this.onFilterChanged();
    this.filterPanelRefresh?.();
  }

  /** Re-renders the open filter popup's panel after doFilterAction. */
  private filterPanelRefresh: (() => void) | null = null;

  private customFilterActive(colId: string): boolean {
    const f = this.customFilters.get(colId);
    if (!f) return false;
    try {
      return !!f.inst.isFilterActive();
    } catch {
      return false;
    }
  }

  private setCustomModel(col: Column<T>, model: unknown): void {
    const f = this.customFilter(col);
    if (!f) return;
    try {
      void f.inst.setModel(model ?? null);
    } catch (err) {
      console.error('Aurum Grid: custom filter setModel threw', err);
    }
    this.syncCustomHook(col.colId, false);
  }

  private syncCustomHook(colId: string, refresh = false): void {
    const f = this.customFilters.get(colId);
    const id = `__customFilter:${colId}`;
    if (f && this.customFilterActive(colId)) {
      this.filterHooks.set(id, (node) => {
        try {
          return !!f.inst.doesFilterPass({ node, data: node.data });
        } catch (err) {
          console.error('Aurum Grid: custom filter doesFilterPass threw', err);
          return true;
        }
      });
    } else this.filterHooks.delete(id);
    if (refresh) this.onFilterChanged();
  }

  /** @internal FilterHost: the custom filter's element for the popup / side bar. */
  customFilterGui(col: Column<T>): HTMLElement | null {
    const f = this.customFilter(col);
    if (!f) return null;
    setTimeout(() => {
      try {
        f.inst.afterGuiAttached?.();
      } catch (err) {
        console.error('Aurum Grid: custom filter afterGuiAttached threw', err);
      }
    }, 0);
    return f.handle.element;
  }

  isAnyFilterPresent(): boolean {
    return (
      Object.keys(this.filterModel).length > 0 ||
      !!this.options.quickFilterText?.trim() ||
      !!this.options.isExternalFilterPresent?.() ||
      this.filterHooks.size > 0
    );
  }

  setQuickFilter(text: string): void {
    this.options.quickFilterText = text;
    this.page = 0;
    this.onFilterChanged();
  }

  addFilterHook(id: string, fn: ((node: RowNode<T>) => boolean) | null): void {
    if (fn) this.filterHooks.set(id, fn);
    else this.filterHooks.delete(id);
    this.onFilterChanged();
  }

  onFilterChanged(): void {
    if (this.destroyed) return;
    this.page = 0;
    if (this.serverModel?.refreshAfterFilter) this.serverModel.refreshAfterFilter();
    else if (this.infiniteModel) this.infiniteModel.purge();
    // allowShowChangeAfterFilter: values that change because of the filter (group totals) flash too
    const flashAfter = !!this.options.allowShowChangeAfterFilter && (!!this.options.enableCellChangeFlash || this.displayedCols.some((c) => c.colDef.enableCellChangeFlash));
    this.flashGroupsToo = flashAfter;
    try {
      this.refreshModel({ resetScroll: true, flash: flashAfter });
    } finally {
      this.flashGroupsToo = false;
    }
    this.dispatch('filterChanged', {}, this.options.onFilterChanged);
    if (!this.infiniteModel) {
      const n = this.clientModel.filteredLeafCount;
      this.announce(n === 1 ? this.t('rowsMatchOne', '{0} row matches the current filters', [n]) : this.t('rowsMatch', '{0} rows match the current filters', [n]));
    }
  }

  /* ======================================================================
   * Grouping
   * ==================================================================== */

  getRowGroupColumns(): Column<T>[] {
    return this.columns
      .filter((c) => c.rowGroupActive)
      .sort((a, b) => (a.rowGroupIndex ?? 0) - (b.rowGroupIndex ?? 0));
  }

  setRowGroupColumns(colIds: string[]): void {
    for (const c of this.columns) {
      const i = colIds.indexOf(c.colId);
      c.rowGroupActive = i >= 0;
      c.rowGroupIndex = i >= 0 ? i : null;
    }
    this.ensureAutoGroupColumn();
    this.ensureSelectionColumn();
    this.clientModel.invalidateQuickFilter();
    this.serverModel?.resetGrouping();
    this.refreshModel({ resetScroll: true });
    this.dispatch('columnRowGroupChanged', { colIds } as Partial<GridEvent<T>>);
  }

  addRowGroupColumn(colId: string): void {
    const cur = this.getRowGroupColumns().map((c) => c.colId);
    if (!cur.includes(colId)) this.setRowGroupColumns([...cur, colId]);
  }

  removeRowGroupColumn(colId: string): void {
    this.setRowGroupColumns(this.getRowGroupColumns().map((c) => c.colId).filter((id) => id !== colId));
  }

  addRowGroupColumns(colKeys: Array<string | Column<T>>): void {
    const cur = this.getRowGroupColumns().map((c) => c.colId);
    const add = colKeys.map((k) => (typeof k === 'string' ? k : k.colId)).filter((id) => !cur.includes(id));
    if (add.length) this.setRowGroupColumns([...cur, ...add]);
  }

  removeRowGroupColumns(colKeys: Array<string | Column<T>>): void {
    const drop = new Set(colKeys.map((k) => (typeof k === 'string' ? k : k.colId)));
    this.setRowGroupColumns(this.getRowGroupColumns().map((c) => c.colId).filter((id) => !drop.has(id)));
  }

  /** Move a grouping level: the column at fromIndex goes to toIndex. */
  moveRowGroupColumn(fromIndex: number, toIndex: number): void {
    const cur = this.getRowGroupColumns().map((c) => c.colId);
    if (fromIndex < 0 || fromIndex >= cur.length) return;
    const [id] = cur.splice(fromIndex, 1);
    cur.splice(Math.max(0, Math.min(toIndex, cur.length)), 0, id);
    this.setRowGroupColumns(cur);
  }

  /** Register aggregation functions by name (gridOptions.aggFuncs); colDef.aggFunc can then name them. */
  addAggFuncs(aggFuncs: Record<string, (params: AggFuncParams<T>) => unknown>): void {
    this.options.aggFuncs = { ...this.options.aggFuncs, ...aggFuncs };
    this.refreshModel();
  }

  /** Remove every aggregation function added with aggFuncs / addAggFuncs. */
  clearAggFuncs(): void {
    this.options.aggFuncs = {};
    this.refreshModel();
  }

  /** Set (or clear with null) a column's aggregation; it becomes / stops being a value column. */
  setColumnAggFunc(key: string | Column<T>, aggFunc: AggFunc | null | undefined): void {
    const col = typeof key === 'string' ? this.getColumn(key) : key;
    if (!col) return;
    col.aggFunc = aggFunc ?? null;
    col.valueActive = !!aggFunc;
    this.refreshModel();
    this.renderHeader();
    this.dispatch('columnValueChanged', { column: col, columns: [col], source: 'api' } as Partial<GridEvent<T>>);
  }

  setRowNodeExpanded(node: RowNode<T>, expanded: boolean): void {
    if (node.expanded === expanded || node.leafGroup) return;
    node.expanded = expanded;
    if (node.group) this.serverModel?.onExpandedChanged(node);
    this.refreshModel();
    this.dispatch('rowGroupOpened', { node, expanded } as Partial<GridEvent<T>>, this.options.onRowGroupOpened);
    this.announce(expanded ? this.t('rowExpanded', '{0} expanded', [node.key ?? this.t('row', 'Row')]) : this.t('rowCollapsed', '{0} collapsed', [node.key ?? this.t('row', 'Row')]));
  }

  expandAll(): void {
    this.setAllExpanded(true);
    this.dispatch('expandOrCollapseAll', { source: 'expandAll' } as Partial<GridEvent<T>>);
  }

  collapseAll(): void {
    this.setAllExpanded(false);
    this.dispatch('expandOrCollapseAll', { source: 'collapseAll' } as Partial<GridEvent<T>>);
  }

  private setAllExpanded(v: boolean): void {
    if (this.serverModel) {
      this.serverModel.setAllExpanded(v);
      this.refreshModel();
      return;
    }
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        if (n.group) n.expanded = v;
        walk(n.childrenAfterGroup);
      }
    };
    walk(this.clientModel.root.childrenAfterGroup);
    this.refreshModel();
  }

  /* ======================================================================
   * Editing & undo
   * ==================================================================== */

  setCellValue(node: RowNode<T>, colId: string, raw: unknown, source = 'api'): boolean {
    const col = this.getColumn(colId);
    if (col && node.group && node.data === undefined && !node.stub) return this.setGroupValue(node, col, raw, source);
    if (!col || node.data === undefined) return false;
    const oldValue = this.editValueOf(col, node);
    const prep = this.prepareValue(node, col, raw, source);
    if (!prep.ok) {
      if ('revert' in prep && prep.revert) {
        // invalidEditValueMode 'revert': the cell keeps its old value and the editor closes
        this.dispatch('cellEditRejected', { node, column: col, colId: col.colId, value: raw, message: prep.message } as Partial<GridEvent<T>>);
        this.announce(this.t('invalidValueFor', 'Invalid value for {0}: {1}', [col.headerName, prep.message]));
        return false;
      }
      this.rejectEdit(node, col, raw, prep.message);
      return false;
    }
    const value = prep.value;
    if (this.valuesEqual(col, oldValue, value)) return false;

    // readOnlyEdit: the grid doesn't change the data; your app does it on cellEditRequest
    if (this.options.readOnlyEdit && source !== 'undo' && source !== 'redo' && source !== 'api') {
      this.dispatch('cellEditRequest', { node, data: node.data, column: col, colDef: col.colDef, colId, rowIndex: node.rowIndex, oldValue, newValue: value, value, source } as Partial<GridEvent<T>>);
      return false;
    }
    if (this.options.batchEditing && source === 'edit') {
      this.pending.set(this.pendingKey(node, colId), { node, colId, value });
      this.refreshRowCells(node);
      this.renderStatusBar();
      this.dispatch('pendingEditsChanged', { count: this.pending.size } as Partial<GridEvent<T>>);
      return true;
    }
    if (!this.writeValue(node, col, value, oldValue)) return false;
    if (source !== 'undo' && source !== 'redo' && source !== 'batch') {
      this.pushUndo([{ node, colId, oldValue, newValue: value }]);
    }
    this.logAudit({ action: source === 'undo' ? 'undo' : source === 'redo' ? 'redo' : 'edit', rowId: node.id, colId, oldValue, newValue: value });
    this.afterValueChange(node, col, oldValue, value, source);
    return true;
  }

  /**
   * Set one column on many rows at once (default: the selected rows). Each value goes through the
   * column's parser, validator and `editable` rule like a typed edit. With `batchEditing` the
   * changes stay pending, so an approval workflow can review them; otherwise they are written as
   * one undo step and one audit entry per cell.
   */
  bulkUpdate(params: {
    colId: string;
    value: unknown | ((p: { node: RowNode<T>; data: T; oldValue: unknown }) => unknown);
    nodes?: RowNode<T>[];
  }): { updated: number; unchanged: number; skipped: number; rejected: Array<{ rowId: string; message: string }> } {
    const col = this.getColumn(params.colId);
    const res = { updated: 0, unchanged: 0, skipped: 0, rejected: [] as Array<{ rowId: string; message: string }> };
    if (!col) throw new Error(`Unknown column "${params.colId}"`);
    if (!hasEnterpriseFeature('bulkUpdate')) return res;
    const nodes = (params.nodes ?? this.getSelectedNodes()).filter((n) => !n.stub && !n.detail);
    const undo: UndoEntry<T> = [];
    const written: Array<{ node: RowNode<T>; oldValue: unknown; value: unknown }> = [];
    for (const node of nodes) {
      if (node.data === undefined || node.group || !this.isCellEditable(col, node)) {
        res.skipped++;
        continue;
      }
      const oldValue = this.editValueOf(col, node);
      const raw = typeof params.value === 'function'
        ? (params.value as (p: { node: RowNode<T>; data: T; oldValue: unknown }) => unknown)({ node, data: node.data, oldValue })
        : params.value;
      const prep = this.prepareValue(node, col, raw, 'bulk');
      if (!prep.ok) {
        res.rejected.push({ rowId: node.id, message: prep.message });
        continue;
      }
      if (this.valuesEqual(col, oldValue, prep.value)) {
        res.unchanged++;
        continue;
      }
      if (this.options.batchEditing) {
        this.pending.set(this.pendingKey(node, col.colId), { node, colId: col.colId, value: prep.value });
        res.updated++;
        continue;
      }
      if (!this.writeValue(node, col, prep.value, oldValue)) {
        res.skipped++;
        continue;
      }
      undo.push({ node, colId: col.colId, oldValue, newValue: prep.value });
      written.push({ node, oldValue, value: prep.value });
      this.logAudit({ action: 'edit', rowId: node.id, colId: col.colId, oldValue, newValue: prep.value, detail: 'bulk update' });
      res.updated++;
    }
    if (this.options.batchEditing) {
      if (res.updated) this.dispatch('pendingEditsChanged', { count: this.pending.size } as Partial<GridEvent<T>>);
    } else if (undo.length) {
      this.pushUndo(undo);
      for (const w of written) this.clientModel.invalidateQuickFilter(w.node);
    }
    this.logAudit({ action: 'bulk', detail: `${col.headerName}: ${res.updated} updated, ${res.unchanged} unchanged, ${res.skipped} skipped, ${res.rejected.length} rejected` });
    this.refreshModel({ keepRenderedContent: true });
    if (this.totalRowPosition() && col.colDef.aggFunc) this.renderTotalRow();
    for (const w of written) {
      this.dispatch('cellValueChanged', { node: w.node, data: w.node.data, column: col, colId: col.colId, oldValue: w.oldValue, newValue: w.value, value: w.value, source: 'bulk' }, this.options.onCellValueChanged);
    }
    this.announce(this.t('bulkUpdated', '{0} updated on {1} rows', [col.headerName, res.updated]) + (res.rejected.length ? this.t('bulkRejected', ', {0} rejected', [res.rejected.length]) : '') + (this.options.batchEditing && res.updated ? this.t('pendingApproval', ', pending approval') : ''));
    return res;
  }

  /** Parses and validates a typed value without writing it. */
  private prepareValue(node: RowNode<T>, col: Column<T>, raw: unknown, source = 'edit'): { ok: true; value: unknown } | { ok: false; message: string; revert?: boolean } {
    const oldValue = this.valueOf(col, node);
    const base = { data: node.data, node, colDef: col.colDef, column: col, api: this, oldValue };
    let value = raw;
    if (this.isFormulaText(raw, col) && col.colDef.field) {
      // a formula is stored as typed; check it parses first
      try {
        compileFormula(raw as string);
      } catch (err) {
        return { ok: false, message: this.t('formulaError', 'Formula error: {0}', [(err as Error).message]) };
      }
      return { ok: true, value: raw };
    }
    // useValueParserForImport: false skips the parser for pasted / imported text
    const dt = col.dataType;
    const skipParser = source === 'undo' || source === 'redo' || ((source === 'paste' || source === 'import') && col.colDef.useValueParserForImport === false);
    if (col.colDef.valueParser && !skipParser) {
      value = callable(col.colDef.valueParser)!({ ...base, newValue: raw });
    } else if (dt?.valueParser && !skipParser && typeof raw === 'string') {
      value = dt.valueParser({ value: oldValue, newValue: raw, oldValue, column: col, colDef: col.colDef, api: this, context: this.options.context });
    } else if (dt && !dt.suppressDefaultProperties && typeof raw === 'string' && (dt.base === 'dateString' || dt.base === 'dateTimeString')) {
      // date strings stay strings in the type's format
      const t = raw.trim();
      if (t === '') value = null;
      else {
        const d = dt.dateParser(t) ?? (Number.isNaN(Date.parse(t)) ? undefined : new Date(t));
        if (!d) return { ok: false, message: this.t('enterValidDate', 'Enter a valid date') };
        value = dt.dateFormatter(d) ?? t;
      }
    } else if (dt && !dt.suppressDefaultProperties && typeof raw === 'string' && (dt.base === 'date' || dt.base === 'dateTime') && !(oldValue instanceof Date)) {
      const t = raw.trim();
      if (t === '') value = null;
      else {
        const d = dt.dateParser(t);
        if (!d) return { ok: false, message: this.t('enterValidDate', 'Enter a valid date') };
        value = d;
      }
    } else if (dt && !dt.suppressDefaultProperties && dt.base === 'boolean' && typeof raw === 'string') {
      const t = raw.trim().toLowerCase();
      value = t === '' ? null : t === 'true' || t === 'yes' || t === '1';
    } else if (typeof raw === 'string' && typeof oldValue === 'bigint') {
      // BigInt columns stay BigInt (no rounding past 2^53)
      const trimmed = raw.replace(/[,_\s]/g, '').replace(/n$/, '');
      if (trimmed === '') value = null;
      else if (/^-?\d+$/.test(trimmed)) value = BigInt(trimmed);
      else return { ok: false, message: this.t('enterWholeNumber', 'Enter a whole number') };
    } else if (typeof raw === 'string' && (col.isNumeric || typeof oldValue === 'number')) {
      const trimmed = raw.replace(/,/g, '').trim();
      value = trimmed === '' ? null : Number(trimmed);
      if (Number.isNaN(value)) return { ok: false, message: this.t('enterValidNumber', 'Enter a valid number') };
    } else if (typeof oldValue === 'boolean' && typeof raw === 'string') {
      value = raw === 'true' || raw === 'Yes' || raw === '1';
    } else if (oldValue instanceof Date && typeof raw === 'string') {
      // keep Date columns as Dates: 'YYYY-MM-DD' from the date editor or a paste becomes a local date
      const t = raw.trim();
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
      value = t === '' ? null : m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(t);
      if (value instanceof Date && Number.isNaN(value.getTime())) return { ok: false, message: this.t('enterValidDate', 'Enter a valid date') };
    }
    if (col.colDef.validator) {
      const err = col.colDef.validator(value, { ...base, newValue: value });
      if (err) return { ok: false, message: err };
    }
    // dataTypeDefinitions dataTypeMatcher: values of another type are refused
    const matcher = col.dataType?.dataTypeMatcher;
    if (matcher && value != null && source !== 'undo' && source !== 'redo') {
      let ok = true;
      try {
        ok = !!matcher(value);
      } catch {
        ok = false;
      }
      if (!ok) return { ok: false, message: this.t('wrongDataType', 'Not a valid {0}', [col.dataType!.name]) };
    }
    // AG Grid editor validation: cellEditorParams min / max / maxLength and getValidationErrors
    if (source === 'edit' || source === 'paste' || source === 'fill') {
      const msgs = this.editorValidationErrors(col, node, value);
      const key = this.pendingKey(node, col.colId);
      if (msgs) {
        this.validationErrors.set(key, { rowIndex: node.rowIndex ?? -1, rowPinned: node.rowPinned ?? null, column: col, messages: msgs });
        // invalidEditValueMode: 'block' keeps the editor open, 'revert' (AG Grid default) drops the edit
        return this.options.invalidEditValueMode === 'block' ? { ok: false, message: msgs.join(' ') } : { ok: false, message: msgs.join(' '), revert: true };
      }
      this.validationErrors.delete(key);
    }
    return { ok: true, value };
  }

  private rowValidationErrors: string[] | null = null;

  /* ---- bulk editing: edit one cell of a range, Alt+Enter writes it to the whole range ---- */
  private bulkCells: Array<{ node: RowNode<T>; col: Column<T> }> | null = null;

  private commitBulkEdit(): void {
    const ed = this.editing;
    const cells = this.bulkCells;
    if (!ed || !cells) return;
    let raw: unknown;
    try {
      raw = ed.comp ? ed.comp.getValue() : ed.input?.value;
    } catch {
      return;
    }
    this.bulkCells = null;
    this.stopEditing(true);
    const changes = cells
      .filter((c) => c.col.colId === ed.col.colId || c.col.isNumeric === ed.col.isNumeric)
      .filter((c) => this.isCellEditable(c.col, c.node))
      .map((c) => ({ node: c.node, colId: c.col.colId, value: c.col === ed.col ? raw : this.pastedValue(c.col, c.node, String(raw ?? '')) }));
    const res = this.setCellValues(changes, 'bulk');
    this.dispatch('bulkEditingStopped', { changes: changes.map((c) => ({ rowIndex: c.node.rowIndex, colId: c.colId, newValue: c.value })), applied: res.applied } as Partial<GridEvent<T>>);
    this.eViewport.focus();
  }

  /** Validation errors held by the grid (api.getEditValidationErrors), by row / column. */
  private validationErrors = new Map<string, { rowIndex: number; rowPinned: 'top' | 'bottom' | null; column: Column<T>; messages: string[] | null }>();

  /** cellEditorParams.min / max (number editor), maxLength (text editors) and getValidationErrors. */
  private editorValidationErrors(col: Column<T>, node: RowNode<T>, value: unknown): string[] | null {
    const p = (col.colDef.cellEditorParams ?? {}) as { min?: number; max?: number; maxLength?: number; getValidationErrors?: (params: Record<string, unknown>) => string[] | null };
    const out: string[] = [];
    if (typeof value === 'number') {
      if (p.min != null && value < p.min) out.push(this.t('validationMin', 'Must be at least {0}', [p.min]));
      if (p.max != null && value > p.max) out.push(this.t('validationMax', 'Must be at most {0}', [p.max]));
    }
    if (typeof value === 'string' && p.maxLength != null && value.length > p.maxLength) out.push(this.t('validationMaxLength', 'Must be {0} characters or fewer', [p.maxLength]));
    if (p.getValidationErrors) {
      try {
        const custom = p.getValidationErrors({ value, internalErrors: out.length ? out : null, node, data: node.data, column: col, colDef: col.colDef, api: this });
        return custom && custom.length ? custom : null;
      } catch (err) {
        console.error('Aurum Grid: getValidationErrors threw', err);
      }
    }
    return out.length ? out : null;
  }

  /** Run validation on the cell (or row) being edited now; returns its errors or null. */
  validateEdit(): Array<{ rowIndex: number; rowPinned: 'top' | 'bottom' | null; column: Column<T>; messages: string[] | null }> | null {
    const ed = this.editing;
    if (ed) {
      let v: unknown;
      try {
        v = ed.comp ? ed.comp.getValue() : ed.input?.value;
      } catch {
        v = undefined;
      }
      const prep = this.prepareValue(ed.node, ed.col, v, 'validate');
      const msgs = prep.ok ? this.editorValidationErrors(ed.col, ed.node, prep.value) : [prep.message];
      const key = this.pendingKey(ed.node, ed.col.colId);
      if (msgs) this.validationErrors.set(key, { rowIndex: ed.rowIndex, rowPinned: ed.node.rowPinned ?? null, column: ed.col, messages: msgs });
      else this.validationErrors.delete(key);
    }
    return this.getEditValidationErrors();
  }

  /** The validation errors the grid holds now (without validating again). */
  getEditValidationErrors(): Array<{ rowIndex: number; rowPinned: 'top' | 'bottom' | null; column: Column<T>; messages: string[] | null }> | null {
    return this.validationErrors.size ? [...this.validationErrors.values()] : null;
  }

  private writeValue(node: RowNode<T>, col: Column<T>, value: unknown, oldValue: unknown): boolean {
    const def = col.colDef;
    if (def.valueSetter) {
      return !!callable(def.valueSetter)!({ data: node.data, node, colDef: def, column: col, api: this, oldValue, newValue: value });
    }
    if (!def.field) return false;
    // formulaDataSource: a formula is kept there; the row data gets the formula's result
    if (this.options.formulaDataSource && (this.options.cellFormulas || def.allowFormula)) {
      this.formulaSourceInit();
      const isFormula = typeof value === 'string' && value.length > 1 && value[0] === '=';
      try {
        if (isFormula) {
          const result = this.evalCellFormula(value as string, node, 0);
          this.formulaSource?.setFormula({ column: col, rowNode: node, formula: value as string, value: result });
          setPath(node.data as Record<string, unknown>, def.field, result, !!this.options.suppressFieldDotNotation);
          return true;
        }
        if (this.dataSourceFormula(col, node)) this.formulaSource?.setFormula({ column: col, rowNode: node, formula: undefined });
      } catch (err) {
        console.error('Aurum Grid: formulaDataSource.setFormula threw', err);
      }
    }
    setPath(node.data as Record<string, unknown>, def.field, value, !!this.options.suppressFieldDotNotation);
    return true;
  }

  private afterValueChange(node: RowNode<T>, col: Column<T>, oldValue: unknown, newValue: unknown, source: string): void {
    this.dataChangedForCache();
    node.dispatchNodeEvent('cellChanged', { column: col, newValue, oldValue, source });
    if (node.rowPinned) {
      // a pinned row: repaint the pinned areas (and the body row it mirrors)
      this.renderPinnedRows();
      if (node.pinnedSource) this.refreshRowCells(node.pinnedSource);
      this.dispatch('cellValueChanged', { node, data: node.data, column: col, colId: col.colId, oldValue, newValue, value: newValue, source }, this.options.onCellValueChanged);
      return;
    }
    this.clientModel.invalidateQuickFilter(node);
    if (this.userPinned.has(node.id)) this.renderPinnedRows();
    const structural = this.getRowGroupColumns().length > 0 || !!this.options.treeData || col.sort != null || !!this.filterModel[col.colId];
    // refreshAfterGroupEdit: false keeps rows in their groups after an edit to a grouped column
    const regroup = !(this.options.refreshAfterGroupEdit === false && col.rowGroupActive);
    if (this.options.suppressChangeDetection) {
      // no change detection: only the edited cell is drawn again (totals and other cells wait for a refresh)
      const r = this.renderedRows.get(node.id);
      const cell = r?.cells.get(col.colId);
      if (r && cell) this.renderCell(cell, node, col, r.index);
    } else if (structural && this.getRowGroupColumns().length && regroup) this.refreshModel();
    else if (structural && this.getRowGroupColumns().length) this.refreshRowCells(node);
    else this.refreshRowCells(node, this.options.enableCellChangeFlash ? [col.colId] : undefined);
    if (this.options.cellFormulas || col.colDef.allowFormula) {
      // other cells' formulas may refer to this one
      this.clientModel.invalidateQuickFilter();
      this.renderRows(true);
    }
    this.renderStatusBar();
    if (this.totalRowPosition() && col.colDef.aggFunc) this.renderTotalRow();
    this.dispatch('cellValueChanged', { node, data: node.data, column: col, colId: col.colId, oldValue, newValue, value: newValue, source }, this.options.onCellValueChanged);
  }

  private rejectEdit(node: RowNode<T>, col: Column<T>, value: unknown, message: string): void {
    this.dispatch('cellEditRejected', { node, column: col, colId: col.colId, value, message } as Partial<GridEvent<T>>);
    this.announce(this.t('invalidValueFor', 'Invalid value for {0}: {1}', [col.headerName, message]));
    if (this.editing && this.editing.node === node && this.editing.col === col) {
      this.editing.error.textContent = message;
      this.editing.error.hidden = false;
      (this.editing.input ?? this.editing.comp?.getGui())?.setAttribute('aria-invalid', 'true');
    }
  }

  private pushUndo(entry: UndoEntry<T>): void {
    if (this.options.undoRedoCellEditing === false) return;
    this.undoStack.push(entry);
    const limit = this.options.undoRedoCellEditingLimit ?? 50;
    if (this.undoStack.length > limit) this.undoStack.shift();
    this.redoStack = [];
    this.dispatch('undoRedoChanged');
  }

  undoCellEditing(): void {
    const entry = this.undoStack.pop();
    if (!entry) return;
    this.dispatch('undoStarted', { source: 'api' } as Partial<GridEvent<T>>);
    for (const e of [...entry].reverse()) this.setCellValue(e.node, e.colId, e.oldValue, 'undo');
    this.redoStack.push(entry);
    this.dispatch('undoEnded', { source: 'api', operationPerformed: true } as Partial<GridEvent<T>>);
    this.dispatch('undoRedoChanged');
    this.announce(this.t('undo', 'Undo'));
  }

  redoCellEditing(): void {
    const entry = this.redoStack.pop();
    if (!entry) return;
    this.dispatch('redoStarted', { source: 'api' } as Partial<GridEvent<T>>);
    for (const e of entry) this.setCellValue(e.node, e.colId, e.newValue, 'redo');
    this.undoStack.push(entry);
    this.dispatch('redoEnded', { source: 'api', operationPerformed: true } as Partial<GridEvent<T>>);
    this.dispatch('undoRedoChanged');
    this.announce(this.t('redo', 'Redo'));
  }

  getCurrentUndoSize(): number {
    return this.undoStack.length;
  }

  getCurrentRedoSize(): number {
    return this.redoStack.length;
  }

  getPendingEdits(): Array<{ rowId: string; colId: string; value: unknown }> {
    return [...this.pending.values()].map((p) => ({ rowId: p.node.id, colId: p.colId, value: p.value }));
  }

  commitPendingEdits(): number {
    const items = [...this.pending.values()];
    this.pending.clear();
    const undo: UndoEntry<T> = [];
    for (const p of items) {
      const col = this.getColumn(p.colId);
      if (!col) continue;
      const oldValue = this.valueOf(col, p.node);
      if (this.writeValue(p.node, col, p.value, oldValue)) {
        undo.push({ node: p.node, colId: p.colId, oldValue, newValue: p.value });
        this.logAudit({ action: 'edit', rowId: p.node.id, colId: p.colId, oldValue, newValue: p.value, detail: 'committed' });
        this.afterValueChange(p.node, col, oldValue, p.value, 'batch');
      }
    }
    if (undo.length) this.pushUndo(undo);
    this.logAudit({ action: 'commit', detail: `${undo.length} edits` });
    this.refreshModel();
    this.dispatch('pendingEditsChanged', { count: 0 } as Partial<GridEvent<T>>);
    return undo.length;
  }

  cancelPendingEdits(): number {
    const n = this.pending.size;
    this.pending.clear();
    this.logAudit({ action: 'cancel', detail: `${n} edits` });
    this.refreshModel();
    this.dispatch('pendingEditsChanged', { count: 0 } as Partial<GridEvent<T>>);
    return n;
  }

  isPending(node: RowNode<T>, colId: string): boolean {
    return this.pending.has(this.pendingKey(node, colId));
  }

  startEditingCell({ rowIndex, colKey, key }: { rowIndex: number; colKey: string; key?: string }): void {
    if (this.options.editType === 'fullRow') {
      this.startEditingRow(rowIndex, colKey, key);
      return;
    }
    const node = this.getDisplayedRowAtIndex(rowIndex);
    const col = this.getColumn(colKey);
    if (!node || !col || !this.isCellEditable(col, node)) return;
    if (this.rowEdit && !this.saveRowEdit()) return;
    // capture the cell range before editing: Alt+Enter then writes the value to all of it (bulk editing)
    const range = [...this.hooks.cutCells].map((h) => h()).find((c) => c && c.length > 1) as Array<{ node: RowNode<T>; col: Column<T> }> | undefined;
    this.stopEditing(false);
    if (range && range.some((c) => c.node === node && c.col === col)) {
      this.bulkCells = range;
      this.dispatch('bulkEditingStarted', { changes: undefined } as Partial<GridEvent<T>>);
    }
    this.ensureIndexVisible(rowIndex);
    this.ensureColumnVisible(col.colId);
    this.setFocusedCell(rowIndex, col.colId, false);
    const row = this.renderedRows.get(node.id);
    const cell = row?.cells.get(col.colId);
    if (!cell) return;
    const value = this.editValueOf(col, node);
    const spec = this.editorSpec(col, node, rowIndex);
    if (spec.custom) {
      this.startCustomEditor(node, col, rowIndex, cell, value, key ?? null, spec);
      return;
    }
    const { input, kind } = this.createEditorInput(col, node, value, key);
    const error = h('div', { class: 'agr-cell-error', role: 'alert', hidden: true });
    cell.replaceChildren(input, error);
    cell.classList.add('agr-cell-editing');
    this.editing = { node, col, rowIndex, input, error };
    input.addEventListener('keydown', (e) => this.onEditorKey(e as KeyboardEvent));
    input.addEventListener('blur', () => {
      if (this.options.stopEditingWhenCellsLoseFocus !== false) setTimeout(() => this.editing?.input === input && this.stopEditing(false), 0);
    });
    if (kind === 'select' || kind === 'checkbox') input.addEventListener('change', () => this.stopEditing(false));
    input.focus();
    if (input instanceof HTMLInputElement && !(key && key.length === 1)) input.select();
    this.dispatch('cellEditingStarted', { node, column: col, colId: col.colId, rowIndex }, this.options.onCellEditingStarted);
  }

  /** cellEditorParams resolved for this row (static object or function form). */
  private editorParams(col: Column<T>, node: RowNode<T>): CellEditorParamsBase {
    const p = col.colDef.cellEditorParams;
    if (typeof p === 'function') {
      try {
        return p({ value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this }) ?? {};
      } catch {
        return {};
      }
    }
    return p ?? {};
  }

  /** Which editor this cell uses (cellEditorSelector → cellEditor), its params and popup mode. */
  private editorSpec(col: Column<T>, node: RowNode<T>, rowIndex: number): { editor: CellEditor<T> | undefined; params: CellEditorParamsBase; popup?: boolean; position?: 'over' | 'under'; custom: boolean } {
    let editor: CellEditor<T> | undefined = col.colDef.cellEditor;
    let params = this.editorParams(col, node);
    let popup = col.colDef.cellEditorPopup;
    let position = col.colDef.cellEditorPopupPosition;
    const sel = col.colDef.cellEditorSelector?.({ value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this, rowIndex });
    if (sel) {
      if (sel.component !== undefined) editor = sel.component;
      if (sel.params) params = { ...params, ...sel.params };
      if (sel.popup !== undefined) popup = sel.popup;
      if (sel.popupPosition) position = sel.popupPosition;
    }
    const custom = editor === 'richSelect' || editor === 'multiSelect' || (editor != null && typeof editor !== 'string');
    return { editor, params, popup, position, custom };
  }

  private editorParamsFor(node: RowNode<T>, col: Column<T>, rowIndex: number, cell: HTMLElement, value: unknown, key: string | null, extra: CellEditorParamsBase, startedHere: boolean, stop: (cancel?: boolean) => void, onChange: (v: unknown) => void): ICellEditorParams<T> {
    return {
      ...extra,
      value, data: node.data, node, colDef: col.colDef, column: col, api: this, rowIndex,
      eventKey: key, cellStartedEdit: startedHere, eGridCell: cell, cellEditorParams: extra,
      formatValue: (v: unknown) => {
        const fmt = callable(col.colDef.valueFormatter);
        if (fmt) {
          try { return fmt({ value: v, data: node.data, node, colDef: col.colDef, column: col, api: this }); } catch { /* fall through */ }
        }
        const ref = col.colDef.refData;
        return ref && String(v) in ref ? ref[String(v)] : formatDefault(v);
      },
      parseValue: (text: string) => {
        const pr = this.prepareValue(node, col, text, 'edit');
        return pr.ok ? pr.value : text;
      },
      stopEditing: stop,
      onValueChange: onChange,
    };
  }

  /** Custom (class / factory / framework) editor for one cell, inline or in a popup. */
  private startCustomEditor(node: RowNode<T>, col: Column<T>, rowIndex: number, cell: HTMLElement, value: unknown, key: string | null, spec: ReturnType<Grid<T>['editorSpec']>): void {
    const latest = { v: value, reported: false };
    let comp: ICellEditor<T> | null = null;
    const stop = (cancel = false) => {
      if (!comp || this.editing?.comp !== comp) return;
      const pos = { r: rowIndex, c: col.colId };
      if (this.stopEditing(cancel)) {
        this.eViewport.focus({ preventScroll: true });
        this.setFocusedCell(pos.r, pos.c, false);
      }
    };
    const params = this.editorParamsFor(node, col, rowIndex, cell, value, key, spec.params, true, stop, (v) => { latest.v = v; latest.reported = true; });
    comp = instantiateEditor(spec.editor, params);
    if (!comp) return;
    // Framework editors report values through onValueChange; give them a getValue that reads it.
    const c = comp;
    const getValue = c.getValue.bind(c);
    c.getValue = () => {
      const v = getValue();
      return v === undefined && latest.reported ? latest.v : v;
    };
    if (c.isCancelBeforeStart?.()) {
      c.destroy?.();
      return;
    }
    const gui = c.getGui();
    const error = h('div', { class: 'agr-cell-error', role: 'alert', hidden: true });
    const usePopup = spec.popup ?? c.isPopup?.() ?? false;
    let container: HTMLElement;
    const cleanups: Array<() => void> = [];
    if (usePopup) {
      container = h('div', { class: 'agr-popup agr-editor-popup', role: 'dialog', 'aria-label': this.t('editColumn', 'Edit {0}', [col.headerName]) }, [gui, error]);
      this.eRoot.append(container);
      const position = spec.position ?? c.getPopupPosition?.() ?? 'over';
      const place = () => {
        const r = cell.getBoundingClientRect();
        container.style.minWidth = `${Math.round(r.width)}px`;
        const w = container.offsetWidth || r.width;
        const hgt = container.offsetHeight || 200;
        const p = clampToViewport(r.left, position === 'under' ? r.bottom + 2 : r.top, w, hgt);
        container.style.left = `${Math.round(p.x)}px`;
        container.style.top = `${Math.round(p.y)}px`;
      };
      place();
      const onScroll = () => place();
      this.eViewport.addEventListener('scroll', onScroll);
      cleanups.push(() => this.eViewport.removeEventListener('scroll', onScroll), () => container.remove());
      cell.classList.add('agr-cell-editing', 'agr-cell-editing-popup');
    } else {
      container = h('div', { class: 'agr-cell-editor-host' }, [gui, error]);
      cell.replaceChildren(container);
      cell.classList.add('agr-cell-editing');
    }
    const focusables = () => [...container.querySelectorAll<HTMLElement>('input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]')]
      .filter((el) => !el.closest('[hidden]'));
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (e.key === 'Escape') {
        e.preventDefault();
        stop(true);
      } else if (e.key === 'Enter') {
        if (t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement || t.isContentEditable || t.tagName === 'A' || e.shiftKey) return;
        if (t instanceof HTMLSelectElement && usePopup) return;
        e.preventDefault();
        const pos = { r: rowIndex, c: col.colId };
        if (this.stopEditing(false)) {
          this.eViewport.focus({ preventScroll: true });
          this.setFocusedCell(Math.min(pos.r + 1, this.getDisplayedRowCount() - 1), pos.c);
        }
      } else if (e.key === 'Tab') {
        const f = focusables();
        const inside = usePopup && f.length > 1 && (e.shiftKey ? t !== f[0] : t !== f[f.length - 1]);
        if (inside) return; // move between the fields of a popup form
        e.preventDefault();
        if (this.stopEditing(false)) this.tabToNextEditable(rowIndex, col.colId, e.shiftKey);
      }
    };
    container.addEventListener('keydown', onKey);
    const outside = (target: EventTarget | null) => !!target && !container.contains(target as Node) && !cell.contains(target as Node);
    const onDown = (e: PointerEvent) => {
      if (this.options.stopEditingWhenCellsLoseFocus !== false && outside(e.target)) setTimeout(() => this.editing?.comp === c && this.stopEditing(false), 0);
    };
    const onFocusOut = (e: FocusEvent) => {
      if (this.options.stopEditingWhenCellsLoseFocus !== false && e.relatedTarget && outside(e.relatedTarget)) setTimeout(() => this.editing?.comp === c && this.stopEditing(false), 0);
    };
    document.addEventListener('pointerdown', onDown, true);
    container.addEventListener('focusout', onFocusOut);
    cleanups.push(() => document.removeEventListener('pointerdown', onDown, true), () => container.removeEventListener('focusout', onFocusOut), () => container.removeEventListener('keydown', onKey));
    this.editing = { node, col, rowIndex, input: null, error, comp: c, popup: usePopup ? container : undefined, cleanup: () => cleanups.forEach((f) => f()) };
    if (c.afterGuiAttached) c.afterGuiAttached();
    else focusables()[0]?.focus();
    this.dispatch('cellEditingStarted', { node, column: col, colId: col.colId, rowIndex }, this.options.onCellEditingStarted);
  }

  /** Builds the editor control for a cell (text, number, date, select, checkbox or large text). */
  private createEditorInput(col: Column<T>, node: RowNode<T>, value: unknown, key?: string): { input: NonNullable<Editing<T>['input']>; kind: string } {
    const ce = col.colDef.cellEditor;
    const formula = this.isFormulaText(value, col) || ((!!this.options.cellFormulas || !!col.colDef.allowFormula) && key === '=');
    const dtb = col.dataType && !col.dataType.suppressDefaultProperties ? col.dataType.base : null;
    const kind: string = formula ? 'text' : typeof ce === 'string' ? ce : col.isNumeric ? 'number' : typeof value === 'boolean' || dtb === 'boolean' ? 'checkbox'
      : dtb === 'date' || dtb === 'dateString' ? 'date' : dtb === 'dateTime' || dtb === 'dateTimeString' ? 'datetime' : 'text';
    let input: NonNullable<Editing<T>['input']>;
    if (kind === 'select' || kind === 'checkbox') {
      const ep = this.editorParams(col, node);
      const opts = kind === 'checkbox'
        ? [{ value: true, label: this.t('yes', 'Yes') }, { value: false, label: this.t('no', 'No') }]
        : editorOptions({ ...ep, values: ep.values ?? (col.colDef.refData ? undefined : this.getDistinctValues(col).map((v) => v.value)) }, col.colDef.refData);
      input = h('select', { class: 'agr-cell-editor', 'aria-label': this.t('editColumn', 'Edit {0}', [col.headerName]) });
      for (const o of opts) input.append(h('option', { value: String(o.value), text: o.label, selected: String(o.value) === String(value) }));
    } else if (kind === 'largeText') {
      input = h('textarea', { class: 'agr-cell-editor agr-cell-editor-large', 'aria-label': this.t('editColumn', 'Edit {0}', [col.headerName]), rows: '4' });
      input.value = value == null ? '' : String(value);
    } else {
      input = h('input', {
        class: 'agr-cell-editor', 'aria-label': this.t('editColumn', 'Edit {0}', [col.headerName]),
        type: kind === 'number' ? 'text' : kind === 'date' ? 'date' : kind === 'datetime' ? 'datetime-local' : 'text',
        inputmode: kind === 'number' ? 'decimal' : undefined,
      });
      const asDate = value instanceof Date ? value : typeof value === 'string' && (kind === 'date' || kind === 'datetime') ? col.dataType?.dateParser(value) : undefined;
      input.value = key && key.length === 1 ? key : value == null ? '' : asDate ? (kind === 'datetime' ? formatDateTime(asDate).slice(0, 16) : localIsoDate(asDate)) : String(value);
      if ((this.options.cellFormulas || col.colDef.allowFormula) && col.colDef.field) this.attachFormulaAssist(input as HTMLInputElement, col, node);
    }
    return { input, kind };
  }

  private selectValues(col: Column<T>, node: RowNode<T>): unknown[] | undefined {
    const ep = this.editorParams(col, node);
    if (!ep.values && !col.colDef.refData) return undefined;
    return editorOptions(ep, col.colDef.refData).map((o) => o.value);
  }

  /* ---------------- full-row editing ---------------- */

  /** Opens every editable cell of a row at once (AG Grid's editType: 'fullRow'). */
  startEditingRow(rowIndex: number, focusColId?: string, key?: string): boolean {
    const node = this.getDisplayedRowAtIndex(rowIndex);
    if (!node || node.data === undefined || node.group) return false;
    if (!this.displayedCols.some((c) => this.isCellEditable(c, node))) return false;
    if (this.rowEdit?.node === node) return true;
    if (this.rowEdit && !this.saveRowEdit()) return false;
    this.stopEditing(false);
    this.ensureIndexVisible(rowIndex);
    this.rowEdit = { node, rowIndex, drafts: new Map(), errors: new Map(), comps: new Map() };
    this.refreshRowCells(node);
    const r = this.renderedRows.get(node.id);
    const sel = '.agr-cell-editor, .agr-cell-editing input, .agr-cell-editing select, .agr-cell-editing textarea, .agr-cell-editing button';
    const target = (focusColId && r?.cells.get(focusColId)?.querySelector(sel)) || r?.el.querySelector(sel);
    const el = target as HTMLInputElement | null;
    el?.focus();
    if (el instanceof HTMLInputElement) {
      if (key && key.length === 1) {
        el.value = key;
        const colId = el.closest<HTMLElement>('.agr-cell')?.dataset.colId;
        if (colId) this.rowEdit.drafts.set(colId, key);
      } else el.select();
    }
    this.dispatch('rowEditingStarted' as never, { node, rowIndex } as never);
    return true;
  }

  isRowEditing(node?: RowNode<T> | null): boolean {
    return !!this.rowEdit && (!node || this.rowEdit.node === node);
  }

  getEditingRow(): RowNode<T> | null {
    return this.rowEdit?.node ?? null;
  }

  /** Validates every changed field; writes them together (one undo step) or keeps editing and shows the errors. */
  saveRowEdit(): boolean {
    const re = this.rowEdit;
    if (!re) return true;
    re.popup?.();
    for (const [colId, comp] of re.comps) {
      if (comp.isCancelAfterEnd?.()) continue;
      try {
        const v = comp.getValue();
        if (!sameValue(v, this.getColumn(colId) ? this.valueOf(this.getColumn(colId)!, re.node) : undefined) || re.drafts.has(colId)) re.drafts.set(colId, v);
      } catch {
        /* keep the previous draft */
      }
    }
    const changes: Array<{ col: Column<T>; oldValue: unknown; value: unknown }> = [];
    re.errors.clear();
    for (const [colId, raw] of re.drafts) {
      const col = this.getColumn(colId);
      if (!col) continue;
      const prep = this.prepareValue(re.node, col, raw, 'edit');
      if (!prep.ok) {
        re.errors.set(colId, prep.message);
        continue;
      }
      const oldValue = this.valueOf(col, re.node);
      const isObj = (v: unknown) => v !== null && typeof v === 'object';
      const differs = isObj(prep.value) || isObj(oldValue) ? !sameValue(oldValue, prep.value) : !Object.is(oldValue, prep.value) && String(oldValue ?? '') !== String(prep.value ?? '');
      if (differs) changes.push({ col, oldValue, value: prep.value });
    }
    // getFullRowEditValidationErrors: messages block saving the row
    const rowCheck = this.options.getFullRowEditValidationErrors;
    if (!re.errors.size && rowCheck) {
      try {
        const msgs = rowCheck({ editorsState: [...re.drafts.entries()].map(([colId, value]) => ({ colId, value, column: this.getColumn(colId) })), node: re.node, data: re.node.data, api: this } as never);
        if (msgs && msgs.length) {
          const first = re.drafts.keys().next().value ?? this.displayedCols[0]?.colId;
          if (first) re.errors.set(first, msgs.join(' '));
          this.rowValidationErrors = msgs;
        } else this.rowValidationErrors = null;
      } catch (err) {
        console.error('Aurum Grid: getFullRowEditValidationErrors threw', err);
      }
    }
    if (re.errors.size) {
      this.refreshRowCells(re.node, undefined, true);
      const first = [...re.errors.keys()][0];
      (this.renderedRows.get(re.node.id)?.cells.get(first)?.querySelector('.agr-cell-editor') as HTMLElement | null)?.focus();
      this.announce(this.t('rowNotSaved', 'Row not saved: {0}', [[...re.errors.entries()].map(([c, m]) => `${this.getColumn(c)?.headerName}: ${m}`).join('; ')]));
      return false;
    }
    this.rowEdit = null;
    this.destroyRowComps(re);
    const node = re.node;
    if (changes.length && this.options.batchEditing) {
      for (const c of changes) this.pending.set(this.pendingKey(node, c.col.colId), { node, colId: c.col.colId, value: c.value });
      this.renderStatusBar();
      this.dispatch('pendingEditsChanged', { count: this.pending.size } as Partial<GridEvent<T>>);
    } else if (changes.length) {
      const undo: UndoEntry<T> = [];
      for (const c of changes) {
        if (!this.writeValue(node, c.col, c.value, c.oldValue)) continue;
        undo.push({ node, colId: c.col.colId, oldValue: c.oldValue, newValue: c.value });
        this.logAudit({ action: 'edit', rowId: node.id, colId: c.col.colId, oldValue: c.oldValue, newValue: c.value });
      }
      if (undo.length) this.pushUndo(undo);
      for (const c of changes) this.afterValueChange(node, c.col, c.oldValue, c.value, 'edit');
    }
    this.refreshRowCells(node);
    this.dispatch('rowEditingStopped' as never, { node, cancelled: false, changed: changes.length } as never);
    if (changes.length) this.dispatch('rowValueChanged' as never, { node, data: node.data, changes: changes.map((c) => ({ colId: c.col.colId, oldValue: c.oldValue, newValue: c.value })) } as never);
    this.eViewport.focus({ preventScroll: true });
    return true;
  }

  cancelRowEdit(): void {
    const re = this.rowEdit;
    if (!re) return;
    this.rowEdit = null;
    re.popup?.();
    this.destroyRowComps(re);
    this.refreshRowCells(re.node);
    this.dispatch('rowEditingStopped' as never, { node: re.node, cancelled: true, changed: 0 } as never);
    this.eViewport.focus({ preventScroll: true });
  }

  private destroyRowComps(re: NonNullable<Grid<T>['rowEdit']>): void {
    for (const c of re.comps.values()) {
      try { c.destroy?.(); } catch { /* ignore */ }
    }
    re.comps.clear();
  }

  /** Full-row editing with a custom editor: inline editors sit in the cell, popup editors open from a button. */
  private renderRowCustomEditor(cell: HTMLElement, node: RowNode<T>, col: Column<T>, spec: ReturnType<Grid<T>['editorSpec']>): void {
    const re = this.rowEdit!;
    const prev = re.comps.get(col.colId);
    if (prev) {
      try { prev.destroy?.(); } catch { /* ignore */ }
      re.comps.delete(col.colId);
    }
    const current = re.drafts.has(col.colId) ? re.drafts.get(col.colId) : this.editValueOf(col, node);
    const err = re.errors.get(col.colId);
    const rowKeys = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (e.key === 'Escape') { e.preventDefault(); this.cancelRowEdit(); }
      else if (e.key === 'Enter' && !(t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement || t.isContentEditable || e.shiftKey)) { e.preventDefault(); this.saveRowEdit(); }
    };
    const params = this.editorParamsFor(node, col, re.rowIndex, cell, current, null, spec.params, false, (cancel) => { if (!cancel) this.saveRowEdit(); else this.cancelRowEdit(); }, (v) => re.drafts.set(col.colId, v));
    const comp = instantiateEditor(spec.editor, params);
    if (!comp) return;
    const popup = spec.popup ?? comp.isPopup?.() ?? false;
    const errEl = err ? h('div', { class: 'agr-cell-error', role: 'alert', text: err }) : null;
    cell.classList.add('agr-cell-editing');
    if (!popup) {
      const gui = comp.getGui();
      gui.addEventListener('keydown', rowKeys);
      if (err) gui.setAttribute('aria-invalid', 'true');
      cell.replaceChildren(...[gui, errEl].filter(Boolean) as Node[]);
      re.comps.set(col.colId, comp);
      return;
    }
    try { comp.destroy?.(); } catch { /* probe instance only */ }
    const label = this.editorParamsFor(node, col, re.rowIndex, cell, current, null, spec.params, false, () => {}, () => {}).formatValue(current);
    const trigger = h('button', {
      type: 'button', class: 'agr-cell-editor agr-row-popup-trigger', 'aria-haspopup': 'dialog',
      'aria-label': this.t('editColumnValue', 'Edit {0}: {1}', [col.headerName, label || this.t('empty', 'empty')]), 'aria-invalid': err ? 'true' : undefined,
    }, [h('span', { text: label || '—' }), icon('chevronDown', 12)]);
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'F2' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); open(); return; }
      rowKeys(e);
    });
    trigger.addEventListener('click', (e) => { e.stopPropagation(); open(); });
    cell.replaceChildren(...[trigger, errEl].filter(Boolean) as Node[]);
    const open = () => {
      re.popup?.();
      let closed = false;
      const finish = (cancel: boolean) => {
        if (closed) return;
        closed = true;
        if (!cancel && !pc.isCancelAfterEnd?.()) {
          try { re.drafts.set(col.colId, pc.getValue()); } catch { /* keep draft */ }
        }
        cleanup();
        try { pc.destroy?.(); } catch { /* ignore */ }
        if (this.rowEdit === re) {
          this.renderRowEditor(cell, node, col);
          (cell.querySelector('.agr-row-popup-trigger') as HTMLElement | null)?.focus();
        }
      };
      const p2 = this.editorParamsFor(node, col, re.rowIndex, cell, re.drafts.has(col.colId) ? re.drafts.get(col.colId) : this.valueOf(col, node), null, spec.params, true, (cancel) => finish(!!cancel), (v) => re.drafts.set(col.colId, v));
      const pc = instantiateEditor(spec.editor, p2)!;
      const box = h('div', { class: 'agr-popup agr-editor-popup', role: 'dialog', 'aria-label': this.t('editColumn', 'Edit {0}', [col.headerName]) }, [pc.getGui()]);
      this.eRoot.append(box);
      const r = cell.getBoundingClientRect();
      box.style.minWidth = `${Math.round(r.width)}px`;
      const pos = clampToViewport(r.left, (spec.position ?? pc.getPopupPosition?.() ?? 'under') === 'under' ? r.bottom + 2 : r.top, box.offsetWidth || r.width, box.offsetHeight || 200);
      box.style.left = `${Math.round(pos.x)}px`;
      box.style.top = `${Math.round(pos.y)}px`;
      const onKey = (e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.defaultPrevented) return;
        const t = e.target as HTMLElement;
        if (e.key === 'Escape') { e.preventDefault(); finish(true); }
        else if (e.key === 'Enter' && !(t instanceof HTMLTextAreaElement || t instanceof HTMLButtonElement || t instanceof HTMLSelectElement || e.shiftKey)) { e.preventDefault(); finish(false); }
      };
      const onDown = (e: PointerEvent) => { if (!box.contains(e.target as Node)) finish(false); };
      box.addEventListener('keydown', onKey);
      document.addEventListener('pointerdown', onDown, true);
      const cleanup = () => {
        box.removeEventListener('keydown', onKey);
        document.removeEventListener('pointerdown', onDown, true);
        box.remove();
        if (re.popup === close) re.popup = undefined;
      };
      const close = () => finish(false);
      re.popup = close;
      if (pc.afterGuiAttached) pc.afterGuiAttached();
      else box.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    };
  }

  /** Editor for one cell of the row being edited. */
  private renderRowEditor(cell: HTMLElement, node: RowNode<T>, col: Column<T>): void {
    const re = this.rowEdit!;
    const spec = this.editorSpec(col, node, re.rowIndex);
    if (spec.custom) {
      this.renderRowCustomEditor(cell, node, col, spec);
      return;
    }
    const current = re.drafts.has(col.colId) ? re.drafts.get(col.colId) : this.editValueOf(col, node);
    const { input } = this.createEditorInput(col, node, current);
    if (re.drafts.has(col.colId) && !(input instanceof HTMLSelectElement)) input.value = String(current ?? '');
    const sync = () => re.drafts.set(col.colId, input instanceof HTMLSelectElement
      ? (col.colDef.cellEditor === 'checkbox' || typeof this.valueOf(col, node) === 'boolean' ? input.value === 'true' : coerceSelect(input.value, this.selectValues(col, node)))
      : input.value);
    input.addEventListener('input', sync);
    input.addEventListener('change', sync);
    input.addEventListener('keydown', (e) => {
      const ev = e as KeyboardEvent;
      ev.stopPropagation();
      if (ev.key === 'Escape') {
        ev.preventDefault();
        this.cancelRowEdit();
      } else if (ev.key === 'Enter' && !(input instanceof HTMLTextAreaElement && ev.shiftKey)) {
        ev.preventDefault();
        sync();
        this.saveRowEdit();
      }
    });
    const err = re.errors.get(col.colId);
    if (err) input.setAttribute('aria-invalid', 'true');
    const kids: Node[] = [input];
    if (err) kids.push(h('div', { class: 'agr-cell-error', role: 'alert', text: err }));
    cell.classList.add('agr-cell-editing');
    cell.replaceChildren(...kids);
  }

  private onEditorKey(e: KeyboardEvent): void {
    if (this.editing && this.keySuppressed(e, this.editing.col, this.editing.node, true)) return;
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      this.stopEditing(true);
      this.eViewport.focus();
    } else if (e.key === 'Enter' && e.altKey && this.bulkCells) {
      // bulk editing: Alt+Enter writes the value to every cell of the range (one undo step)
      e.preventDefault();
      this.commitBulkEdit();
    } else if (e.key === 'Enter' && !(this.editing?.input instanceof HTMLTextAreaElement && e.shiftKey)) {
      e.preventDefault();
      const pos = this.editing ? { r: this.editing.rowIndex, c: this.editing.col.colId } : null;
      if (this.stopEditing(false) && pos) {
        this.eViewport.focus();
        // the focus stays on the cell (AG Grid); enterNavigatesVerticallyAfterEdit moves it down (Shift+Enter up)
        const step = this.options.enterNavigatesVerticallyAfterEdit ? (e.shiftKey ? -1 : 1) : 0;
        this.setFocusedCell(clamp(pos.r + step, 0, this.getDisplayedRowCount() - 1), pos.c);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const ed = this.editing;
      if (!ed) return;
      if (this.options.tabToNextCell) {
        // your callback picks the next cell while editing (editing: true)
        let next: unknown;
        try {
          const nd = this.nextTabCell(ed.rowIndex, ed.col.colId, e.shiftKey);
          next = this.options.tabToNextCell({ backwards: e.shiftKey, editing: true, previousCellPosition: this.cellPos(ed.rowIndex, ed.col.colId), nextCellPosition: nd ? this.cellPos(nd.rowIndex, nd.colId) : null, api: this as GridApi<T>, context: this.options.context } as never);
        } catch (err) {
          console.error('Aurum Grid: tabToNextCell threw', err);
        }
        if (next === true) return; // stay in the editor
        if (next && typeof next === 'object') {
          const t = this.toFocusTarget(next);
          if (this.stopEditing(false) && t) {
            const node = this.getDisplayedRowAtIndex(t.rowIndex);
            const col = this.getColumn(t.colId);
            this.eViewport.focus();
            if (node && col && this.isCellEditable(col, node) && !this.options.suppressStartEditOnTab) this.startEditingCell({ rowIndex: t.rowIndex, colKey: t.colId });
            else this.setFocusedCell(t.rowIndex, t.colId);
          }
          return;
        }
        if (next === false) {
          this.stopEditing(false);
          return;
        }
      }
      if (this.stopEditing(false)) this.tabToNextEditable(ed.rowIndex, ed.col.colId, e.shiftKey);
    }
  }

  private tabToNextEditable(rowIndex: number, colId: string, back: boolean): void {
    const cols = this.displayedCols;
    let r = rowIndex;
    let c = cols.findIndex((x) => x.colId === colId);
    for (let guard = 0; guard < cols.length * 3; guard++) {
      c += back ? -1 : 1;
      if (c >= cols.length) {
        c = 0;
        r++;
      } else if (c < 0) {
        c = cols.length - 1;
        r--;
      }
      if (r < 0 || r >= this.getDisplayedRowCount()) break;
      const node = this.getDisplayedRowAtIndex(r)!;
      if (this.isCellEditable(cols[c], node) && !cols[c].isSuppressNavigable(node)) {
        // suppressStartEditOnTab: Tab only moves the focus to the next editable cell
        if (this.options.suppressStartEditOnTab) {
          this.eViewport.focus();
          this.setFocusedCell(r, cols[c].colId);
        } else this.startEditingCell({ rowIndex: r, colKey: cols[c].colId });
        return;
      }
    }
    this.eViewport.focus();
  }

  /** Returns true if editing stopped (false if the value was rejected). */
  stopEditing(cancel = false): boolean {
    this.formulaAssistCleanup?.();
    const ed = this.editing;
    if (!ed) return true;
    if (this.bulkCells) {
      this.bulkCells = null;
      this.dispatch('bulkEditingStopped', { changes: [] } as Partial<GridEvent<T>>);
    }
    if (ed.comp) {
      if (!cancel && !ed.comp.isCancelAfterEnd?.()) {
        let v: unknown;
        try {
          v = ed.comp.getValue();
        } catch {
          v = this.valueOf(ed.col, ed.node);
        }
        const old = this.valueOf(ed.col, ed.node);
        if (!this.valuesEqual(ed.col, old, v)) {
          const before = this.undoStack.length + this.pending.size;
          const accepted = this.setCellValue(ed.node, ed.col.colId, v, 'edit');
          if (!accepted && before === this.undoStack.length + this.pending.size && ed.error.textContent) {
            const f = (ed.popup ?? ed.comp.getGui()).querySelector<HTMLElement>('input, select, textarea, button');
            f?.focus();
            return false;
          }
        }
      }
      this.editing = null;
      ed.cleanup?.();
      try {
        ed.comp.destroy?.();
      } catch {
        /* editor cleanup errors must not break the grid */
      }
      const cell = this.renderedRows.get(ed.node.id)?.cells.get(ed.col.colId);
      cell?.classList.remove('agr-cell-editing', 'agr-cell-editing-popup');
      this.refreshRowCells(ed.node);
      this.dispatch('cellEditingStopped', { node: ed.node, column: ed.col, colId: ed.col.colId, cancelled: cancel } as Partial<GridEvent<T>>, this.options.onCellEditingStopped);
      return true;
    }
    if (!cancel && ed.input) {
      const raw = ed.input.value;
      const old = this.valueOf(ed.col, ed.node);
      const typed: unknown = ed.input instanceof HTMLSelectElement
        ? (ed.col.colDef.cellEditor === 'checkbox' || typeof old === 'boolean' ? raw === 'true' : coerceSelect(raw, this.selectValues(ed.col, ed.node)))
        : raw;
      const before = this.undoStack.length + this.pending.size;
      const accepted = Object.is(old, typed) || String(old ?? '') === raw ? true : this.setCellValue(ed.node, ed.col.colId, typed, 'edit');
      if (!accepted && before === this.undoStack.length + this.pending.size && ed.error.textContent) {
        ed.input.focus();
        return false;
      }
    }
    this.editing = null;
    this.refreshRowCells(ed.node);
    this.dispatch('cellEditingStopped', { node: ed.node, column: ed.col, colId: ed.col.colId, cancelled: cancel } as Partial<GridEvent<T>>, this.options.onCellEditingStopped);
    return true;
  }

  getEditingCells(): CellPosition[] {
    if (this.rowEdit) {
      const re = this.rowEdit;
      return this.displayedCols.filter((c) => this.isCellEditable(c, re.node)).map((c) => ({ rowIndex: re.rowIndex, colId: c.colId }));
    }
    return this.editing ? [{ rowIndex: this.editing.rowIndex, colId: this.editing.col.colId }] : [];
  }

  /* ======================================================================
   * Focus & navigation
   * ==================================================================== */

  setFocusedCell(rowIndex: number, colKey: string | Column<T>, scroll = true): void {
    if (typeof colKey !== 'string') colKey = colKey.colId;
    const count = this.getDisplayedRowCount();
    if (!count && rowIndex >= 0) return;
    // suppressCellFocus / suppressHeaderFocus: those cells never take the focus
    if (rowIndex >= 0 && this.options.suppressCellFocus) return;
    if (rowIndex < 0 && this.options.suppressHeaderFocus) return;
    const r = clamp(rowIndex, -1, count - 1);
    const prev = this.focused;
    this.focused = { rowIndex: r, colId: colKey };
    if (scroll) {
      if (r >= 0) this.ensureIndexVisible(r);
      this.ensureColumnVisible(colKey);
    }
    this.paintFocus(prev);
    if (!prev || prev.rowIndex !== r || prev.colId !== colKey) {
      if (r < 0) this.dispatch('headerFocused', { column: this.getColumn(colKey) ?? null } as Partial<GridEvent<T>>);
      const node = r >= 0 ? this.getDisplayedRowAtIndex(r) : null;
      this.dispatch('cellFocused', { rowIndex: r, colId: colKey, node, column: this.getColumn(colKey) ?? null }, this.options.onCellFocused);
    }
  }

  getFocusedCell(): CellPosition | null {
    return this.focused ? { ...this.focused } : null;
  }

  clearFocusedCell(): void {
    const prev = this.focused;
    this.focused = null;
    this.paintFocus(prev);
  }

  private cellDomId(rowIndex: number, colId: string): string {
    return `${this.gridId}-r${rowIndex}-${colId.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  }

  private paintFocus(prev: CellPosition | null): void {
    if (prev) {
      const el = this.findCellEl(prev.rowIndex, prev.colId);
      el?.classList.remove('agr-cell-focus');
    }
    if (!this.focused) {
      this.eViewport.removeAttribute('aria-activedescendant');
      return;
    }
    const el = this.findCellEl(this.focused.rowIndex, this.focused.colId);
    if (el) {
      el.classList.add('agr-cell-focus');
      this.eViewport.setAttribute('aria-activedescendant', el.id);
    } else {
      this.eViewport.removeAttribute('aria-activedescendant');
    }
  }

  findCellEl(rowIndex: number, colId: string): HTMLElement | null {
    if (rowIndex < 0) return this.eHeader.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${cssEscape(colId)}"]`);
    const node = this.getDisplayedRowAtIndex(rowIndex);
    if (!node) return null;
    return this.renderedRows.get(node.id)?.cells.get(colId) ?? null;
  }

  ensureIndexVisible(index: number, position?: 'top' | 'middle' | 'bottom'): void {
    if (index < 0 || index >= this.getDisplayedRowCount()) return;
    const top = this.offsets[index];
    const bottom = this.offsets[index + 1];
    const vh = this.bodyViewportHeight();
    const st = this.eViewport.scrollTop;
    let next = st;
    if (position === 'top') next = top;
    else if (position === 'middle') next = top - vh / 2;
    else if (position === 'bottom') next = bottom - vh;
    else if (top < st) next = top;
    else if (bottom > st + vh) next = bottom - vh;
    if (next !== st) {
      this.eViewport.scrollTop = Math.max(0, next);
      this.onScroll(true);
    }
  }

  ensureColumnVisible(colId: string): void {
    const col = this.getColumn(colId);
    if (!col || col.pinned) return;
    const x = this.colX.get(colId);
    if (x == null) return;
    const vw = this.viewportWidth();
    const sl = this.scrollX();
    const minX = sl + this.leftWidth;
    const maxX = sl + vw - this.rightWidth;
    let next = sl;
    if (x < minX) next = x - this.leftWidth;
    else if (x + col.actualWidth > maxX) next = x + col.actualWidth - vw + this.rightWidth;
    if (next !== sl) {
      this.setScrollX(Math.max(0, next));
      this.onScroll(true);
    }
  }

  getVerticalPixelRange(): { top: number; bottom: number } {
    const top = this.eViewport.scrollTop;
    return { top, bottom: top + this.bodyViewportHeight() };
  }

  getRenderedRange(): { first: number; last: number } {
    return { ...this.renderedRange };
  }

  /** Buttons/links rendered inside a cell (row actions, custom renderers) — reached with Enter, AG Grid #2667. */
  private cellControls(cell: Element | null | undefined): HTMLElement[] {
    if (!cell) return [];
    return [...cell.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not(.agr-row-checkbox):not([disabled]), select:not([disabled]), [role="button"]')]
      .filter((el) => !el.closest('.agr-cell-editor, .agr-cell-editor-host'));
  }

  /** The value a column filter tests: colDef.filterValueGetter, then keyCreator for the set filter. */
  filterValueOf(col: Column<T>, node: RowNode<T>, filterType?: string): unknown {
    const fvg = col.colDef.filterValueGetter;
    let v: unknown;
    if (fvg != null) {
      try {
        v = callable(fvg)!({
          data: node.data, node, colDef: col.colDef, column: col, api: this, context: this.options.context,
          getValue: (field: string) => {
            const other = this.colById.get(field);
            return other && other !== col ? this.valueOf(other, node) : getPath(node.data, field);
          },
        } as never);
      } catch (err) {
        console.error('Aurum Grid: filterValueGetter threw', err);
      }
    } else v = this.valueOf(col, node);
    if (filterType === 'set' && col.colDef.keyCreator && v != null) {
      try {
        return col.colDef.keyCreator({ value: v, data: node.data, node, colDef: col.colDef, column: col, api: this });
      } catch (err) {
        console.error('Aurum Grid: keyCreator threw', err);
      }
    }
    return v;
  }

  /** colDef.equals decides whether a value changed (default: same value, or same JSON for objects). */
  private valuesEqual(col: Column<T>, a: unknown, b: unknown): boolean {
    const eq = col.colDef.equals;
    if (eq) {
      try {
        return !!eq(a, b);
      } catch (err) {
        console.error('Aurum Grid: equals threw', err);
      }
    }
    return sameValue(a, b);
  }

  /** The text Find searches in a cell (colDef.getFindText, else the formatted value). */
  private findTextOf(col: Column<T>, node: RowNode<T>): string {
    const fn = col.colDef.getFindText;
    if (fn) {
      try {
        return String(fn({ value: this.valueOf(col, node), node, data: node.data, column: col, colDef: col.colDef, api: this }) ?? '');
      } catch (err) {
        console.error('Aurum Grid: getFindText threw', err);
      }
    }
    return this.formattedOf(col, node);
  }

  /** The text the quick filter searches in a cell. */
  /** A cell's quick-filter text, as AG Grid: the filter value (filterValueGetter or value), or colDef.getQuickFilterText; null and undefined give ''. */
  quickFilterTextOf(col: Column<T>, node: RowNode<T>): string {
    // a masked column only offers its masked text, so the quick filter can't reveal the value
    if (col.masked) return this.formattedOf(col, node);
    const value = this.filterValueOf(col, node);
    const fn = col.colDef.getQuickFilterText;
    if (fn) {
      try {
        return String(fn({ value, node, data: node.data, column: col, colDef: col.colDef, api: this }) ?? '');
      } catch (err) {
        console.error('Aurum Grid: getQuickFilterText threw', err);
      }
    }
    return value == null ? '' : String(value);
  }

  /** A colDef flag given as a boolean or a callback (checkboxSelection, rowDrag, suppressPaste, …). */
  private flagFor(v: boolean | ((p: never) => boolean) | undefined | null, params: unknown): boolean {
    if (typeof v !== 'function') return !!v;
    try {
      return !!(v as (p: unknown) => boolean)(params);
    } catch (err) {
      console.error('Aurum Grid: column callback threw', err);
      return false;
    }
  }

  /** colDef.suppressKeyboardEvent: true lets the browser / your code handle the key instead of the grid. */
  private keySuppressed(e: KeyboardEvent, col: Column<T>, node: RowNode<T>, editing: boolean): boolean {
    const fn = col.colDef.suppressKeyboardEvent;
    if (!fn) return false;
    try {
      return !!fn({ event: e, editing, node, data: node.data, column: col, colDef: col.colDef, api: this });
    } catch (err) {
      console.error('Aurum Grid: suppressKeyboardEvent threw', err);
      return false;
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (this.editing) return;
    const kf = this.focused;
    const kcol = kf ? this.getColumn(kf.colId) : null;
    if (kf && kcol) {
      if (kf.rowIndex < 0) {
        if (kcol.colDef.suppressHeaderKeyboardEvent?.({ event: e, column: kcol, colDef: kcol.colDef, api: this })) return;
      } else {
        const knode = this.getDisplayedRowAtIndex(kf.rowIndex);
        if (knode) {
          this.dispatch('cellKeyDown', { node: knode, data: knode.data, column: kcol, colId: kcol.colId, rowIndex: kf.rowIndex, value: this.valueOf(kcol, knode), event: e });
          if (this.keySuppressed(e, kcol, knode, false)) return;
        }
      }
    }
    // Keyboard focus is on a control inside a cell: Tab cycles within the cell, Escape returns to the grid.
    const t = e.target as HTMLElement;
    const inCell = t !== this.eViewport ? t.closest<HTMLElement>('.agr-cell') : null;
    if (inCell && !this.rowEdit) {
      const ctl = this.cellControls(inCell);
      if (e.key === 'Escape') {
        e.preventDefault();
        this.eViewport.focus({ preventScroll: true });
      } else if (e.key === 'Tab' && ctl.length) {
        e.preventDefault();
        const i = ctl.indexOf(t);
        ctl[(i + (e.shiftKey ? -1 : 1) + ctl.length) % ctl.length].focus();
      }
      return; // Enter / Space activate the control natively
    }
    if (this.rowEdit) {
      if (e.key === 'Escape') this.cancelRowEdit();
      else if (e.key === 'Enter') this.saveRowEdit();
      return;
    }
    // Ctrl/Cmd+F opens the find bar (findBar); F3 / Shift+F3 go to the next / previous match
    if ((e.ctrlKey || e.metaKey) && (e.key === 'f' || e.key === 'F') && this.options.findBar) {
      e.preventDefault();
      this.openFindBar();
      return;
    }
    if (e.key === 'F3' && this.findQuery()) {
      e.preventDefault();
      if (e.shiftKey) this.findPrevious();
      else this.findNext();
      return;
    }
    // Ctrl+Space selects the focused column (Excel); Escape clears the column selection
    if ((e.ctrlKey || e.metaKey) && e.key === ' ' && this.focused && this.options.columnSelection) {
      e.preventDefault();
      const id = this.focused.colId;
      this.setColumnsSelected([id], !this.selectedColumns.has(id), !e.shiftKey);
      return;
    }
    if (e.key === 'Escape' && this.selectedColumns.size) this.clearColumnSelection();
    for (const hook of this.hooks.keyDown) if (hook(e)) return;
    if (this.rowDrag.handleKey(e)) return;
    // In RTL the next column is to the left: swap the arrow keys for navigation and resizing.
    if (this.rtl && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e = new Proxy(e, { get: (t, k) => (k === 'key' ? (t.key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft') : typeof (t as any)[k] === 'function' ? (t as any)[k].bind(t) : (t as any)[k]) });
    }
    const count = this.getDisplayedRowCount();
    const cols = this.displayedCols;
    if (!cols.length) return;
    const f = this.focused ?? { rowIndex: count ? 0 : -1, colId: cols[0].colId };
    let ci = Math.max(0, cols.findIndex((c) => c.colId === f.colId));
    let r = f.rowIndex;
    const ctrl = e.ctrlKey || e.metaKey;
    const pageRows = Math.max(1, Math.floor(this.bodyViewportHeight() / this.baseRowHeight()) - 1);
    const node = r >= 0 ? this.getDisplayedRowAtIndex(r) : undefined;
    const col = cols[ci];

    // Header keyboard support
    if (r === -1) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (col.colDef.headerCheckboxSelection && e.key === ' ') this.toggleHeaderSelection();
        else this.cycleSort(col, this.multiSortFor(e));
        return;
      }
      if ((e.altKey && e.key === 'ArrowDown') || (ctrl && e.key === 'Enter')) {
        e.preventDefault();
        const cell = this.findCellEl(-1, col.colId);
        if (cell) this.openColumnMenu(col, cell);
        return;
      }
      if (e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && col.resizable) {
        e.preventDefault();
        this.setColumnWidths([{ key: col.colId, newWidth: col.actualWidth + (e.key === 'ArrowRight' ? 16 : -16) }]);
        this.announce(this.t('columnWidth', '{0} width {1} pixels', [col.headerName, col.actualWidth]));
        return;
      }
    }

    switch (e.key) {
      case 'ArrowDown':
        r = Math.min(count - 1, ctrl ? count - 1 : r + 1);
        if (e.shiftKey && this.selMode() === 'multiple' && r >= 0) this.extendRowSelection(f.rowIndex, r);
        break;
      case 'ArrowUp':
        r = Math.max(-1, ctrl ? 0 : r - 1);
        if (e.shiftKey && this.selMode() === 'multiple' && r >= 0) this.extendRowSelection(f.rowIndex, r);
        break;
      case 'ArrowRight':
        if (node && col.isAutoGroup && node.group && !node.expanded) {
          e.preventDefault();
          this.setRowNodeExpanded(node, true);
          return;
        }
        ci = ctrl ? cols.length - 1 : Math.min(cols.length - 1, ci + 1);
        break;
      case 'ArrowLeft':
        if (node && col.isAutoGroup && node.group && node.expanded) {
          e.preventDefault();
          this.setRowNodeExpanded(node, false);
          return;
        }
        ci = ctrl ? 0 : Math.max(0, ci - 1);
        break;
      case 'PageDown':
        r = Math.min(count - 1, r + pageRows);
        break;
      case 'PageUp':
        r = Math.max(0, r - pageRows);
        break;
      case 'Home':
        if (ctrl) r = 0;
        ci = 0;
        break;
      case 'End':
        if (ctrl) r = count - 1;
        ci = cols.length - 1;
        break;
      case 'Tab':
        // tabNavigation 'leave': one Tab leaves the grid (no long walk through every cell)
        if (this.options.tabNavigation === 'leave' && !this.options.tabToNextCell && !this.options.tabToNextHeader) return;
        if (this.moveByTab(e.shiftKey, e)) e.preventDefault();
        return; // otherwise the focus leaves the grid
      case ' ':
        if (node && this.selMode() && !e.shiftKey) {
          e.preventDefault();
          if (this.selMode() === 'single') this.setNodesSelected({ nodes: [node], newValue: !node.selected }, 'keyboard');
          else this.setNodesSelected({ nodes: [node], newValue: !node.selected }, 'keyboard');
          this.selectionAnchor = r;
        }
        return;
      case 'Enter':
      case 'F2':
        if (!node) return;
        e.preventDefault();
        // enterNavigatesVertically: Enter moves down (Shift+Enter up) instead of starting an edit
        if (e.key === 'Enter' && this.options.enterNavigatesVertically && !(col.isAutoGroup && node.group)) {
          this.setFocusedCell(clamp(r + (e.shiftKey ? -1 : 1), 0, this.getDisplayedRowCount() - 1), col.colId);
          return;
        }
        if (e.key === 'Enter' && !this.isCellEditable(col, node)) {
          const ctl = this.cellControls(this.renderedRows.get(node.id)?.cells.get(col.colId));
          if (ctl.length) {
            ctl[0].focus();
            return;
          }
        }
        if ((col.isAutoGroup && node.group) || (node.master && this.options.masterDetail && !this.isCellEditable(col, node))) {
          this.setRowNodeExpanded(node, !node.expanded);
          return;
        }
        this.startEditingCell({ rowIndex: r, colKey: col.colId });
        return;
      case 'Delete':
      case 'Backspace': {
        // enableCellEditingOnBackspace: Backspace opens the editor empty instead of clearing
        if (e.key === 'Backspace' && this.options.enableCellEditingOnBackspace && node && this.isCellEditable(col, node)) {
          e.preventDefault();
          this.startEditingCell({ rowIndex: r, colKey: col.colId, key: 'Backspace' });
          return;
        }
        // a cell range: clear every editable cell in it (one undo step)
        const rangeCells = [...this.hooks.cutCells].map((h) => h()).find((c) => c && c.length > 1);
        if (rangeCells) {
          e.preventDefault();
          this.dispatch('cellSelectionDeleteStart', { source: 'deleteKey' } as Partial<GridEvent<T>>);
          this.dispatch('rangeDeleteStart', { source: 'deleteKey' } as Partial<GridEvent<T>>);
          this.clearCells(rangeCells as Array<{ node: RowNode<T>; col: Column<T> }>, 'rangeDelete');
          this.dispatch('cellSelectionDeleteEnd', { source: 'deleteKey' } as Partial<GridEvent<T>>);
          this.dispatch('rangeDeleteEnd', { source: 'deleteKey' } as Partial<GridEvent<T>>);
          return;
        }
        if (node && this.isCellEditable(col, node)) {
          e.preventDefault();
          this.setCellValue(node, col.colId, col.isNumeric ? null : '', 'edit');
        }
        return;
      }
      case 'Escape':
        this.popups.close();
        return;
      default:
        if (ctrl && (e.key === 'z' || e.key === 'Z')) {
          e.preventDefault();
          if (e.shiftKey) this.redoCellEditing();
          else this.undoCellEditing();
          return;
        }
        if (ctrl && (e.key === 'y' || e.key === 'Y')) {
          e.preventDefault();
          this.redoCellEditing();
          return;
        }
        if (ctrl && (e.key === 'a' || e.key === 'A') && this.selMode() === 'multiple') {
          e.preventDefault();
          // with cell selection on, Ctrl+A selects every cell unless rowSelection.ctrlASelectsRows
          const cs = this.options.cellSelection;
          if (cs && this.selObj() && !this.selObj()!.ctrlASelectsRows && typeof (this as unknown as { addCellRange?: unknown }).addCellRange === 'function') {
            const cols = this.displayedCols.filter((c) => !c.isRowNumber && !c.isSelectionColumn);
            (this as unknown as { addCellRange(p: object): void }).addCellRange({ rowStartIndex: 0, rowEndIndex: this.getDisplayedRowCount() - 1, columnStart: cols[0].colId, columnEnd: cols[cols.length - 1].colId });
          } else this.selectAllFiltered();
          return;
        }
        if (!ctrl && !e.altKey && e.key.length === 1 && node && this.isCellEditable(col, node)) {
          e.preventDefault();
          this.startEditingCell({ rowIndex: r, colKey: col.colId, key: e.key });
        }
        return;
    }
    // suppressHeaderFocus / suppressCellFocus: arrows don't cross into the part that can't take focus
    if (r < 0 && this.options.suppressHeaderFocus) r = f.rowIndex < 0 ? 0 : f.rowIndex;
    if (r >= 0 && f.rowIndex < 0 && this.options.suppressCellFocus) r = -1;
    let target: { rowIndex: number; colId: string } | null = { rowIndex: r, colId: cols[ci].colId };
    if (f.rowIndex >= 0 && r >= 0 && this.options.navigateToNextCell) {
      // navigateToNextCell: your next cell, or null to stay where you are
      target = this.askCellPosition(this.options.navigateToNextCell, { key: e.key, event: e, previousCellPosition: this.cellPos(f.rowIndex, f.colId), nextCellPosition: this.cellPos(r, cols[ci].colId) });
    } else if (f.rowIndex < 0 && r < 0 && this.options.navigateToNextHeader) {
      const hp = this.askHeaderPosition(this.options.navigateToNextHeader, { key: e.key, event: e, previousHeaderPosition: this.headerPos(f.colId), nextHeaderPosition: this.headerPos(cols[ci].colId), headerRowCount: this.headerRowCount });
      target = hp;
    }
    e.preventDefault();
    if (!target) return;
    this.setFocusedCell(target.rowIndex, target.colId);
  }

  /* ---- AG Grid positions for the navigation callbacks ---- */
  private cellPos(rowIndex: number, colId: string): { rowIndex: number; column: Column<T>; rowPinned: null; colId: string } | null {
    const column = this.getColumn(colId);
    return column && rowIndex >= 0 && rowIndex < this.getDisplayedRowCount() ? { rowIndex, column, rowPinned: null, colId } : null;
  }
  /** Column group header rows above the column row. */
  private columnGroupDepth(): number {
    return this.headerGroupDepth();
  }
  /** Column group header rows: as deep as the deepest column (AG Grid), or only the shown columns with hidePaddedHeaderRows. */
  private headerGroupDepth(): number {
    const cols = this.options.hidePaddedHeaderRows ? this.displayedCols : this.columns;
    return Math.max(0, ...cols.map((c) => c.groupPath.length));
  }
  private headerPos(colId: string): { headerRowIndex: number; column: Column<T> } | null {
    const column = this.getColumn(colId);
    return column ? { headerRowIndex: this.columnGroupDepth(), column } : null;
  }
  /** Read a callback's CellPosition: null stays, a position (column or colId) moves. */
  private askCellPosition(fn: (p: never) => unknown, params: Record<string, unknown>): { rowIndex: number; colId: string } | null {
    let res: unknown;
    try {
      res = fn({ ...params, api: this, context: this.options.context } as never);
    } catch (err) {
      console.error('Aurum Grid: navigation callback threw', err);
      return null;
    }
    return this.toFocusTarget(res);
  }
  private toFocusTarget(res: unknown): { rowIndex: number; colId: string } | null {
    if (!res || typeof res !== 'object') return null;
    const p = res as { rowIndex?: number; column?: Column<T> | string; colId?: string; headerRowIndex?: number };
    const col = p.colId ?? (typeof p.column === 'string' ? p.column : p.column && 'colId' in p.column ? p.column.colId : undefined);
    if (col == null) return null;
    // a column group (headerRowIndex in the group rows): its first leaf column's header
    const real = this.getColumn(col) ? col : (p.column as unknown as { getLeafColumns?: () => Column<T>[] })?.getLeafColumns?.()[0]?.colId;
    if (!real) return null;
    if (p.headerRowIndex != null) return { rowIndex: -1, colId: real };
    return p.rowIndex == null ? null : { rowIndex: p.rowIndex, colId: real };
  }
  private askHeaderPosition(fn: (p: never) => unknown, params: Record<string, unknown>): { rowIndex: number; colId: string } | null {
    let res: unknown;
    try {
      res = fn({ ...params, api: this, context: this.options.context } as never);
    } catch (err) {
      console.error('Aurum Grid: navigation callback threw', err);
      return null;
    }
    if (!res || typeof res !== 'object') return null;
    const hp = res as { headerRowIndex: number; column: Column<T> | ColumnGroup<T> };
    const t = this.toFocusTarget({ headerRowIndex: hp.headerRowIndex ?? 0, column: hp.column });
    // the floating filter row: put the focus in that column's floating filter
    if (t && hp.headerRowIndex > this.columnGroupDepth()) {
      queueMicrotask(() => this.focusFloatingFilter(t.colId));
    }
    return t;
  }
  private focusFloatingFilter(colId: string): boolean {
    const el = this.eHeader.querySelector<HTMLElement>(`.agr-floating-row [data-col-id="${cssEscape(colId)}"] input, .agr-floating-row [data-col-id="${cssEscape(colId)}"] button`);
    el?.focus();
    return !!el;
  }

  /** The next cell for Tab (skips colDef.suppressNavigable), or null at the end of the grid. */
  private nextTabCell(rowIndex: number, colId: string, back: boolean): { rowIndex: number; colId: string } | null {
    const cols = this.displayedCols;
    const count = this.getDisplayedRowCount();
    let r = rowIndex;
    let c = cols.findIndex((x) => x.colId === colId);
    for (let guard = 0; guard < cols.length * 4 + 4; guard++) {
      c += back ? -1 : 1;
      if (c >= cols.length) {
        c = 0;
        r++;
      } else if (c < 0) {
        c = cols.length - 1;
        r--;
      }
      if (r < 0 || r >= count) return null;
      const node = this.getDisplayedRowAtIndex(r);
      if (node && !cols[c].isSuppressNavigable(node)) return { rowIndex: r, colId: cols[c].colId };
    }
    return null;
  }

  /**
   * Tab / Shift+Tab: header cells left to right, then the body cells row by row (AG Grid). tabToNextHeader,
   * tabToNextCell and tabToNextGridContainer can change it. Returns true when the grid moved (or kept) the focus.
   */
  private moveByTab(back: boolean, event?: KeyboardEvent): boolean {
    const cols = this.displayedCols;
    if (!cols.length) return false;
    const f = this.focused ?? { rowIndex: this.getDisplayedRowCount() ? 0 : -1, colId: cols[0].colId };
    const navigable = cols.filter((c) => !c.colDef.suppressNavigable);
    const count = this.getDisplayedRowCount();
    const bodyOn = !this.options.suppressCellFocus && count > 0;
    const headOn = !this.options.suppressHeaderFocus;
    let next: { rowIndex: number; colId: string } | null;
    if (f.rowIndex < 0) {
      const i = navigable.findIndex((c) => c.colId === f.colId);
      const j = i + (back ? -1 : 1);
      if (j >= 0 && j < navigable.length) next = { rowIndex: -1, colId: navigable[j].colId };
      else if (!back && bodyOn) next = cols[0].colDef.suppressNavigable ? this.nextTabCell(0, cols[0].colId, false) : { rowIndex: 0, colId: cols[0].colId };
      else next = null;
      if (this.options.tabToNextHeader) {
        let res: unknown;
        try {
          res = this.options.tabToNextHeader({ backwards: back, previousHeaderPosition: this.headerPos(f.colId), nextHeaderPosition: next && next.rowIndex < 0 ? this.headerPos(next.colId) : null, headerRowCount: this.headerRowCount, api: this as GridApi<T>, context: this.options.context } as never);
        } catch (err) {
          console.error('Aurum Grid: tabToNextHeader threw', err);
          res = undefined;
        }
        if (res === true) return true; // stay
        if (res === false) return false; // the browser moves the focus
        if (res && typeof res === 'object') next = this.toFocusTarget({ headerRowIndex: (res as { headerRowIndex: number }).headerRowIndex ?? 0, column: (res as { column: unknown }).column });
      }
    } else {
      next = this.nextTabCell(f.rowIndex, f.colId, back);
      if (!next && back && headOn && navigable.length) next = { rowIndex: -1, colId: navigable[navigable.length - 1].colId };
      if (this.options.tabToNextCell) {
        let res: unknown;
        try {
          res = this.options.tabToNextCell({ backwards: back, editing: !!this.editing, previousCellPosition: this.cellPos(f.rowIndex, f.colId), nextCellPosition: next && next.rowIndex >= 0 ? this.cellPos(next.rowIndex, next.colId) : null, api: this as GridApi<T>, context: this.options.context } as never);
        } catch (err) {
          console.error('Aurum Grid: tabToNextCell threw', err);
          res = undefined;
        }
        if (res === true) return true;
        if (res === false) return false;
        if (res && typeof res === 'object') next = this.toFocusTarget(res);
      }
    }
    // crossing between the grid's containers (header ↔ body, or out of the grid): tabToNextGridContainer
    const fromC: 'header' | 'body' = f.rowIndex < 0 ? 'header' : 'body';
    const toC: 'header' | 'body' | null = !next ? null : next.rowIndex < 0 ? 'header' : 'body';
    if (this.options.tabToNextGridContainer && toC !== fromC) {
      let res: unknown;
      try {
        res = this.options.tabToNextGridContainer({
          backwards: back, previousContainer: fromC, nextContainer: toC, defaultTarget: next ? (next.rowIndex < 0 ? this.headerPos(next.colId) : this.cellPos(next.rowIndex, next.colId)) : null,
          event, api: this as GridApi<T>, context: this.options.context,
        } as never);
      } catch (err) {
        console.error('Aurum Grid: tabToNextGridContainer threw', err);
      }
      if (res === true) return true; // stay
      if (res === false) return false; // the browser moves the focus
      if (res === 'header' || res === 'body') {
        // a container: its first (or, going back, last) focusable cell
        const firstCol = navigable[back ? navigable.length - 1 : 0];
        if (!firstCol) return false;
        if (res === 'header') next = headOn ? { rowIndex: -1, colId: firstCol.colId } : null;
        else next = bodyOn ? (back ? { rowIndex: count - 1, colId: firstCol.colId } : { rowIndex: 0, colId: firstCol.colId }) : null;
      } else if (res && typeof res === 'object') {
        const r = res as { rowIndex?: number; headerRowIndex?: number };
        // rowIndex -1 / headerRowIndex -1: that container's default cell
        if (r.rowIndex === -1 || r.headerRowIndex === -1) {
          const firstCol = navigable[0];
          next = firstCol ? (r.headerRowIndex === -1 ? { rowIndex: -1, colId: firstCol.colId } : { rowIndex: 0, colId: firstCol.colId }) : null;
        } else next = this.toFocusTarget(res);
      }
    }
    if (!next) return false;
    this.setFocusedCell(next.rowIndex, next.colId);
    return true;
  }

  /** AG Grid: move the focus (or the editor) to the next cell, as Tab does. False at the end of the grid. */
  tabToNextCell(event?: KeyboardEvent): boolean {
    return this.tabStep(false, event);
  }
  /** AG Grid: as Shift+Tab. */
  tabToPreviousCell(event?: KeyboardEvent): boolean {
    return this.tabStep(true, event);
  }
  private tabStep(back: boolean, event?: KeyboardEvent): boolean {
    const ed = this.editing;
    if (ed) {
      const from = { rowIndex: ed.rowIndex, colId: ed.col.colId };
      if (!this.stopEditing(false)) return false;
      this.tabToNextEditable(from.rowIndex, from.colId, back);
      return !!this.editing || !!this.focused;
    }
    return this.moveByTab(back, event);
  }

  /** AG Grid: focus a column header (or its floating filter). A column group focuses its first column. */
  setFocusedHeader(colKey: string | Column<T> | ColumnGroup<T>, floatingFilter = false): void {
    const col = typeof colKey === 'string' ? this.getColumn(colKey) ?? this.getColumnGroup(colKey)?.getLeafColumns()[0] : colKey instanceof Column ? colKey : colKey.getLeafColumns()[0];
    if (!col) return;
    this.eViewport.focus({ preventScroll: true });
    this.setFocusedCell(-1, col.colId);
    if (floatingFilter) this.focusFloatingFilter(col.colId);
  }

  private extendRowSelection(from: number, to: number): void {
    if (this.selectionAnchor == null) this.selectionAnchor = from;
    const [a, b] = [Math.min(this.selectionAnchor, to), Math.max(this.selectionAnchor, to)];
    const nodes: RowNode<T>[] = [];
    for (let i = a; i <= b; i++) {
      const n = this.getDisplayedRowAtIndex(i);
      if (n) nodes.push(n);
    }
    const keepSel = new Set(nodes);
    this.setNodesSelected({ nodes: this.getSelectedNodes().filter((n) => !keepSel.has(n)), newValue: false }, 'keyboard');
    this.setNodesSelected({ nodes, newValue: true }, 'keyboard');
  }

  /* ======================================================================
   * Pagination
   * ==================================================================== */

  private pageSize(): number {
    // paginationAutoPageSize: as many rows as fit in the grid's height
    if (this.options.paginationAutoPageSize) {
      const h0 = this.bodyViewportHeight();
      const rh = this.theme.rowHeight || 1;
      if (h0 > 0) return Math.max(1, Math.floor(h0 / rh));
    }
    const size = Math.floor(Number(this.options.paginationPageSize ?? 100));
    return Number.isFinite(size) && size >= 1 ? size : 100;
  }
  private lastAutoPageSize = 0;

  /**
   * What a page counts. AG Grid: top-level rows, each with its open children and detail rows (pages may run
   * longer); paginateChildRows: every row on its own.
   */
  private paginationUnits(flat: RowNode<T>[]): RowNode<T>[][] {
    const grouped = !this.options.paginateChildRows && (this.getRowGroupColumns().length > 0 || !!this.options.treeData || !!this.options.masterDetail);
    if (!grouped) return flat.map((n) => [n]);
    const units: RowNode<T>[][] = [];
    for (const n of flat) {
      const top = (n.detail ? n.detailOf : n)?.level ?? 0;
      if (!units.length || (!n.detail && top === 0 && !n.footer) || (n.footer && n.level === -1)) units.push([n]);
      else units[units.length - 1].push(n);
    }
    return units;
  }

  paginationGetCurrentPage(): number {
    return this.page;
  }

  paginationGetTotalPages(): number {
    if (!this.options.pagination || this.infiniteModel) return 1;
    return Math.max(1, Math.ceil(this.paginationUnits(this.clientModel.flat).length / this.pageSize()));
  }

  paginationGetPageSize(): number {
    return this.pageSize();
  }

  paginationGoToPage(page: number): void {
    const p = clamp(page, 0, this.paginationGetTotalPages() - 1);
    if (p === this.page) return;
    this.page = p;
    this.refreshModel({ resetScroll: !this.options.suppressScrollOnNewData });
    this.dispatch('paginationChanged', { newPage: true } as Partial<GridEvent<T>>, this.options.onPaginationChanged);
    this.announce(this.t('pageOf', 'Page {0} of {1}', [p + 1, this.paginationGetTotalPages()]));
  }

  paginationGoToNextPage(): void {
    this.paginationGoToPage(this.page + 1);
  }

  paginationGoToPreviousPage(): void {
    this.paginationGoToPage(this.page - 1);
  }

  paginationGoToFirstPage(): void {
    this.paginationGoToPage(0);
  }

  paginationGoToLastPage(): void {
    this.paginationGoToPage(this.paginationGetTotalPages() - 1);
  }

  setPaginationPageSize(size: number): void {
    this.options.paginationPageSize = size;
    this.page = 0;
    this.refreshModel({ resetScroll: true });
    this.dispatch('paginationChanged', {}, this.options.onPaginationChanged);
  }

  /* ======================================================================
   * Export & clipboard
   * ==================================================================== */

  private exportColumns(keys?: string[]): Column<T>[] {
    if (keys) return keys.map((k) => this.getColumn(k)).filter((c): c is Column<T> => !!c);
    return this.displayedCols.filter((c) => !c.isRowNumber && !(c.colDef.checkboxSelection && !c.colDef.field && !c.colDef.valueGetter));
  }

  getExportMatrix(params: { columnKeys?: string[]; onlySelected?: boolean; useFormatted?: boolean; skipHeader?: boolean } = {}): {
    header: string[];
    rows: string[][];
    columns: Column<T>[];
    nodes: RowNode<T>[];
  } {
    const cols = this.exportColumns(params.columnKeys);
    const nodes = params.onlySelected ? this.getSelectedNodes() : this.infiniteModel ? this.infiniteModel.getLoadedNodes() : this.exportNodes();
    const fmt = params.useFormatted !== false;
    const rows = nodes.map((n) =>
      cols.map((c) => {
        // colDef.useValueFormatterForExport: false exports the raw value
        if ((fmt && c.colDef.useValueFormatterForExport !== false) || c.masked) return this.formattedOf(c, n);
        const v = this.valueOf(c, n);
        return v == null ? '' : v instanceof Date ? isoDate(v) : String(v);
      }),
    );
    return { header: cols.map((c) => c.headerName), rows, columns: cols, nodes };
  }

  /** Groups are exported as their flattened, expanded view plus all leaves. */
  private exportNodes(): RowNode<T>[] {
    if (!this.getRowGroupColumns().length && !this.options.treeData) return this.getFilteredSortedLeaves();
    const out: RowNode<T>[] = [];
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        out.push(n);
        if (n.childrenAfterFilter.length) walk(n.childrenAfterFilter);
      }
    };
    walk(this.clientModel.root.childrenAfterFilter);
    return out;
  }

  /* ---- export (AG Grid's grid serializer: columns, header rows, group rows, pinned rows, custom content) ---- */

  /** The columns an export uses (AG Grid getColumnsToExport). */
  exportColumnsFor(params: BaseExportParams<T>): Column<T>[] {
    const special = (c: Column<T>) => !c.isSelectionColumn && (!c.isRowNumber || !!params.exportRowNumbers)
      && !(c.colDef.checkboxSelection && !c.colDef.field && !c.colDef.valueGetter);
    if (params.columnKeys?.length) {
      return params.columnKeys.map((k) => (typeof k === 'string' ? this.getColumn(k) : k)).filter((c): c is Column<T> => !!c && special(c));
    }
    const base = params.allColumns && !this.options.pivotMode ? this.allColumnsIncludingAuto() : this.displayedCols;
    return base.filter((c) => special(c) && !(params.skipRowGroups && !this.options.treeData && c.isAutoGroup));
  }

  /** The body rows an export walks, in order (filters / skips are applied by the caller). */
  private exportBodyRows(params: BaseExportParams<T>): RowNode<T>[] {
    if (params.rowPositions) {
      return params.rowPositions.filter((p) => p.rowPinned == null).sort((a, b) => a.rowIndex - b.rowIndex)
        .map((p) => this.getDisplayedRowAtIndex(p.rowIndex)).filter((n): n is RowNode<T> => !!n);
    }
    if (this.infiniteModel) {
      if (params.onlySelected || params.onlySelectedAllPages) return this.getSelectedNodes();
      return this.infiniteModel.getLoadedNodes();
    }
    if (params.onlySelectedAllPages) {
      return this.getSelectedNodes().slice().sort((a, b) => (a.rowIndex ?? a.sourceIndex) - (b.rowIndex ?? b.sourceIndex));
    }
    const out: RowNode<T>[] = [];
    const all = params.exportedRows === 'all';
    const walk = (list: RowNode<T>[]) => {
      for (const n of list) {
        out.push(n);
        const kids = all ? n.childrenAfterGroup : n.childrenAfterFilter;
        if (kids.length && !(n.leafGroup && this.options.pivotMode && n.data === undefined && !kids.some((k) => k.group))) walk(kids);
        if (!all && n.group && n.data === undefined && !n.leafGroup && this.groupTotalBelow(n)) out.push(this.clientModel.footerOf(n));
      }
    };
    // exportedRows 'all' without grouping: every row in data order, filtered out or not
    const grouped = this.getRowGroupColumns().length > 0 || !!this.options.treeData;
    if (all && !grouped) return this.clientModel.leaves.slice();
    walk(all ? this.clientModel.root.childrenAfterGroup : this.clientModel.root.childrenAfterFilter);
    // grand total rows in the body
    const gt = this.options.grandTotalRow;
    if (!all && (gt === 'top' || gt === 'bottom')) {
      const f = this.displayed.find((n) => n.grandTotal);
      if (f) {
        if (gt === 'top') out.unshift(f);
        else out.push(f);
      }
    }
    return out;
  }

  /** The grand total row pinned at the top / bottom, as a row an export can write. */
  private exportPinnedTotal(where: 'top' | 'bottom'): RowNode<T> | null {
    if (this.infiniteModel || this.totalRowPosition() !== where) return null;
    const root = this.clientModel.root;
    if (!root.aggData) return null;
    const f = this.clientModel.footerOf(root);
    f.grandTotal = true;
    f.level = -1;
    return f;
  }

  /**
   * Build an export: header rows, rows and custom content, as AG Grid does. Each body cell has the raw value and
   * the text written for it. The CSV export writes this; the Excel and PDF exports style and write it too.
   */
  buildExport(params: BaseExportParams<T> = {}, type: 'csv' | 'excel' | 'pdf' = 'csv'): ExportSheet<T> {
    // exportedRows 'all' with grouping or tree data: group every row, filtered out or not, just for this export
    const regroup = params.exportedRows === 'all' && !this.infiniteModel && this.isAnyFilterPresent()
      && (this.getRowGroupColumns().length > 0 || !!this.options.treeData);
    if (!regroup) return this.buildExportRows(params, type);
    this.clientModel.ignoreFilters = true;
    this.clientModel.refresh();
    try {
      return this.buildExportRows(params, type);
    } finally {
      this.clientModel.ignoreFilters = false;
      this.clientModel.refresh();
    }
  }

  private buildExportRows(params: BaseExportParams<T>, type: 'csv' | 'excel' | 'pdf'): ExportSheet<T> {
    const cols = this.exportColumnsFor(params);
    const rows: ExportSheet<T>['rows'] = [];
    const ctx = { api: this as GridApi<T>, context: this.options.context };
    const custom = (content: unknown) => {
      if (content == null || content === '') return;
      rows.push({ kind: 'custom', cells: [], custom: content });
    };
    custom(params.prependContent);
    // column group header rows, then the header row
    if (!params.skipColumnGroupHeaders) {
      const depth = Math.max(0, ...cols.map((c) => c.groupPath?.length ?? 0));
      for (let level = 0; level < depth; level++) {
        const cells: ExportCell<T>[] = [];
        for (let i = 0; i < cols.length; i++) {
          const g = cols[i].groupPath?.[level];
          let span = 1;
          while (g && i + span < cols.length && cols[i + span].groupPath?.[level]?.groupId === g.groupId) span++;
          let text = '';
          if (g) {
            const columnGroup = { groupId: g.groupId, headerName: g.headerName, group: g.group };
            text = params.processGroupHeaderCallback ? String(params.processGroupHeaderCallback({ columnGroup, ...ctx }) ?? '') : g.headerName ?? '';
          }
          cells.push({ text, value: text, mergeAcross: span - 1, groupId: g?.groupId, headerClass: g?.headerClass });
          for (let k = 1; k < span; k++) cells.push({ text: '', value: '', covered: true });
          i += span - 1;
        }
        rows.push({ kind: 'groupHeader', cells });
      }
    }
    const skipHeaders = params.skipColumnHeaders ?? (params as CsvExportParams<T>).skipHeader;
    if (!skipHeaders) {
      rows.push({
        kind: 'header',
        cells: cols.map((column) => {
          const text = params.processHeaderCallback ? String(params.processHeaderCallback({ column, ...ctx }) ?? '') : column.getDisplayName(type);
          return { text, value: text, column };
        }),
      });
    }
    const explicit = !!params.rowPositions || !!params.onlySelected;
    const hideOpen = !!this.options.groupHideOpenParents && !explicit;
    const single = this.options.groupHideParentOfSingleChild ?? (this.options.groupRemoveSingleChildren ? true : this.options.groupRemoveLowestSingleChildren ? 'leafGroupsOnly' : false);
    let accumulated = 0;
    const useFormatted = (params as CsvExportParams<T>).useFormatted !== false;
    const writeRow = (node: RowNode<T> | null | undefined) => {
      if (!node) return;
      const isLeaf = this.options.pivotMode ? !!node.leafGroup || !node.group : !node.group || !!node.footer;
      const hiddenSingle = !!single && node.group && node.data === undefined && node.childrenAfterFilter.length === 1
        && (single === true || !(node.childrenAfterFilter[0].group && node.childrenAfterFilter[0].data === undefined));
      if (!isLeaf && !node.footer && (params.skipRowGroups || hiddenSingle || hideOpen)) return;
      if (params.onlySelected && !node.selected && !params.onlySelectedAllPages) return;
      if (params.skipPinnedTop && node.rowPinned === 'top') return;
      if (params.skipPinnedBottom && node.rowPinned === 'bottom') return;
      if (node.stub || node.detail) return;
      if (params.shouldRowBeSkipped?.({ node, ...ctx })) return;
      accumulated++;
      const cells = cols.map((column, i) => this.exportCell(params, column, node, i, accumulated, type, useFormatted, cols));
      rows.push({ kind: 'body', cells, node, outlineLevel: node.footer ? node.level + 1 : node.group && node.data === undefined ? node.level : Math.max(0, node.level) });
      const below = params.getCustomContentBelowRow?.({ node, ...ctx });
      if (below) custom(below);
    };
    if (!params.skipPinnedTop) {
      if (params.rowPositions) params.rowPositions.filter((p) => p.rowPinned === 'top').sort((a, b) => a.rowIndex - b.rowIndex).forEach((p) => writeRow(this.pinnedTopNodes[p.rowIndex]));
      else {
        this.pinnedTopNodes.forEach(writeRow);
        writeRow(this.exportPinnedTotal('top'));
      }
    }
    for (const n of this.exportBodyRows(params)) writeRow(n);
    if (!params.skipPinnedBottom) {
      if (params.rowPositions) params.rowPositions.filter((p) => p.rowPinned === 'bottom').sort((a, b) => a.rowIndex - b.rowIndex).forEach((p) => writeRow(this.pinnedBottomNodes[p.rowIndex]));
      else {
        this.pinnedBottomNodes.forEach(writeRow);
        writeRow(this.exportPinnedTotal('bottom'));
      }
    }
    custom(params.appendContent);
    return { columns: cols, rows };
  }

  /** One exported cell (AG Grid extractRowCellValue). */
  private exportCell(params: BaseExportParams<T>, column: Column<T>, node: RowNode<T>, index: number, accumulatedRowIndex: number, type: string, useFormatted: boolean, cols: Column<T>[]): ExportCell<T> {
    const ctx = { api: this as GridApi<T>, context: this.options.context };
    const isFullWidthGroup = index === 0 && this.isGroupRowFullWidth(node);
    const showsThisGroup = column.isAutoGroup ? !column.showRowGroup || column.showRowGroup === node.field : column.colId === node.field || column.colDef.showRowGroup === true;
    if (params.processRowGroupCallback && (this.options.treeData || node.group) && !node.footer && (showsThisGroup || isFullWidthGroup)) {
      const text = String(params.processRowGroupCallback({ node, column, ...ctx }) ?? '');
      return { text, value: text, column, node };
    }
    const raw = this.valueOf(column, node);
    if (params.processCellCallback) {
      const text = params.processCellCallback({
        value: raw, accumulatedRowIndex, node, column, type,
        parseValue: (v: string) => {
          const r = this.prepareValue(node, column, v, 'export');
          return r.ok ? r.value : v;
        },
        formatValue: (v: unknown) => this.formattedOf(column, node, { value: v }),
        ...ctx,
      });
      return { text: text == null ? '' : String(text), value: text, column, node, processed: true };
    }
    // a group row's group cell: " -> parent -> group" (not the grand total row)
    const autoSingle = column.isAutoGroup && !column.showRowGroup;
    if (!node.grandTotal && !node.footer && (isFullWidthGroup || (autoSingle && (node.group || !!this.options.treeData)))) {
      let text = '';
      for (let p: RowNode<T> | null = node; p && p.level !== -1; p = p.parent) {
        const part = isFullWidthGroup ? String(p.key ?? '') : this.formattedOf(column, p);
        text = ` -> ${part}${text}`;
        if (!p.parent) break;
      }
      return { text, value: text, column, node };
    }
    if (column.masked) {
      const t = this.formattedOf(column, node);
      return { text: t, value: t, column, node };
    }
    const fmt = (useFormatted && column.colDef.useValueFormatterForExport !== false) || (node.group && node.data === undefined && showsThisGroup);
    const text = fmt ? this.formattedOf(column, node) : raw == null ? '' : raw instanceof Date ? isoDate(raw) : String(raw);
    void cols;
    return { text, value: raw, column, node };
  }

  /** gridOptions.defaultCsvExportParams under the params given. */
  private csvParams(params: CsvExportParams<T>): CsvExportParams<T> {
    return { ...(this.options.defaultCsvExportParams as CsvExportParams<T> | undefined), ...params };
  }

  /** The theme colours in use (for exports that follow the theme). */
  getThemeTokens(): ThemeTokens {
    return { ...this.theme };
  }

  /** The export file name: params.fileName (a string or a function) or the default. */
  exportFileName(fileName: BaseExportParams<T>['fileName'], fallback: string): string {
    if (typeof fileName === 'function') {
      try {
        return fileName({ api: this as GridApi<T>, context: this.options.context }) || fallback;
      } catch (err) {
        console.error('Aurum Grid: fileName threw', err);
      }
      return fallback;
    }
    return fileName || fallback;
  }

  getDataAsCsv(params: CsvExportParams<T> = {}): string {
    const p = this.csvParams(params);
    const sep = p.columnSeparator ?? p.separator ?? ',';
    const quote = (v: string) => {
      // formula injection guard: =, +, -, @ at the start get a leading ' (suppressFormulaEscape keeps them)
      let t = v;
      if (!p.suppressFormulaEscape && /^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = `'${t}`;
      return p.suppressQuotes ? t : `"${t.replace(/"/g, '""')}"`;
    };
    const lines: string[] = [];
    const customLines = (content: unknown) => {
      if (typeof content === 'string') {
        lines.push(content.replace(/\r?\n/g, '\r\n'));
        return;
      }
      if (!Array.isArray(content)) return;
      for (const row of content as ExportCustomCell[][]) {
        const out: string[] = [];
        for (const cell of row ?? []) {
          out.push(quote(String(cell?.data?.value ?? '')));
          for (let k = 0; k < (cell?.mergeAcross ?? 0); k++) out.push(quote(''));
        }
        lines.push(out.join(sep));
      }
    };
    for (const row of this.buildExport(p, 'csv').rows) {
      if (row.kind === 'custom') customLines(row.custom);
      else lines.push(row.cells.map((c) => quote(c.text)).join(sep));
    }
    return lines.join('\r\n');
  }

  exportDataAsCsv(params: CsvExportParams<T> = {}): string {
    return this.withExportingOverlay(() => this.exportDataAsCsvInner(params));
  }
  private exportDataAsCsvInner(params: CsvExportParams<T> = {}): string {
    const p = this.csvParams(params);
    const csv = this.getDataAsCsv(params);
    if (!p.returnOnly) downloadText(this.exportFileName(p.fileName, 'aurum-grid-export.csv'), '\ufeff' + csv, 'text/csv');
    this.announce(this.t('csvExportReady', 'CSV export ready'));
    return csv;
  }

  getDataAsJson(params: { onlySelected?: boolean } = {}): string {
    const m = this.getExportMatrix({ ...params, useFormatted: false });
    const ids = m.columns.map((c) => c.colDef.field ?? c.colId);
    const data = m.nodes.map((n) => {
      const o: Record<string, unknown> = {};
      m.columns.forEach((c, i) => (o[ids[i]] = c.masked ? this.formattedOf(c, n) : this.valueOf(c, n)));
      return o;
    });
    // BigInt has no JSON form: write it as a string so the export never throws
    return safeJson(data, 2);
  }

  getDataAsXml(params: { onlySelected?: boolean; rootTag?: string; rowTag?: string } = {}): string {
    const m = this.getExportMatrix({ ...params, useFormatted: false });
    const root = xmlTagName(params.rootTag ?? 'rows');
    const rowTag = xmlTagName(params.rowTag ?? 'row');
    const lines = ['<?xml version="1.0" encoding="UTF-8"?>', `<${root}>`];
    for (const r of m.rows) {
      lines.push(`  <${rowTag}>`);
      m.columns.forEach((c, i) => {
        const tag = xmlTagName(c.colDef.field ?? c.colId);
        lines.push(`    <${tag}>${xmlEscape(r[i])}</${tag}>`);
      });
      lines.push(`  </${rowTag}>`);
    }
    lines.push(`</${root}>`);
    return lines.join('\n');
  }

  /** Text of one cell for the clipboard, through processCellForClipboard when set. */
  clipboardText(col: Column<T>, node: RowNode<T> | null, formatted: string): string {
    const fn = this.options.processCellForClipboard;
    if (!fn) return formatted;
    const v = fn({ value: formatted, node, column: col, type: 'clipboard' });
    return v == null ? '' : String(v);
  }

  /** The header rows a copy starts with: copyGroupHeadersToClipboard / copyHeadersToClipboard, through their process callbacks. */
  clipboardHeaderRows(cols: Column<T>[], includeHeaders: boolean, includeGroupHeaders = !!this.options.copyGroupHeadersToClipboard): string[][] {
    const out: string[][] = [];
    if (includeGroupHeaders) {
      const depth = Math.max(0, ...cols.map((c) => c.groupPath.length));
      for (let d = 0; d < depth; d++) {
        out.push(cols.map((c) => {
          const g = c.groupPath[d]?.group;
          if (!g) return '';
          const name = this.getDisplayNameForColumnGroup(g, 'clipboard');
          const fn = this.options.processGroupHeaderForClipboard;
          return fn ? String(fn({ columnGroup: g, api: this, context: this.options.context } as never) ?? '') : name;
        }));
      }
    }
    if (includeHeaders || includeGroupHeaders) {
      out.push(cols.map((c) => {
        const fn = this.options.processHeaderForClipboard;
        return fn ? String(fn({ column: c, api: this, context: this.options.context } as never) ?? '') : this.displayNameFor(c, 'clipboard');
      }));
    }
    return out;
  }

  /** Rows of text → clipboard text, with gridOptions.clipboardDelimiter. */
  clipboardJoin(rows: string[][]): string {
    return toTsv(rows, this.options.clipboardDelimiter ?? '\t');
  }

  private selectionAsTsv(includeHeaders = !!this.options.copyHeadersToClipboard): string {
    const m = this.getExportMatrix({ onlySelected: true });
    const rows = m.rows.map((r, ri) => r.map((v, ci) => this.clipboardText(m.columns[ci], m.nodes[ri], v)));
    return this.clipboardJoin([...this.clipboardHeaderRows(m.columns, includeHeaders), ...rows]);
  }

  private focusedCellText(): string {
    if (!this.focused || this.focused.rowIndex < 0) return '';
    const node = this.getDisplayedRowAtIndex(this.focused.rowIndex);
    const col = this.getColumn(this.focused.colId);
    return node && col ? this.clipboardText(col, node, this.formattedOf(col, node)) : '';
  }

  private copyText(includeHeaders = !!this.options.copyHeadersToClipboard): string {
    if (this.selectedColumns.size) return this.columnsAsTsv([...this.selectedColumns], includeHeaders);
    // suppressCopySingleCellRanges (deprecated): a one-cell range copies the selected rows instead
    if (this.options.suppressCopySingleCellRanges && !this.options.suppressCopyRowsToClipboard && this.getSelectedNodes().length) {
      const ranges = (this as unknown as { getCellRanges?(): Array<{ startRow?: { rowIndex: number }; endRow?: { rowIndex: number }; columns: unknown[] }> | null }).getCellRanges?.() ?? [];
      const single = ranges.length <= 1 && ranges.every((r) => r.columns.length <= 1 && r.startRow?.rowIndex === r.endRow?.rowIndex);
      if (single) return this.selectionAsTsv(includeHeaders);
    }
    for (const hook of this.hooks.copyText) {
      const t = hook(includeHeaders);
      if (t != null) return t;
    }
    // rowSelection object: rows are copied only with copySelectedRows (the legacy forms copy them)
    // suppressCopyRowsToClipboard (deprecated): never copy the selected rows
    if (!this.options.suppressCopyRowsToClipboard && this.getSelectedNodes().length && (!this.selObj() || this.selObj()!.copySelectedRows)) return this.selectionAsTsv(includeHeaders);
    if (includeHeaders && this.focused && this.focused.rowIndex >= 0) {
      const col = this.getColumn(this.focused.colId);
      if (col) return this.clipboardJoin([...this.clipboardHeaderRows([col], true), [this.focusedCellText()]]);
    }
    return this.focusedCellText();
  }

  /** Put text on the clipboard: gridOptions.sendToClipboard when set, else the clipboard API (or the fallback). */
  private async sendClipboard(text: string): Promise<boolean> {
    const send = this.options.sendToClipboard;
    if (send) {
      try {
        send({ data: text, api: this, context: this.options.context } as never);
        return true;
      } catch (err) {
        console.error('Aurum Grid: sendToClipboard threw', err);
        return false;
      }
    }
    return writeClipboard(text, !!this.options.suppressClipboardApi);
  }

  /** Copy the cell range (or what Ctrl+C would copy) to the clipboard, optionally with headers. */
  async copySelectedRangeToClipboard(params: { includeHeaders?: boolean; includeGroupHeaders?: boolean } = {}): Promise<string> {
    const raw = this.copyText(params.includeHeaders ?? !!this.options.copyHeadersToClipboard);
    const text = this.guardCopy(raw, 'api');
    if (text == null || !text) return '';
    const ok = await this.sendClipboard(text);
    this.announce(ok ? this.t('copied', 'Copied') : this.t('copyBlocked', 'Copying is blocked by the browser'));
    return text;
  }

  /** The cells Ctrl+X / cutToClipboard clears: the range hook, else the selected rows' cells, else the focused cell. */
  private cutTargets(): Array<{ node: RowNode<T>; col: Column<T> }> {
    for (const hook of this.hooks.cutCells) {
      const cells = hook();
      if (cells) return cells as Array<{ node: RowNode<T>; col: Column<T> }>;
    }
    if (this.focused && this.focused.rowIndex >= 0) {
      const node = this.getDisplayedRowAtIndex(this.focused.rowIndex);
      const col = this.getColumn(this.focused.colId);
      if (node && col) return [{ node, col }];
    }
    return [];
  }

  /** Copy, then clear the editable cells (one undo step). Off with suppressCutToClipboard. */
  async cutToClipboard(params: { includeHeaders?: boolean } = {}): Promise<string> {
    if (this.options.suppressCutToClipboard) return '';
    this.dispatch('cutStart', { source: 'api' } as Partial<GridEvent<T>>);
    const raw = this.copyText(params.includeHeaders ?? false);
    const text = this.guardCopy(raw, 'api');
    if (text == null) {
      this.dispatch('cutEnd', { source: 'api' } as Partial<GridEvent<T>>);
      return '';
    }
    await this.sendClipboard(text);
    this.clearCells(this.cutTargets(), 'cut');
    this.dispatch('cutEnd', { source: 'api' } as Partial<GridEvent<T>>);
    return text;
  }

  /** Clear cells to empty (null), skipping cells that can't be edited; one undo step. */
  clearCells(cells: Array<{ node: RowNode<T>; col: Column<T> }>, source = 'clear'): number {
    const changes = cells
      .filter(({ node, col }) => !node.group && this.isCellEditable(col, node))
      .map(({ node, col }) => ({ node, colId: col.colId, value: null as unknown }));
    if (!changes.length) return 0;
    return this.setCellValues(changes, source).applied;
  }

  /** Paste what is on the system clipboard at the focused cell / range. */
  async pasteFromClipboard(): Promise<number> {
    if (this.options.suppressClipboardPaste) return 0;
    let text = '';
    try {
      text = (await navigator.clipboard?.readText?.()) ?? '';
    } catch {
      this.announce(this.t('pasteBlocked', 'Pasting is blocked by the browser'));
      return 0;
    }
    return text ? this.pasteFromText(text) : 0;
  }

  /* ---------------- column selection ---------------- */

  private selectedColumns = new Set<string>();

  /** Select whole columns (Ctrl+Space, Ctrl/Shift+click on a header with columnSelection, or the column menu). */
  setColumnsSelected(colIds: string[], selected: boolean, clearOthers = false): void {
    const before = [...this.selectedColumns].join('\u0000');
    if (clearOthers) this.selectedColumns.clear();
    for (const id of colIds) {
      const col = this.getColumn(id);
      if (!col || col.isRowNumber) continue;
      if (selected) this.selectedColumns.add(col.colId);
      else this.selectedColumns.delete(col.colId);
    }
    if ([...this.selectedColumns].join('\u0000') === before) return;
    this.renderHeader();
    this.renderRows(true);
    this.dispatch('columnSelectionChanged', { source: 'api' });
  }

  getSelectedColumns(): Column<T>[] {
    return this.displayedCols.filter((c) => this.selectedColumns.has(c.colId));
  }

  clearColumnSelection(): void {
    if (!this.selectedColumns.size) return;
    this.setColumnsSelected([], false, true);
  }

  private columnsAsTsv(colIds: string[], includeHeaders: boolean): string {
    const keys = this.displayedCols.filter((c) => colIds.includes(c.colId)).map((c) => c.colId);
    const m = this.getExportMatrix({ columnKeys: keys });
    const rows = m.rows.map((r, ri) => r.map((v, ci) => this.clipboardText(m.columns[ci], m.nodes[ri], v)));
    return this.clipboardJoin([...this.clipboardHeaderRows(m.columns, includeHeaders), ...rows]);
  }

  /** Runs copy policies (hooks.beforeCopy). Returns null when copying is blocked. */
  private guardCopy(text: string, source: 'keyboard' | 'menu' | 'api'): string | null {
    let out: string | null = text;
    for (const hook of this.hooks.beforeCopy) {
      out = hook(out, source);
      if (out == null) {
        this.announce(this.t('copyNotAllowed', 'Copying is not allowed for your role'));
        return null;
      }
    }
    return out;
  }

  async copySelectedRowsToClipboard(params: { includeHeaders?: boolean } = {}): Promise<string> {
    const raw = this.selectionAsTsv(params.includeHeaders ?? !!this.options.copyHeadersToClipboard);
    const text = this.guardCopy(raw, 'api');
    if (text == null) return '';
    const ok = await this.sendClipboard(text);
    const n = this.getSelectedNodes().length;
    this.announce(ok ? (n === 1 ? this.t('copiedOneRow', 'Copied 1 row') : this.t('copiedRows', 'Copied {0} rows', [n])) : this.t('copyBlocked', 'Copying is blocked by the browser'));
    return text;
  }

  /** Copies the focused cell only (not the selected rows). */
  async copyFocusedCellToClipboard(): Promise<string> {
    const text = this.guardCopy(this.focusedCellText(), 'menu');
    if (text == null) return '';
    const ok = await this.sendClipboard(text);
    if (!ok) this.announce(this.t('copyBlocked', 'Copying is blocked by the browser'));
    return text;
  }

  /** What Ctrl/Cmd+C copies right now: the cell range, the selected rows or the focused cell, after copy policies. */
  async copyToClipboard(): Promise<string> {
    const text = this.guardCopy(this.copyText(), 'api');
    if (text == null || !text) return '';
    const ok = await this.sendClipboard(text);
    this.announce(ok ? this.t('copied', 'Copied') : this.t('copyBlocked', 'Copying is blocked by the browser'));
    return text;
  }

  /**
   * Write several cells as one undoable change (fill handle, paste, scripted edits). Each value goes
   * through the column's parser, validator and editable rule; rejected cells are left as they were.
   */
  setCellValues(
    changes: Array<{ node: RowNode<T>; colId: string; value: unknown }>,
    source = 'batch',
    /** @internal aggregate editing and regrouping write grouped / aggregated columns even when not editable. */
    opts: { ignoreEditable?: boolean } = {},
  ): { applied: number; rejected: number; unchanged: number } {
    const undo: UndoEntry<T> = [];
    let rejected = 0;
    let unchanged = 0;
    let pendingAdded = 0;
    const written: Array<{ node: RowNode<T>; col: Column<T>; oldValue: unknown; value: unknown }> = [];
    for (const { node, colId, value } of changes) {
      const col = this.getColumn(colId);
      if (!col || node.stub || node.data === undefined || col.masked || (!opts.ignoreEditable && !this.isCellEditable(col, node))) { rejected++; continue; }
      const oldValue = this.editValueOf(col, node);
      const prep = this.prepareValue(node, col, value, source);
      if (!prep.ok) {
        this.rejectEdit(node, col, value, prep.message);
        rejected++;
        continue;
      }
      if (this.valuesEqual(col, oldValue, prep.value)) { unchanged++; continue; }
      if (this.options.batchEditing) {
        // with an approval workflow, pasted and filled values wait for review like typed edits
        this.pending.set(this.pendingKey(node, colId), { node, colId, value: prep.value });
        this.refreshRowCells(node);
        pendingAdded++;
        continue;
      }
      if (!this.writeValue(node, col, prep.value, oldValue)) { rejected++; continue; }
      undo.push({ node, colId, oldValue, newValue: prep.value });
      written.push({ node, col, oldValue, value: prep.value });
      this.clientModel.invalidateQuickFilter(node);
      this.logAudit({ action: 'edit', rowId: node.id, colId, oldValue, newValue: prep.value, detail: source });
    }
    if (undo.length) {
      this.pushUndo(undo);
      // one repaint for the whole batch, however many cells changed
      if (this.getRowGroupColumns().length || this.options.treeData) this.refreshModel({ keepRenderedContent: true });
      else {
        const byNode = new Map<RowNode<T>, string[]>();
        for (const w of written) byNode.set(w.node, [...(byNode.get(w.node) ?? []), w.col.colId]);
        for (const [node, colIds] of byNode) this.refreshRowCells(node, this.options.enableCellChangeFlash ? colIds : undefined);
        if (this.options.cellFormulas) this.renderRows(true);
      }
      this.renderStatusBar();
      if (this.totalRowPosition()) this.renderTotalRow();
      for (const w of written) {
        this.dispatch('cellValueChanged', { node: w.node, data: w.node.data, column: w.col, colId: w.col.colId, oldValue: w.oldValue, newValue: w.value, value: w.value, source }, this.options.onCellValueChanged);
      }
    }
    if (pendingAdded) {
      this.renderStatusBar();
      this.dispatch('pendingEditsChanged', { count: this.pending.size } as Partial<GridEvent<T>>);
    }
    return { applied: undo.length + pendingAdded, rejected, unchanged };
  }

  /** Value to write for one pasted cell, through processCellFromClipboard when set. */
  pastedValue(col: Column<T>, node: RowNode<T>, text: string): unknown {
    const fn = this.options.processCellFromClipboard;
    return fn ? fn({ value: text, node, column: col, type: 'paste' }) : text;
  }

  /**
   * Paste tab-separated text (as copied from Excel, Sheets or a grid) starting at the focused cell.
   * Each value goes through processCellFromClipboard, the column's parser, validator and editable rule;
   * the paste is one undo step. Returns the number of cells written.
   */
  pasteFromText(text: string): number {
    if (this.options.suppressClipboardPaste) return 0;
    let matrix = parseTsv(text, this.options.clipboardDelimiter ?? '\t');
    // suppressLastEmptyLineOnPaste: drop the blank last line Excel on Windows adds
    if (this.options.suppressLastEmptyLineOnPaste && matrix.length > 1 && matrix[matrix.length - 1].every((v) => v === '')) matrix = matrix.slice(0, -1);
    const proc = this.options.processDataFromClipboard;
    if (proc) {
      try {
        const out = proc({ data: matrix, api: this, context: this.options.context } as never);
        if (out == null) return 0;
        matrix = out;
      } catch (err) {
        console.error('Aurum Grid: processDataFromClipboard threw', err);
        return 0;
      }
    }
    this.dispatch('pasteStart', { source: 'clipboard' } as Partial<GridEvent<T>>);
    try {
      return this.pasteMatrix(matrix);
    } finally {
      this.dispatch('pasteEnd', { source: 'clipboard' } as Partial<GridEvent<T>>);
    }
  }

  private pasteMatrix(matrix: string[][]): number {
    for (const hook of this.hooks.paste) {
      const handled = hook(matrix);
      if (handled != null) return handled;
    }
    if (!this.focused || this.focused.rowIndex < 0) return 0;
    const cols = this.displayedCols;
    const c0 = cols.findIndex((c) => c.colId === this.focused!.colId);
    if (c0 < 0) return 0;
    const changes: Array<{ node: RowNode<T>; colId: string; value: unknown }> = [];
    let skipped = 0;
    matrix.forEach((line, ri) => {
      const node = this.getDisplayedRowAtIndex(this.focused!.rowIndex + ri);
      if (!node) return;
      line.forEach((val, ci) => {
        const col = cols[c0 + ci];
        if (!col) return;
        // colDef.suppressPaste (boolean or callback): the cell keeps its value
        if (!this.isCellEditable(col, node) || this.flagFor(col.colDef.suppressPaste, { value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this })) {
          skipped++;
          return;
        }
        changes.push({ node, colId: col.colId, value: this.pastedValue(col, node, val) });
      });
    });
    const { applied, rejected } = this.setCellValues(changes, 'paste');
    const notDone = rejected + skipped;
    this.announce((applied === 1 ? this.t('pastedOneCell', 'Pasted 1 cell') : this.t('pastedCells', 'Pasted {0} cells', [applied])) + (notDone ? this.t('notChanged', '; {0} could not be changed', [notDone]) : ''));
    return applied;
  }

  /* ======================================================================
   * Theme, view modes, state, audit
   * ==================================================================== */

  setTheme(theme: string | Partial<ThemeTokens> | GridTheme): void {
    this.theme = resolveTheme(theme);
    this.options.theme = theme;
    this.applyTheme();
    this.measureCtx = undefined;
    this.computeRowOffsets();
    this.layoutAndRender(true);
    this.dispatch('themeChanged', { theme: this.theme.name } as Partial<GridEvent<T>>);
  }

  getTheme(): ThemeTokens {
    return { ...this.theme };
  }

  setViewMode(mode: string): void {
    this.viewMode = mode;
    this.eRoot.dataset.viewMode = mode;
    this.computeRowOffsets();
    this.layoutAndRender(true);
    this.dispatch('viewportChanged', { viewMode: mode } as Partial<GridEvent<T>>);
  }

  getViewMode(): string {
    return this.viewMode;
  }

  getState(): GridState {
    const expanded: string[] = [];
    for (const g of this.clientModel.getGroupNodes()) if (g.expanded) expanded.push(g.id);
    const extra: Record<string, unknown> = {};
    for (const [k, v] of this.moduleState) extra[k] = v;
    return {
      version: 1,
      columnState: this.getColumnState(),
      filterModel: this.getFilterModel(),
      quickFilterText: this.options.quickFilterText ?? '',
      pagination: this.options.pagination ? { page: this.page, pageSize: this.pageSize() } : undefined,
      selectedRowIds: this.getSelectedNodes().map((n) => n.id),
      expandedGroupIds: expanded,
      focusedCell: this.focused,
      viewMode: this.viewMode,
      ...(this.userPinned.size ? { pinnedRows: { top: [...this.userPinned].filter(([, w]) => w === 'top').map(([id]) => id), bottom: [...this.userPinned].filter(([, w]) => w === 'bottom').map(([id]) => id) } } : {}),
      ...(this.notes.size ? { cellNotes: this.getCellNotes() } : {}),
      ...(this.selectedColumns.size ? { selectedColumnIds: [...this.selectedColumns] } : {}),
      extra,
    };
  }

  setState(input: Partial<GridState>): void {
    // State can come from storage or a shared link: keep only well-formed values
    const state = this.cleanState(input);
    if (state.columnState) this.applyColumnState({ state: state.columnState, applyOrder: true });
    if (state.filterModel) {
      this.filterModel = {};
      const custom = new Set<string>();
      for (const [k, v] of Object.entries(state.filterModel)) {
        const col = this.getColumn(k);
        if (col && filterKindFor(col) === 'custom') {
          custom.add(k);
          this.setCustomModel(col, v);
        } else if (isFilterModelActive(v)) this.filterModel[k] = v;
      }
      for (const [colId, f] of this.customFilters) if (!custom.has(colId)) this.setCustomModel(f.col, null);
    }
    if (state.pinnedRows) {
      this.userPinned.clear();
      for (const id of state.pinnedRows.top ?? []) this.userPinned.set(id, 'top');
      for (const id of state.pinnedRows.bottom ?? []) this.userPinned.set(id, 'bottom');
    }
    if (state.cellNotes) {
      this.notes.clear();
      for (const n of state.cellNotes) if (n && n.rowId != null && n.colId && n.text) this.notes.set(this.noteKey(String(n.rowId), n.colId), { ...n, rowId: String(n.rowId) });
    }
    if (state.selectedColumnIds) this.selectedColumns = new Set(state.selectedColumnIds.filter((id) => this.getColumn(id)));
    if (state.quickFilterText != null) this.options.quickFilterText = state.quickFilterText;
    if (state.viewMode) {
      this.viewMode = state.viewMode;
      this.eRoot.dataset.viewMode = state.viewMode;
    }
    if (state.extra) for (const [k, v] of Object.entries(state.extra)) this.moduleState.set(k, v);
    this.refreshModel();
    if (state.expandedGroupIds) {
      const set = new Set(state.expandedGroupIds);
      for (const g of this.clientModel.getGroupNodes()) g.expanded = set.has(g.id);
    }
    if (state.selectedRowIds) {
      const set = new Set(state.selectedRowIds);
      for (const n of this.clientModel.leaves) n.selected = set.has(n.id);
    }
    if (state.pagination) {
      this.options.paginationPageSize = state.pagination.pageSize;
      this.page = state.pagination.page;
    }
    this.refreshModel();
    if (state.focusedCell) this.setFocusedCell(state.focusedCell.rowIndex, state.focusedCell.colId);
    this.dispatch('filterChanged', { source: 'state' });
    this.dispatch('stateUpdated', { state } as Partial<GridEvent<T>>, this.options.onStateUpdated);
  }

  /** Drops malformed parts of a saved state (wrong types, non-finite numbers, unknown enum values). */
  private cleanState(st: Partial<GridState>): Partial<GridState> {
    if (!st || typeof st !== 'object') return {};
    const out: Partial<GridState> = {};
    const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : undefined);
    const fin = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 1_000_000) : undefined);
    if (Array.isArray(st.columnState)) {
      out.columnState = st.columnState.filter((c) => c && typeof c === 'object' && typeof c.colId === 'string').map((c) => {
        const r: ColumnState = { colId: c.colId };
        if (c.width != null && fin(c.width) !== undefined) r.width = c.width;
        if (c.hide != null) r.hide = !!c.hide;
        if (c.pinned !== undefined) r.pinned = c.pinned === 'left' || c.pinned === 'right' ? c.pinned : c.pinned === true ? 'left' : null;
        if (c.sort !== undefined) r.sort = c.sort === 'asc' || c.sort === 'desc' ? c.sort : null;
        if (c.sortIndex !== undefined) r.sortIndex = fin(c.sortIndex) ?? null;
        if (c.rowGroup !== undefined) r.rowGroup = !!c.rowGroup;
        if (c.rowGroupIndex !== undefined) r.rowGroupIndex = fin(c.rowGroupIndex) ?? null;
        if (c.pivot !== undefined) r.pivot = !!c.pivot;
        if (c.pivotIndex !== undefined) r.pivotIndex = fin(c.pivotIndex) ?? null;
        if (c.flex !== undefined) r.flex = fin(c.flex) ?? null;
        if (c.aggFunc !== undefined) {
          const builtIn = ['sum', 'min', 'max', 'count', 'avg', 'first', 'last'];
          const custom = this.options.aggFuncs ?? {};
          r.aggFunc = c.aggFunc === null || typeof c.aggFunc === 'function' || (typeof c.aggFunc === 'string' && (builtIn.includes(c.aggFunc) || Object.prototype.hasOwnProperty.call(custom, c.aggFunc))) ? c.aggFunc : null;
        }
        for (const k of ['showValuesAs', 'sortType', 'valueIndex'] as const) if ((c as unknown as Record<string, unknown>)[k] !== undefined) (r as unknown as Record<string, unknown>)[k] = (c as unknown as Record<string, unknown>)[k];
        return r;
      });
    }
    if (st.filterModel && typeof st.filterModel === 'object' && !Array.isArray(st.filterModel)) {
      const fm: FilterModel = {};
      for (const [k, v] of Object.entries(st.filterModel)) if (v && typeof v === 'object') fm[k] = v;
      out.filterModel = fm;
    }
    if (st.quickFilterText != null) out.quickFilterText = str(st.quickFilterText) ?? '';
    if (st.pagination && typeof st.pagination === 'object') {
      const page = fin(st.pagination.page);
      const size = fin(st.pagination.pageSize);
      if (page !== undefined && size !== undefined && size >= 1) out.pagination = { page: Math.max(0, Math.floor(page)), pageSize: Math.min(100_000, Math.floor(size)) };
    }
    if (st.selectedRowIds) out.selectedRowIds = ids(st.selectedRowIds);
    if (st.expandedGroupIds) out.expandedGroupIds = ids(st.expandedGroupIds);
    if (st.focusedCell && typeof st.focusedCell === 'object' && fin(st.focusedCell.rowIndex) !== undefined && typeof st.focusedCell.colId === 'string') out.focusedCell = st.focusedCell;
    if (typeof st.viewMode === 'string' && /^[\w-]{1,40}$/.test(st.viewMode)) out.viewMode = st.viewMode;
    if (st.pinnedRows && typeof st.pinnedRows === 'object') out.pinnedRows = { top: ids(st.pinnedRows.top) ?? [], bottom: ids(st.pinnedRows.bottom) ?? [] };
    if (Array.isArray(st.cellNotes)) out.cellNotes = st.cellNotes.filter((n) => n && typeof n === 'object' && typeof n.text === 'string' && typeof n.colId === 'string').map((n) => ({ ...n, text: n.text.slice(0, 10_000) }));
    if (st.selectedColumnIds) out.selectedColumnIds = ids(st.selectedColumnIds);
    if (st.extra && typeof st.extra === 'object' && !Array.isArray(st.extra)) {
      const ex: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(st.extra)) if (!['__proto__', 'constructor', 'prototype'].includes(k)) ex[k] = v;
      out.extra = ex;
    }
    return out;
  }

  logAudit(entry: Omit<AuditEntry, 'at'>): void {
    const full = { at: Date.now(), ...entry };
    this.audit.push(full);
    for (const h of this.hooks.audit) {
      try {
        h(full);
      } catch {
        /* a failing listener must not break editing */
      }
    }
    if (this.audit.length > 500) this.audit.shift();
  }

  getAuditLog(): AuditEntry[] {
    return this.audit.slice();
  }

  showLoadingOverlay(): void {
    this.options.loading = true;
    this.renderOverlay();
  }

  /** Show the "no rows" overlay even when there are rows (AG Grid compatible); hideOverlay() removes it. */
  showNoRowsOverlay(): void {
    this.overlayForced = 'noRows';
    this.renderOverlay();
  }

  hideOverlay(): void {
    this.options.loading = false;
    this.overlayForced = null;
    this.renderOverlay();
  }

  private get highlightQuickFilterMatches(): boolean {
    return !!this.options.highlightQuickFilterMatches && !!(this.options.quickFilterText ?? '').trim();
  }

  /** Cell text with every quick-filter word wrapped in <mark> (built with text nodes — no HTML parsing). */
  private highlighted(text: string, words = (this.options.quickFilterText ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean), cls = 'agr-match'): HTMLElement {
    const span = h('span', { class: 'agr-cell-value' });
    const lower = text.toLowerCase();
    const ranges: Array<[number, number]> = [];
    for (const w of words) {
      for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + w.length)) ranges.push([i, i + w.length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    let at = 0;
    for (const [a, b] of ranges) {
      if (a < at) continue;
      if (a > at) span.append(document.createTextNode(text.slice(at, a)));
      span.append(h('mark', { class: cls, text: text.slice(a, b) }));
      at = b;
    }
    if (at < text.length) span.append(document.createTextNode(text.slice(at)));
    return span;
  }

  /* ---------------- cell notes (cellNotes) ---------------- */

  private notes = new Map<string, CellNote>();

  private noteKey(rowId: string, colId: string): string {
    return `${rowId}\u0001${colId}`;
  }

  /** Add, change or (with null / '') remove a cell's note. */
  setCellNote(rowNodeOrId: RowNode<T> | string, colId: string, text: string | null, full?: Note): void {
    const rowId = typeof rowNodeOrId === 'string' ? rowNodeOrId : rowNodeOrId.id;
    const key = this.noteKey(rowId, colId);
    const before = this.getCellNote(rowId, colId);
    const clean = (text ?? '').trim();
    if (!clean && !before) return;
    if (before && before.text === clean && !full) return;
    const cfg = this.options.cellNotes;
    const author = full?.author ?? (typeof cfg === 'object' ? cfg.author : undefined);
    const ds = this.options.notesDataSource;
    if (ds) {
      const node = this.getRowNode(rowId);
      const column = this.getColumn(colId);
      if (node && column) {
        const now = new Date().toISOString();
        ds.setNote({ column, rowNode: node, location: 'cell', note: clean ? { ...full, text: clean, author, createdAt: full?.createdAt ?? (before ? undefined : now), updatedAt: now } : undefined });
      }
    } else if (clean) this.notes.set(key, { rowId, colId, text: clean, author, updatedAt: Date.now(), readOnly: full?.readOnly });
    else this.notes.delete(key);
    this.logAudit({ action: 'note', rowId, colId, oldValue: before?.text ?? null, newValue: clean || null });
    const node = this.getRowNode(rowId);
    if (node) this.refreshRowCells(node);
    this.dispatch('cellNoteChanged', { node, colId, oldValue: before?.text ?? null, newValue: clean || null });
  }

  getCellNote(rowId: string, colId: string): CellNote | null {
    const ds = this.options.notesDataSource;
    if (ds) {
      const node = this.getRowNode(rowId);
      const column = this.getColumn(colId);
      if (!node || !column) return null;
      let n: Note | undefined;
      try {
        n = ds.getNote({ column, rowNode: node, location: 'cell' });
      } catch (err) {
        console.error('Aurum Grid: notesDataSource.getNote threw', err);
      }
      return n && n.text ? { rowId, colId, text: n.text, author: n.author, updatedAt: n.updatedAt ? Date.parse(n.updatedAt) || 0 : 0, readOnly: n.readOnly } : null;
    }
    return this.notes.get(this.noteKey(rowId, colId)) ?? null;
  }

  /** Notes are on: gridOptions.notesDataSource (AG Grid) or cellNotes, or notes were loaded. */
  private notesOn(): boolean {
    return !!this.options.notesDataSource || !!this.options.cellNotes || this.notes.size > 0;
  }

  /** AG Grid api.getNote({ rowNode, column }). */
  getNote(params: { rowNode: RowNode<T>; column: string | Column<T>; location?: 'cell' }): Note | undefined {
    const colId = typeof params.column === 'string' ? params.column : params.column.colId;
    const n = this.getCellNote(params.rowNode.id, colId);
    return n ? { text: n.text, author: n.author, readOnly: n.readOnly, updatedAt: n.updatedAt ? new Date(n.updatedAt).toISOString() : undefined } : undefined;
  }

  /** AG Grid api.setNote({ rowNode, column, note }); note undefined removes it. */
  setNote(params: { rowNode: RowNode<T>; column: string | Column<T>; location?: 'cell'; note: Note | undefined }): void {
    const colId = typeof params.column === 'string' ? params.column : params.column.colId;
    this.setCellNote(params.rowNode, colId, params.note?.text ?? null, params.note);
  }

  /** Redraw note markers after notes changed in your notesDataSource. */
  refreshNotes(params: { rowNodes?: RowNode<T>[]; columns?: Array<string | Column<T>> } = {}): void {
    const nodes = params.rowNodes ?? this.displayed;
    for (const n of nodes) this.refreshRowCells(n);
  }

  getCellNotes(): CellNote[] {
    return [...this.notes.values()].map((n) => ({ ...n }));
  }

  /** The note editor for a cell (opened from the context menu). */
  showCellNoteEditor(node: RowNode<T>, colId: string, anchor?: HTMLElement | { x: number; y: number }): void {
    const current = this.getCellNote(node.id, colId);
    const col = this.getColumn(colId);
    const area = h('textarea', { class: 'agr-input agr-note-text', rows: '4', 'aria-label': this.t('noteFor', 'Note for {0}', [col?.headerName ?? colId]) });
    area.value = current?.text ?? '';
    const save = h('button', { type: 'button', class: 'agr-btn', text: this.t('save', 'Save') });
    const del = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: this.t('deleteNote', 'Delete note'), hidden: !current });
    const cancel = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: this.t('cancel', 'Cancel') });
    const close = () => this.popups.close();
    save.addEventListener('click', () => {
      this.setCellNote(node, colId, area.value);
      close();
    });
    del.addEventListener('click', () => {
      this.setCellNote(node, colId, null);
      close();
    });
    cancel.addEventListener('click', close);
    area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') close();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save.click();
    });
    const content = h('div', { class: 'agr-note-editor' }, [
      h('div', { class: 'agr-popup-title', text: current ? this.t('editNote', 'Edit note') : this.t('addNote', 'Add note') }),
      area,
      h('div', { class: 'agr-filter-actions' }, [del, cancel, save]),
    ]);
    const cell = this.renderedRows.get(node.id)?.cells.get(colId);
    this.popups.show(anchor ?? cell ?? this.eViewport, content, { label: this.t('cellNote', 'Cell note'), restoreFocus: this.eViewport });
    area.focus();
  }

  /* ---------------- Quick Access Toolbar (quickAccessToolbar) ---------------- */

  private eQat: HTMLElement | null = null;
  private qatUnsub: Array<() => void> = [];

  /** Draw the toolbar of one-click actions above the grid (gridOptions.quickAccessToolbar). */
  renderQuickAccessToolbar(): void {
    const cfg = this.options.quickAccessToolbar;
    if (!cfg) {
      this.eQat?.remove();
      this.eQat = null;
      for (const u of this.qatUnsub.splice(0)) u();
      return;
    }
    const builtIn: Record<QuickAccessBuiltIn, QuickAccessItem<T>> = {
      undo: { key: 'undo', label: this.t('undo', 'Undo'), icon: 'undo', shortcut: 'Ctrl+Z', action: (api) => api.undoCellEditing(), disabled: (api) => !api.getCurrentUndoSize() },
      redo: { key: 'redo', label: this.t('redo', 'Redo'), icon: 'history', shortcut: 'Ctrl+Y', action: (api) => api.redoCellEditing(), disabled: (api) => !api.getCurrentRedoSize() },
      copy: { key: 'copy', label: this.t('copy', 'Copy'), icon: 'copy', shortcut: 'Ctrl+C', action: (api) => void api.copyToClipboard() },
      find: { key: 'find', label: this.t('findInGrid', 'Find in grid'), icon: 'search', shortcut: 'Ctrl+F', action: () => this.openFindBar() },
      clearFilters: { key: 'clearFilters', label: this.t('clearFilters', 'Clear filters'), icon: 'filter', action: (api) => api.setFilterModel(null), disabled: () => !Object.keys(this.getFilterModel()).length },
      clearSort: { key: 'clearSort', label: this.t('clearSort', 'Clear sort'), icon: 'sort', action: (api) => api.setSortModel([]), disabled: (api) => !api.getSortModel().length },
      autosize: { key: 'autosize', label: this.t('autosizeAllColumns', 'Autosize all columns'), icon: 'expand', action: (api) => api.autoSizeAllColumns() },
      exportCsv: { key: 'exportCsv', label: this.t('exportCsv', 'Export CSV'), icon: 'download', action: (api) => api.exportDataAsCsv() },
      calculatedColumn: { key: 'calculatedColumn', label: this.t('addCalculatedColumnEllipsis', 'Add calculated column…'), icon: 'sparkle', action: () => this.showCalculatedColumnEditor(undefined, this.eQat ?? undefined) },
      density: {
        key: 'density', label: this.t('density', 'Row density'), icon: 'table',
        action: () => this.setViewMode(this.getViewMode() === 'compact' ? 'grid' : this.getViewMode() === 'grid' ? 'comfortable' : 'compact'),
      },
    };
    const wanted = cfg === true ? (['undo', 'redo', 'find', 'clearFilters', 'clearSort', 'autosize', 'exportCsv'] as QuickAccessBuiltIn[]) : cfg.items;
    const items = wanted.map((it) => (typeof it === 'string' ? builtIn[it] : it)).filter((x): x is QuickAccessItem<T> => !!x);
    if (!this.eQat) {
      this.eQat = h('div', { class: 'agr-qat', role: 'toolbar', 'aria-label': this.t('quickAccessToolbar', 'Quick access toolbar') });
      this.eRoot.insertBefore(this.eQat, this.eRoot.firstChild);
      const refresh = () => this.renderQuickAccessToolbar();
      for (const ev of ['undoRedoChanged', 'filterChanged', 'sortChanged', 'modelUpdated', 'cellValueChanged'] as GridEventType[]) this.qatUnsub.push(this.addEventListener(ev, refresh));
      // arrow keys move between buttons (one Tab stop, ARIA toolbar pattern)
      this.eQat.addEventListener('keydown', (e) => {
        const btns = [...this.eQat!.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
        const i = btns.indexOf(document.activeElement as HTMLButtonElement);
        if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length;
        btns[next].focus();
      });
    }
    const focusedKey = (document.activeElement as HTMLElement | null)?.closest?.('.agr-qat button')?.getAttribute('data-key');
    this.eQat.replaceChildren(...items.map((it, i) => {
      let disabled = false;
      try {
        disabled = !!it.disabled?.(this as GridApi<T>);
      } catch {
        disabled = false;
      }
      const label = it.shortcut ? `${it.label} (${it.shortcut})` : it.label;
      const b = h('button', {
        type: 'button', class: `agr-qat-btn ${it.icon ? '' : 'agr-qat-text'}`, 'aria-label': it.label, title: label, disabled,
        'data-key': it.key, tabindex: i === 0 ? '0' : '-1',
      }, it.icon ? [icon(it.icon, 15)] : [it.label]);
      b.addEventListener('click', () => {
        try {
          it.action(this as GridApi<T>);
        } catch (err) {
          console.error('Aurum Grid: quick access action threw', err);
        }
      });
      return b;
    }));
    if (focusedKey) this.eQat.querySelector<HTMLElement>(`[data-key="${cssEscape(focusedKey)}"]`)?.focus();
  }

  /* ---------------- Find (findSearchValue, Ctrl+F with findBar) ---------------- */

  private findCache: Array<{ node: RowNode<T>; colId: string; rowIndex: number; numInMatch: number }> | null = null;
  private findActive = -1;
  private eFindBar: HTMLElement | null = null;

  /** The search, lower-cased unless findOptions.caseSensitive. */
  private findQuery(): string {
    const q = (this.options.findSearchValue ?? '').trim();
    return this.options.findOptions?.caseSensitive ? q : q.toLowerCase();
  }

  /** How often the search occurs in a piece of text (AG Grid counts every occurrence). */
  private findCount(text: string, q = this.findQuery()): number {
    if (!q || !text) return 0;
    const hay = this.options.findOptions?.caseSensitive ? text : text.toLowerCase();
    let n = 0;
    for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) n++;
    return n;
  }

  /** Every cell whose text contains the search, in display order (rows, then columns). */
  private findMatches(): Array<{ node: RowNode<T>; colId: string; rowIndex: number; numInMatch: number }> {
    if (this.findCache) return this.findCache;
    const q = this.findQuery();
    const out: Array<{ node: RowNode<T>; colId: string; rowIndex: number; numInMatch: number }> = [];
    if (q && !this.infiniteModel) {
      const cols = this.displayedCols.filter((c) => !c.masked && !c.isRowNumber);
      // findOptions.currentPageOnly: only the rows of the current page
      let from = 0;
      let to = this.displayed.length;
      if (this.options.findOptions?.currentPageOnly && this.options.pagination) {
        const size = this.paginationGetPageSize();
        from = this.paginationGetCurrentPage() * size;
        to = Math.min(to, from + size);
      }
      for (let i = from; i < to; i++) {
        const node = this.displayed[i];
        if (node.stub || node.detail) continue;
        for (const c of cols) {
          const n = this.findCount(this.findTextOf(c, node), q);
          for (let k = 1; k <= n; k++) out.push({ node, colId: c.colId, rowIndex: i, numInMatch: k });
        }
      }
    }
    this.findCache = out;
    return out;
  }

  /** How many cells match gridOptions.findSearchValue. */
  findGetTotalMatches(): number {
    // findOptions.searchDetail: matches inside open detail grids count too
    let detail = 0;
    if (this.options.findOptions?.searchDetail) {
      for (const info of this.detailGrids.values()) {
        const api = info.api as Grid<unknown> | undefined;
        if (!api || api.isDestroyed()) continue;
        if (api.getGridOption('findSearchValue') !== this.options.findSearchValue) api.setGridOption('findSearchValue', this.options.findSearchValue);
        detail += api.findGetTotalMatches();
      }
    }
    return this.findMatches().length + detail;
  }

  /** The highlighted match: its row, column and position (1-based), or null. */
  findGetActiveMatch(): { node: RowNode<T>; column: Column<T>; rowIndex: number; numInMatch: number; numOverall: number } | null {
    const m = this.findActive >= 0 ? this.findMatches()[this.findActive] : undefined;
    const column = m ? this.getColumn(m.colId) : undefined;
    return m && column ? { node: m.node, column, rowIndex: m.rowIndex, numInMatch: m.numInMatch, numOverall: this.findActive + 1 } : null;
  }

  /** How many matches there are in one cell. */
  findGetNumMatches(params: { node: RowNode<T>; column: Column<T> | string | null }): number {
    const col = typeof params.column === 'string' ? this.getColumn(params.column) : params.column;
    if (!col || col.masked) return 0;
    return this.findCount(this.findTextOf(col, params.node));
  }

  /** A cell's text split into plain parts and matches (to draw find highlights in your own renderer). */
  findGetParts(params: { node: RowNode<T>; column: Column<T> | string | null; value: string; precedingNumMatches?: number }): Array<{ value: string; match?: boolean; activeMatch?: boolean }> {
    const q = this.findQuery();
    const text = params.value ?? '';
    if (!q || !text) return [{ value: text }];
    const col = typeof params.column === 'string' ? this.getColumn(params.column) : params.column;
    const active = this.findActive >= 0 ? this.findMatches()[this.findActive] : null;
    const activeHere = active && col && active.node === params.node && active.colId === col.colId ? active.numInMatch - (params.precedingNumMatches ?? 0) : -1;
    const hay = this.options.findOptions?.caseSensitive ? text : text.toLowerCase();
    const parts: Array<{ value: string; match?: boolean; activeMatch?: boolean }> = [];
    let at = 0;
    let k = 0;
    for (let i = hay.indexOf(q); i >= 0; i = hay.indexOf(q, i + q.length)) {
      if (i > at) parts.push({ value: text.slice(at, i) });
      k++;
      parts.push({ value: text.slice(i, i + q.length), match: true, ...(k === activeHere ? { activeMatch: true } : {}) });
      at = i + q.length;
    }
    if (at < text.length) parts.push({ value: text.slice(at) });
    return parts;
  }

  /** Search again (after your data or renderers changed); keeps the active match where possible. */
  findRefresh(): void {
    this.refreshFind(false);
    this.renderRows(true);
  }

  findNext(): void {
    this.findMove(1);
  }

  findPrevious(): void {
    this.findMove(-1);
  }

  /** Go to match number n (1-based). */
  findGoTo(n: number): void {
    const total = this.findMatches().length;
    if (!total) return;
    this.findActive = clamp(Math.round(n) - 1, 0, total - 1);
    this.showFindActive();
  }

  findClearActive(): void {
    this.findActive = -1;
    this.findInDetail = null;
    this.renderRows(true);
    this.updateFindBar();
    this.dispatch('findChanged', { value: this.findGetTotalMatches(), newValue: null });
  }

  /** findOptions.searchDetail: the open detail grids that have matches, with the master row each one sits under. */
  private findDetailEntries(): Array<{ id: string; api: Grid<unknown>; afterRow: number; count: number }> {
    if (!this.options.findOptions?.searchDetail) return [];
    const out: Array<{ id: string; api: Grid<unknown>; afterRow: number; count: number }> = [];
    for (const [id, info] of this.detailGrids) {
      const api = info.api as Grid<unknown> | undefined;
      if (!api || api.isDestroyed()) continue;
      const master = this.getRowNode(id.replace(/^detail_/, ''));
      if (!master || master.rowIndex == null) continue;
      if (api.getGridOption('findSearchValue') !== this.options.findSearchValue) api.setGridOption('findSearchValue', this.options.findSearchValue);
      const count = api.findGetTotalMatches();
      if (count) out.push({ id, api, afterRow: master.rowIndex, count });
    }
    return out.sort((a, b) => a.afterRow - b.afterRow);
  }

  /** Every match in order: this grid's cells, with each open detail grid's matches right after its master row. */
  private findSequence(): Array<{ master: number } | { detail: { id: string; api: Grid<unknown> }; n: number }> {
    const list = this.findMatches();
    const details = this.findDetailEntries();
    const seq: Array<{ master: number } | { detail: { id: string; api: Grid<unknown> }; n: number }> = [];
    let d = 0;
    list.forEach((m, i) => {
      while (d < details.length && details[d].afterRow < m.rowIndex) {
        for (let n = 1; n <= details[d].count; n++) seq.push({ detail: details[d], n });
        d++;
      }
      seq.push({ master: i });
    });
    for (; d < details.length; d++) for (let n = 1; n <= details[d].count; n++) seq.push({ detail: details[d], n });
    return seq;
  }

  /** Where find is in a detail grid (findOptions.searchDetail), or null when the active match is in this grid. */
  private findInDetail: { id: string; n: number } | null = null;

  private findMove(step: number): void {
    const total = this.findMatches().length;
    const seq = this.options.findOptions?.searchDetail ? this.findSequence() : null;
    if (seq && seq.length > total) {
      let pos = -1;
      if (this.findInDetail) {
        const cur = this.findInDetail;
        pos = seq.findIndex((e) => 'detail' in e && e.detail.id === cur.id && e.n === cur.n);
      } else if (this.findActive >= 0) pos = seq.findIndex((e) => 'master' in e && e.master === this.findActive);
      const next = pos < 0 ? (step > 0 ? 0 : seq.length - 1) : (pos + step + seq.length) % seq.length;
      const e = seq[next];
      for (const info of this.detailGrids.values()) {
        const api = info.api as Grid<unknown> | undefined;
        if (api && !api.isDestroyed() && (!('detail' in e) || api !== e.detail.api)) api.findClearActive();
      }
      if ('detail' in e) {
        this.findInDetail = { id: e.detail.id, n: e.n };
        this.findActive = -1;
        this.renderRows(true);
        e.detail.api.findGoTo(e.n);
        this.updateFindBar();
        this.dispatch('findChanged', { value: seq.length, newValue: next + 1 });
      } else {
        this.findInDetail = null;
        this.findActive = e.master;
        this.showFindActive();
      }
      return;
    }
    this.findInDetail = null;
    if (!total) {
      this.updateFindBar();
      return;
    }
    if (this.findActive < 0) {
      // start from the focused cell, like a browser's find
      const f = this.focused;
      const list = this.findMatches();
      const colOrder = new Map(this.displayedCols.map((c, i) => [c.colId, i]));
      const after = f ? list.findIndex((m) => m.rowIndex > f.rowIndex || (m.rowIndex === f.rowIndex && (colOrder.get(m.colId) ?? 0) >= (colOrder.get(f.colId) ?? 0))) : 0;
      this.findActive = step > 0 ? (after < 0 ? 0 : after) : (after <= 0 ? total - 1 : after - 1);
    } else this.findActive = (this.findActive + step + total) % total;
    this.showFindActive();
  }

  private showFindActive(): void {
    const m = this.findMatches()[this.findActive];
    if (!m) return;
    this.ensureIndexVisible(m.rowIndex);
    this.ensureColumnVisible(m.colId);
    this.setFocusedCell(m.rowIndex, m.colId, false);
    this.renderRows(true);
    this.updateFindBar();
    this.announce(this.t('findMatchOf', 'Match {0} of {1}', [this.findActive + 1, this.findMatches().length]));
    this.dispatch('findChanged', { value: this.findMatches().length, newValue: this.findActive + 1 });
  }

  /** The search changed or the rows changed: work the matches out again. */
  private refreshFind(searchChanged: boolean): void {
    const before = this.findActive >= 0 ? this.findMatches()[this.findActive] : null;
    this.findCache = null;
    if (searchChanged) {
      this.findActive = -1;
      this.findInDetail = null;
    }
    else if (before) {
      const i = this.findMatches().findIndex((m) => m.node === before.node && m.colId === before.colId && m.numInMatch === before.numInMatch);
      this.findActive = i;
    }
    if (searchChanged) {
      this.renderRows(true);
      this.dispatch('findChanged', { value: this.findMatches().length, newValue: null });
    }
    this.updateFindBar();
  }

  /** Open the find bar (gridOptions.findBar, or Ctrl/Cmd+F inside the grid). */
  openFindBar(focus = true): void {
    if (!this.eFindBar) {
      const input = h('input', { class: 'agr-input agr-find-input', type: 'search', placeholder: this.t('findPlaceholder', 'Find in grid…'), 'aria-label': this.t('findInGrid', 'Find in grid') });
      const count = h('span', { class: 'agr-find-count', 'aria-live': 'polite' });
      const prev = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': this.t('findPrevious', 'Previous match'), title: this.t('findPrevious', 'Previous match') }, [icon('prev', 14)]);
      const next = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': this.t('findNext', 'Next match'), title: this.t('findNext', 'Next match') }, [icon('next', 14)]);
      const close = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': this.t('closeFind', 'Close find'), title: this.t('closeFind', 'Close find') }, [icon('close', 14)]);
      let t: ReturnType<typeof setTimeout> | undefined;
      input.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(() => this.setGridOption('findSearchValue', input.value), 120);
      });
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          clearTimeout(t);
          if ((this.options.findSearchValue ?? '') !== input.value) this.setGridOption('findSearchValue', input.value);
          if (e.shiftKey) this.findPrevious();
          else this.findNext();
          input.focus();
        } else if (e.key === 'Escape') this.closeFindBar();
      });
      prev.addEventListener('click', () => this.findPrevious());
      next.addEventListener('click', () => this.findNext());
      close.addEventListener('click', () => this.closeFindBar());
      this.eFindBar = h('div', { class: 'agr-find-bar', role: 'search', 'aria-label': this.t('findInGrid', 'Find in grid') }, [icon('search', 14), input, count, prev, next, close]);
      this.eMain.before(this.eFindBar);
    }
    this.eFindBar.hidden = false;
    const input = this.eFindBar.querySelector<HTMLInputElement>('.agr-find-input')!;
    input.value = this.options.findSearchValue ?? '';
    this.updateFindBar();
    if (focus) {
      input.focus();
      input.select();
    }
  }

  closeFindBar(): void {
    if (!this.eFindBar) return;
    this.eFindBar.hidden = true;
    this.setGridOption('findSearchValue', '');
    this.eViewport.focus({ preventScroll: true });
  }

  private updateFindBar(): void {
    const count = this.eFindBar?.querySelector('.agr-find-count');
    if (!count) return;
    const total = this.findMatches().length;
    count.textContent = !this.findQuery() ? '' : total ? this.t('findCount', '{0} of {1}', [this.findActive >= 0 ? this.findActive + 1 : 0, total]) : this.t('noMatches', 'No matches');
  }

  /* ---------------- tooltips (hover and keyboard focus) ---------------- */

  private tooltipText(col: Column<T>, node: RowNode<T>, cell: HTMLElement): string | null {
    const note = this.notesOn() && this.options.noteTrigger !== 'click' ? this.getCellNote(node.id, col.colId) : null;
    if (note) return note.author ? `${note.author}: ${note.text}` : note.text;
    const def = col.colDef;
    const value = this.valueOf(col, node);
    if (col.masked) return null;
    // AG Grid 36 colDef.tooltip: text, true (the formatted value) or a function
    if (def.tooltip != null && def.tooltip !== false) {
      try {
        return tooltipText(def.tooltip, { value, data: node.data, node, colDef: def, column: col, location: 'cell', api: this }, this.formattedOf(col, node)) || null;
      } catch {
        return null;
      }
    }
    if (def.tooltipValueGetter) {
      try {
        return def.tooltipValueGetter({ value, data: node.data, node, colDef: def, column: col, api: this }) || null;
      } catch {
        return null;
      }
    }
    if (def.tooltipField && node.data) {
      const v = getPath(node.data, def.tooltipField);
      return v == null || v === '' ? null : String(v);
    }
    if (def.tooltipComponent || def.tooltipComponentSelector) {
      const f = this.formattedOf(col, node);
      return f || null;
    }
    if (this.options.tooltipShowMode === 'whenTruncated') {
      const el = cell.querySelector<HTMLElement>('.agr-cell-value') ?? cell;
      if (el.scrollWidth > el.clientWidth + 1) return this.formattedOf(col, node);
    }
    return null;
  }

  private scheduleTooltip(cell: HTMLElement | null): void {
    if (this.tooltipTimer) clearTimeout(this.tooltipTimer);
    this.tooltipTimer = null;
    if (!cell) {
      const noteShown = this.tooltipEl?.classList.contains('agr-tooltip-note');
      const hide = noteShown ? this.options.noteHideDelay ?? 0 : this.options.tooltipHideDelay ?? 0;
      if (hide > 0) this.tooltipTimer = setTimeout(() => this.hideTooltip(), hide);
      else this.hideTooltip();
      return;
    }
    const rowEl = cell.closest<HTMLElement>('.agr-row');
    const idx = Number(rowEl?.dataset.rowIndex);
    const node = Number.isFinite(idx) ? this.getDisplayedRowAtIndex(idx) : undefined;
    const col = cell.dataset.colId ? this.getColumn(cell.dataset.colId) : null;
    if (!node || !col) return;
    const hasNote = this.notesOn() && this.options.noteTrigger !== 'click' && !!this.getCellNote(node.id, col.colId);
    this.tooltipTimer = setTimeout(() => {
      this.tooltipTimer = null;
      if (this.destroyed || !cell.isConnected) return;
      const text = this.tooltipText(col, node, cell);
      if (!text) return this.hideTooltip();
      // enableBrowserTooltips: the browser's own tooltip (title attribute)
      if (this.options.enableBrowserTooltips) {
        cell.title = text;
        return;
      }
      this.showTooltip(cell, text, col, node);
      if (hasNote) this.tooltipEl?.classList.add('agr-tooltip-note');
    }, hasNote ? this.options.noteShowDelay ?? 180
      : this.tooltipEl || Date.now() - this.tooltipHiddenAt < 1000 ? this.options.tooltipSwitchShowDelay ?? 200 : this.options.tooltipShowDelay ?? 600);
  }

  private tooltipComp: ComponentHandle | null = null;

  /** Header (group) tooltip text: headerTooltipValueGetter (deprecated AG Grid), else headerTooltip. */
  private headerTipText(def: { headerTooltip?: unknown; headerTooltipValueGetter?: (p: never) => unknown }, params: Record<string, unknown>, fallback: string): string | undefined {
    if (typeof def.headerTooltipValueGetter === 'function') {
      try {
        const v = def.headerTooltipValueGetter(params as never);
        return v == null || v === '' ? undefined : String(v);
      } catch (err) {
        console.error('Aurum Grid: headerTooltipValueGetter threw', err);
      }
    }
    return tooltipText(def.headerTooltip as never, params as never, fallback);
  }

  /** A header with a tooltipComponent: shows it (location 'header' / 'headerGroup') after tooltipShowDelay. */
  private attachHeaderTooltip(el: HTMLElement, def: { headerTooltip?: unknown; headerTooltipValueGetter?: (p: never) => unknown; tooltipComponent?: unknown; tooltipComponentParams?: Record<string, unknown> }, base: Record<string, unknown>, fallback: string): void {
    const text = this.headerTipText(def, { ...base, data: undefined, node: null, api: this }, fallback);
    if (!text || !def.tooltipComponent) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    el.addEventListener('mouseenter', () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (!el.isConnected || this.destroyed) return;
        this.hideTooltip();
        const tip = h('div', { class: 'agr-tooltip agr-tooltip-custom', role: 'tooltip', id: `${this.gridId}-tooltip` });
        this.tooltipComp = createComponent(def.tooltipComponent as GridComponent<Record<string, unknown>>, { ...def.tooltipComponentParams, ...base, value: text, valueFormatted: text, api: this as GridApi<T>, context: this.options.context }, 'tooltip component');
        tip.append(this.tooltipComp.element);
        this.eRoot.append(tip);
        this.tooltipCell = el;
        this.dispatch('tooltipShow', { tooltipGui: tip, parentGui: el, column: (base.column as Column<T>) ?? null, node: null, value: text } as Partial<GridEvent<T>>);
        const r = el.getBoundingClientRect();
        const p = clampToViewport(r.left, r.bottom + 4, tip.offsetWidth || 160, tip.offsetHeight || 28);
        tip.style.left = `${Math.round(p.x)}px`;
        tip.style.top = `${Math.round(p.y)}px`;
      }, this.options.tooltipShowDelay ?? 600);
    });
    el.addEventListener('mouseleave', () => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (this.tooltipCell === el) this.hideTooltip();
    });
  }

  private showTooltip(cell: HTMLElement, text: string, col?: Column<T>, node?: RowNode<T>): void {
    this.hideTooltip();
    const id = `${this.gridId}-tooltip`;
    const tip = h('div', { class: 'agr-tooltip', role: 'tooltip', id });
    const tparams = col && node ? {
      ...col.colDef.tooltipComponentParams,
      value: text, valueFormatted: this.formattedOf(col, node), data: node.data, node, column: col, colDef: col.colDef, location: 'cell', api: this as GridApi<T>,
    } : null;
    let picked: { component: GridComponent<Record<string, unknown>>; params?: Record<string, unknown> } | undefined;
    try {
      picked = tparams ? (col?.colDef.tooltipComponentSelector?.(tparams as never) as typeof picked) : undefined;
    } catch (err) {
      console.error('Aurum Grid: tooltipComponentSelector threw', err);
    }
    const comp = picked?.component ?? col?.colDef.tooltipComponent;
    if (comp && node && col) {
      this.tooltipComp = createComponent(comp, {
        ...col.colDef.tooltipComponentParams, ...picked?.params,
        value: text, valueFormatted: this.formattedOf(col, node), data: node.data, node, column: col, location: 'cell', api: this as GridApi<T>,
      }, 'tooltip component');
      tip.classList.add('agr-tooltip-custom');
      tip.append(this.tooltipComp.element);
    } else tip.textContent = text;
    this.eRoot.append(tip);
    // tooltipInteraction: the tooltip stays while the pointer is over it (so its content can be used)
    if (this.options.tooltipInteraction) {
      tip.classList.add('agr-tooltip-interactive');
      tip.addEventListener('mouseenter', () => {
        if (this.tooltipTimer) clearTimeout(this.tooltipTimer);
        this.tooltipTimer = null;
      });
      tip.addEventListener('mouseleave', () => this.scheduleTooltip(null));
    }
    this.tooltipCell = cell;
    this.dispatch('tooltipShow', { tooltipGui: tip, parentGui: cell, column: col ?? null, node: node ?? null, value: text } as Partial<GridEvent<T>>);
    const r = cell.getBoundingClientRect();
    const p = clampToViewport(r.left, r.bottom + 4, tip.offsetWidth || 160, tip.offsetHeight || 28);
    tip.style.left = `${Math.round(p.x)}px`;
    tip.style.top = `${Math.round(p.y)}px`;
    cell.setAttribute('aria-describedby', id);
    this.tooltipEl = tip;
  }

  private tooltipHiddenAt = 0;
  private tooltipCell: HTMLElement | null = null;

  private hideTooltip(): void {
    this.tooltipComp?.destroy();
    this.tooltipComp = null;
    if (!this.tooltipEl) return;
    this.tooltipHiddenAt = Date.now();
    this.dispatch('tooltipHide', { parentGui: this.tooltipCell } as Partial<GridEvent<T>>);
    this.tooltipCell = null;
    const id = this.tooltipEl.id;
    this.eRoot.querySelectorAll(`[aria-describedby="${id}"]`).forEach((el) => el.removeAttribute('aria-describedby'));
    this.tooltipEl.remove();
    this.tooltipEl = null;
  }

  announce(message: string): void {
    this.eLive.textContent = '';
    // a fresh text node makes screen readers re-announce identical messages
    setTimeout(() => {
      if (!this.destroyed) this.eLive.textContent = message;
    }, 30);
  }

  /* ======================================================================
   * Rendering
   * ==================================================================== */

  viewportWidth(): number {
    return this.eViewport.clientWidth || this.eRoot.clientWidth || 1000;
  }

  bodyViewportHeight(): number {
    const ch = this.eViewport.clientHeight;
    const sticky = (this.totalRowPosition() ? this.baseRowHeight() : 0) + this.pinnedHeight('top') + this.pinnedHeight('bottom');
    return Math.max(this.baseRowHeight(), (ch || 600) - this.headerTotalHeight - sticky);
  }

  /* ---------------- pinned rows ---------------- */

  private pinnedHeight(where: 'top' | 'bottom'): number {
    const list = where === 'top' ? this.pinnedTopNodes : this.pinnedBottomNodes;
    return list.reduce((sum, n) => sum + (n.rowHeight || this.baseRowHeight()), 0);
  }

  /** Rows gridOptions.isRowPinned has been asked about. */
  private pinAsked = new WeakSet<RowNode<T>>();

  /** Build the pinned row nodes from pinnedTopRowData / pinnedBottomRowData and the rows users pinned. */
  private buildPinnedNodes(): void {
    // gridOptions.isRowPinned: rows start pinned when it says 'top' / 'bottom' (users can unpin them)
    const ask = this.options.isRowPinned;
    if (ask && !this.infiniteModel) {
      for (const n of this.clientModel.leaves) {
        if (this.pinAsked.has(n)) continue;
        this.pinAsked.add(n);
        let where: unknown;
        try {
          where = ask(n);
        } catch (err) {
          console.error('Aurum Grid: isRowPinned threw', err);
        }
        if (where === 'top' || where === 'bottom') this.userPinned.set(n.id, where);
      }
    }
    const make = (where: 'top' | 'bottom', rows: T[] | undefined): RowNode<T>[] => {
      const node = (id: string, data: T) => {
        let n = this.pinnedNodeCache.get(id);
        if (!n) {
          n = new RowNode<T>(id, data);
          n.rowPinned = where;
          this.pinnedNodeCache.set(id, n);
        }
        n.data = data;
        used.add(id);
        return n;
      };
      const out: RowNode<T>[] = (rows ?? []).map((data, i) => node(`${where === 'top' ? 't' : 'b'}-${i}`, data));
      for (const [id, side] of this.userPinned) {
        if (side !== where) continue;
        const src = this.getRowNode(id);
        if (!src || src.data === undefined) continue;
        const n = node(`pinned-${where}-${id}`, src.data);
        n.pinnedSource = src;
        out.push(n);
      }
      for (const n of out) n.rowHeight = this.rowHeightFor(n);
      return out;
    };
    const used = new Set<string>();
    this.pinnedTopNodes = make('top', this.options.pinnedTopRowData);
    this.pinnedBottomNodes = make('bottom', this.options.pinnedBottomRowData);
    for (const id of [...this.pinnedNodeCache.keys()]) if (!used.has(id)) this.pinnedNodeCache.delete(id);
  }

  getPinnedTopRowCount(): number {
    return this.pinnedTopNodes.length;
  }
  getPinnedBottomRowCount(): number {
    return this.pinnedBottomNodes.length;
  }
  getPinnedTopRow(index: number): RowNode<T> | undefined {
    return this.pinnedTopNodes[index];
  }
  getPinnedBottomRow(index: number): RowNode<T> | undefined {
    return this.pinnedBottomNodes[index];
  }

  /** Pin a row to the top or bottom (null unpins it). Works whether or not enableRowPinning is on. */
  setRowPinned(node: RowNode<T>, where: 'top' | 'bottom' | null): void {
    const src = node.pinnedSource ?? node;
    if (src.rowPinned && !node.pinnedSource) return; // rows from pinnedTopRowData are pinned by definition
    const before = this.userPinned.get(src.id) ?? null;
    if (before === where) return;
    if (where) this.userPinned.set(src.id, where);
    else this.userPinned.delete(src.id);
    this.layoutAndRender(true);
    this.dispatch('pinnedRowDataChanged', { node: src, data: src.data, oldValue: before, newValue: where });
    this.dispatch('pinnedRowsChanged', { node: src, pinned: where, source: 'api' } as Partial<GridEvent<T>>);
  }

  /** Where a row is pinned by the user, or null. */
  isRowPinned(node: RowNode<T>): 'top' | 'bottom' | null {
    return node.rowPinned ?? this.userPinned.get((node.pinnedSource ?? node).id) ?? null;
  }

  private canPinRow(node: RowNode<T>): boolean {
    if (!this.options.enableRowPinning || node.group || node.detail || node.stub || node.data === undefined) return false;
    try {
      return this.options.isRowPinnable ? !!this.options.isRowPinnable(node.pinnedSource ?? node) : true;
    } catch {
      return false;
    }
  }

  private renderPinnedRows(): void {
    this.buildPinnedNodes();
    for (const el of this.pinnedComps) this.destroyCell(el);
    this.pinnedComps.clear();
    const totalTop = this.totalRowPosition() === 'top' ? this.baseRowHeight() : 0;
    const totalBottom = this.totalRowPosition() === 'bottom' ? this.baseRowHeight() : 0;
    const paint = (box: HTMLElement, nodes: RowNode<T>[], where: 'top' | 'bottom') => {
      box.hidden = !nodes.length;
      box.style.top = where === 'top' ? `${this.headerTotalHeight + totalTop}px` : '';
      box.style.bottom = where === 'bottom' ? `${totalBottom}px` : '';
      if (!nodes.length) {
        box.replaceChildren();
        box.style.height = '';
        return;
      }
      let y = 0;
      const rows = nodes.map((node, i) => {
        const rowEl = h('div', {
          class: `agr-row agr-row-pinned agr-row-pinned-${where} ${i % 2 ? 'agr-row-odd' : 'agr-row-even'}`,
          role: 'row', 'data-pinned-index': String(i), 'data-row-id': node.id,
        });
        if (this.options.suppressRowTransform) rowEl.style.top = `${y}px`;
        else rowEl.style.transform = `translateY(${y}px)`;
        rowEl.style.height = `${node.rowHeight}px`;
        const rc = this.options.rowClass;
        if (rc) rowEl.classList.add(...(Array.isArray(rc) ? rc : [rc]).filter(Boolean));
        this.applyRowStyle(rowEl, node, -1);
        rowEl.style.width = `${this.totalWidth}px`;
        const extra = this.options.getRowClass?.({ node, data: node.data, rowIndex: -1 });
        if (extra) rowEl.classList.add(...(Array.isArray(extra) ? extra : [extra]).filter(Boolean));
        y += node.rowHeight;
        const covered = this.coveredBySpan(node);
        // rowIndex for pinned rows is negative so focus/ids never clash with body rows
        const fakeIndex = where === 'top' ? -100 - i : -10000 - i;
        this.displayedCols.forEach((col, ci) => {
          if (covered.has(col.colId)) return;
          const cell = h('div', { role: 'gridcell', 'aria-colindex': String(ci + 1) });
          cell.dataset.colId = col.colId;
          this.renderCell(cell, node, col, fakeIndex);
          cell.removeAttribute('id');
          this.pinnedComps.add(cell);
          rowEl.append(cell);
        });
        return rowEl;
      });
      box.style.height = `${y}px`;
      box.style.width = `${this.totalWidth}px`;
      box.replaceChildren(...rows);
    };
    paint(this.ePinnedTop, this.pinnedTopNodes, 'top');
    paint(this.ePinnedBottom, this.pinnedBottomNodes, 'bottom');
    for (const n of this.pinnedTopNodes.concat(this.pinnedBottomNodes)) {
      if (n.pinnedSource) this.renderedRows.get(n.pinnedSource.id)?.el.classList.add('agr-row-pinned-source');
    }
  }

  private pinnedHit(e: Event): { node: RowNode<T>; col: Column<T> | null; cell: HTMLElement | null } | null {
    const rowEl = (e.target as HTMLElement).closest<HTMLElement>('.agr-row-pinned');
    if (!rowEl) return null;
    const list = rowEl.classList.contains('agr-row-pinned-top') ? this.pinnedTopNodes : this.pinnedBottomNodes;
    const node = list[Number(rowEl.dataset.pinnedIndex)];
    if (!node) return null;
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.agr-cell');
    const colId = cell?.dataset.colId;
    return { node, col: colId ? this.getColumn(colId) ?? null : null, cell };
  }

  /** groupHideColumnsUntilExpanded: a level's group column shows once a group of the level above is open. */
  private hiddenUntilExpanded(c: Column<T>): boolean {
    const o = this.options;
    if (!o.groupHideColumnsUntilExpanded || !c.isAutoGroup || !c.showRowGroup || c.groupLevel === 0 || o.treeData) return false;
    if (o.groupDisplayType !== 'multipleColumns' && !o.groupHideOpenParents) return false;
    // with groupHideOpenParents an open group's row is not displayed, so look at the groups themselves
    const groups = o.groupHideOpenParents ? [...this.clientModel.groupCache.values()] : this.displayed;
    for (const r of groups) if (r.group && r.data === undefined && r.level === c.groupLevel - 1 && r.expanded) return false;
    return true;
  }

  private computeLayout(): void {
    this.findCache = null;
    // columnGroupShow: children of a closed group marked 'open' (and of an open group marked 'closed') are hidden
    const cols = this.allColumnsIncludingAuto().filter((c) => c.visible && c.isShownByGroups() && !this.hiddenUntilExpanded(c));
    const left = cols.filter((c) => c.pinned === 'left');
    const right = cols.filter((c) => c.pinned === 'right');
    const center = cols.filter((c) => !c.pinned);
    // autogroup first within its section
    const autoFirst = (list: Column<T>[]) => list.sort((a, b) => Number(b.isAutoGroup) - Number(a.isAutoGroup));
    autoFirst(left);
    autoFirst(center);
    // the selection column comes first (after row numbers)
    if (this.selectionCol) {
      if (this.selectionCol.pinned === 'right') right.push(this.selectionCol);
      else if (this.selectionCol.pinned === 'left') left.unshift(this.selectionCol);
      else center.unshift(this.selectionCol);
    }
    // row numbers sit at the start edge (the right in RTL)
    if (this.rowNumberCol) {
      if (this.rowNumberCol.pinned === 'right') right.push(this.rowNumberCol);
      else left.unshift(this.rowNumberCol);
    }
    this.displayedCols = [...left, ...center, ...right];

    // flex sizing
    const flexCols = this.displayedCols.filter((c) => c.flex && c.flex > 0);
    if (flexCols.length) {
      const fixed = this.displayedCols.filter((c) => !(c.flex && c.flex > 0)).reduce((s, c) => s + c.actualWidth, 0);
      let remaining = Math.max(0, this.viewportWidth() - fixed - 2);
      let totalFlex = flexCols.reduce((s, c) => s + (c.flex ?? 0), 0);
      const pending = [...flexCols];
      // iterate to respect min/max constraints
      for (let pass = 0; pass < 3 && pending.length; pass++) {
        for (const c of [...pending]) {
          const want = (remaining * (c.flex ?? 0)) / totalFlex;
          const w = clampWidth(want, c.colDef);
          if (w !== Math.round(want)) {
            c.actualWidth = w;
            remaining -= w;
            totalFlex -= c.flex ?? 0;
            pending.splice(pending.indexOf(c), 1);
          }
        }
      }
      for (const c of pending) c.actualWidth = clampWidth((remaining * (c.flex ?? 0)) / Math.max(1, totalFlex), c.colDef);
    }

    const place = (list: Column<T>[]) => {
      let x = 0;
      for (const c of list) {
        c.left = x;
        x += c.actualWidth;
      }
      return x;
    };
    this.leftWidth = place(left);
    this.centerWidth = place(center);
    this.rightWidth = place(right);
    this.totalWidth = this.leftWidth + this.centerWidth + this.rightWidth;
    this.colX.clear();
    for (const c of left) this.colX.set(c.colId, c.left);
    for (const c of center) this.colX.set(c.colId, this.leftWidth + c.left);
    for (const c of right) this.colX.set(c.colId, this.leftWidth + this.centerWidth + c.left);

    const depth = this.headerGroupDepth();
    const floating = this.displayedCols.some((c) => c.colDef.floatingFilter);
    this.headerRowCount = depth + 1 + (floating ? 1 : 0);
    const hh = this.headerRowHeight();
    this.headerTotalHeight = depth * this.groupHeaderRowHeight() + this.columnHeaderRowHeight() + (floating ? (this.options.floatingFiltersHeight ?? Math.max(30, hh - 6)) : 0);
  }

  /** Full layout (columns, header, sizes) followed by a row render. */
  layoutAndRender(forceRows = false): void {
    if (this.destroyed) return;
    this.applyLockedPositions();
    this.resolveDataTypes();
    this.computeLayout();
    // domLayout 'print': every row and column drawn, the grid as tall and wide as its content
    const print = this.options.domLayout === 'print';
    const autoHeight = this.options.domLayout === 'autoHeight' || print;
    this.eRoot.classList.toggle('agr-auto-height', autoHeight);
    this.eRoot.classList.toggle('agr-print-layout', print);
    this.eRoot.classList.toggle('agr-zebra', this.options.zebraRows !== false);
    this.eRoot.classList.toggle('agr-menu-always', !!this.options.suppressMenuHide);
    this.eRoot.classList.toggle('agr-no-row-hover', !!this.options.suppressRowHoverHighlight);
    this.eRoot.classList.toggle('agr-animate-col-resize', !!this.options.animateColumnResizing);
    // scrollbars: always shown / never shown
    this.eRoot.classList.toggle('agr-always-hscroll', !!this.options.alwaysShowHorizontalScroll && !this.options.suppressHorizontalScroll);
    this.eRoot.classList.toggle('agr-always-vscroll', !!this.options.alwaysShowVerticalScroll);
    this.eRoot.classList.toggle('agr-no-hscroll', !!this.options.suppressHorizontalScroll);
    this.eRoot.classList.toggle('agr-wheel-to-page', !!this.options.suppressPreventDefaultOnMouseWheel);
    this.eRoot.classList.toggle('agr-no-input-clear', !!this.options.suppressInputClearButton);
    if (this.options.scrollbarWidth != null) this.eRoot.style.setProperty('--agr-scrollbar-width', `${this.options.scrollbarWidth}px`);
    this.eViewport.setAttribute('role', this.options.treeData || this.getRowGroupColumns().length ? 'treegrid' : 'grid');
    this.eViewport.setAttribute('aria-rowcount', String(this.getDisplayedRowCount() + this.headerRowCount + (this.totalRowPosition() ? 1 : 0)));
    this.renderTotalRow();
    this.renderPinnedRows();
    this.eViewport.setAttribute('aria-colcount', String(this.displayedCols.length));
    if (this.selMode() === 'multiple') this.eViewport.setAttribute('aria-multiselectable', 'true');
    else this.eViewport.removeAttribute('aria-multiselectable');
    const totalH = this.offsets[this.offsets.length - 1] ?? 0;
    this.eBody.style.height = `${totalH}px`;
    this.eBody.style.width = `${this.totalWidth}px`;
    this.eHeader.style.width = `${this.totalWidth}px`;
    const tr = this.eTotal.firstElementChild as HTMLElement | null;
    if (tr) tr.style.width = `${this.totalWidth}px`;
    this.eHeader.style.height = `${this.headerTotalHeight}px`;
    if (autoHeight) this.eViewport.style.height = `${this.headerTotalHeight + totalH + 2}px`;
    else this.eViewport.style.removeProperty('height');
    this.updateScrollVars();
    this.renderHeader();
    this.renderGroupPanel();
    if (this.options.toolbar && !this.eToolbar.childElementCount) this.renderToolbar();
    this.renderRows(forceRows);
    this.renderOverlay();
    this.renderStatusBar();
    this.renderPaging();
  }

  private updateScrollVars(): void {
    const sl = this.eViewport.scrollLeft;
    const rs = Math.min(0, this.viewportWidth() - this.totalWidth);
    this.eRoot.style.setProperty('--agr-sl', `${sl}px`);
    this.eRoot.style.setProperty('--agr-rs', `${rs}px`);
    this.eRoot.style.setProperty('--agr-vw', `${this.viewportWidth()}px`);
    this.eRoot.style.setProperty('--agr-pl', `${this.displayedCols.filter((c) => c.pinned === 'left').reduce((w, c) => w + c.actualWidth, 0)}px`);
    this.eRoot.style.setProperty('--agr-cols-w', `${this.displayedCols.reduce((w, c) => w + c.actualWidth, 0)}px`);
    const x = this.scrollX();
    this.eRoot.classList.toggle('agr-scrolled-x', x > 0);
    this.eRoot.classList.toggle('agr-scroll-more-x', x < this.totalWidth - this.viewportWidth() - 1);
  }

  /* ---- right-to-left ---- */

  private rtl = false;

  /** enableRtl: mirror the grid (columns start on the right, pinned 'left' columns sit on the right). */
  private applyRtl(): void {
    this.rtl = !!this.options.enableRtl;
    this.eRoot.setAttribute('dir', this.rtl ? 'rtl' : 'ltr');
    this.eRoot.classList.toggle('agr-rtl', this.rtl);
  }

  isRtl(): boolean {
    return this.rtl;
  }

  /** How far the body is scrolled from its start edge (the right edge in RTL), always >= 0. */
  private scrollX(): number {
    return this.rtl ? Math.abs(this.eViewport.scrollLeft) : this.eViewport.scrollLeft;
  }

  private setScrollX(x: number): void {
    this.eViewport.scrollLeft = this.rtl ? -x : x;
  }

  /** Inline style placing something `x` px from the start edge. */
  private xCss(x: number | undefined): string {
    return this.rtl ? `right:${x}px` : `left:${x}px`;
  }

  private placeX(el: HTMLElement, x: number | undefined): void {
    if (this.rtl) { el.style.left = ''; el.style.right = `${x}px`; }
    else { el.style.right = ''; el.style.left = `${x}px`; }
  }

  private onScroll(sync = false): void {
    if (sync) {
      this.updateScrollVars();
      this.renderRows(false);
      return;
    }
    if (this.scrollRaf != null) return;
    // debounceVerticalScrollbar: vertical scrolling draws rows once it pauses (100ms, as AG Grid)
    if (this.options.debounceVerticalScrollbar && this.eViewport.scrollTop !== this.lastScrollTop) {
      this.lastScrollTop = this.eViewport.scrollTop;
      if (this.vScrollDebounce) clearTimeout(this.vScrollDebounce);
      this.updateScrollVars();
      this.vScrollDebounce = setTimeout(() => {
        this.vScrollDebounce = null;
        if (this.destroyed) return;
        this.renderRows(false);
        this.dispatch('bodyScroll', { top: this.eViewport.scrollTop, left: this.eViewport.scrollLeft, direction: 'vertical' } as Partial<GridEvent<T>>);
      }, 100);
      return;
    }
    // suppressAnimationFrame: draw straight away instead of on the next animation frame
    const later = this.options.suppressAnimationFrame ? (cb: () => void) => (cb(), null) : raf;
    this.scrollRaf = later(() => {
      this.scrollRaf = null;
      if (this.destroyed) return;
      this.updateScrollVars();
      this.renderRows(false);
      const pos = { top: this.eViewport.scrollTop, left: this.eViewport.scrollLeft, direction: 'vertical' } as Partial<GridEvent<T>>;
      this.dispatch('bodyScroll', pos);
      // bodyScrollEnd: once scrolling has stopped
      if (this.scrollEndTimer) clearTimeout(this.scrollEndTimer);
      this.scrollEndTimer = setTimeout(() => {
        this.scrollEndTimer = null;
        if (!this.destroyed) this.dispatch('bodyScrollEnd', { top: this.eViewport.scrollTop, left: this.eViewport.scrollLeft } as Partial<GridEvent<T>>);
      }, 100);
    });
  }

  private pinClass(col: Column<T>): string {
    if (col.pinned === 'left') {
      const lastLeft = this.displayedCols.filter((c) => c.pinned === 'left').pop();
      return 'agr-pinned-left' + (lastLeft === col ? ' agr-pinned-left-last' : '');
    }
    if (col.pinned === 'right') {
      const firstRight = this.displayedCols.find((c) => c.pinned === 'right');
      return 'agr-pinned-right' + (firstRight === col ? ' agr-pinned-right-first' : '');
    }
    return '';
  }

  renderHeader(): void {
    const hh = this.groupHeaderRowHeight();
    const depth = this.headerGroupDepth();
    const frag = document.createDocumentFragment();
    // column-group rows
    for (let level = 0; level < depth; level++) {
      const row = h('div', { class: 'agr-header-row agr-header-group-row', role: 'row', 'aria-rowindex': String(level + 1), style: `height:${hh}px;top:${level * hh}px` });
      let i = 0;
      while (i < this.displayedCols.length) {
        const col = this.displayedCols[i];
        const g = col.groupPath[level];
        let j = i + 1;
        while (j < this.displayedCols.length && g && this.displayedCols[j].groupPath[level]?.groupId === g.groupId && this.displayedCols[j].pinned === col.pinned) j++;
        const width = this.displayedCols.slice(i, j).reduce((s, c) => s + c.actualWidth, 0);
        const grp = g?.group;
        const gdef = grp ? { ...this.options.defaultColGroupDef, ...grp.colGroupDef } as ColGroupDef<T> : null;
        const gname = grp ? this.getDisplayNameForColumnGroup(grp, 'header') : '';
        const cell = h('div', {
          class: `agr-header-group-cell ${this.pinClass(col)} ${g?.headerClass ?? ''} ${g ? '' : 'agr-header-group-empty'} ${gdef?.suppressStickyLabel ? 'agr-header-group-no-sticky' : ''} ${gdef?.wrapHeaderText ? 'agr-header-wrap' : ''} ${gdef?.autoHeaderHeight ? 'agr-header-auto-height' : ''}`,
          role: 'columnheader', 'aria-colindex': String(i + 1), 'aria-colspan': String(j - i),
          'data-group-id': grp?.groupId,
          'aria-expanded': grp?.isExpandable() ? String(grp.expanded) : undefined,
          title: gdef && !gdef.tooltipComponent ? this.headerTipText(gdef, { value: gname, data: undefined, node: null, colDef: null, column: null, columnGroup: grp, location: 'headerGroup', api: this }, gname) : undefined,
          style: `${this.xCss(this.colX.get(col.colId))};width:${width}px;height:${hh}px`,
        });
        if (grp && gdef?.tooltipComponent) this.attachHeaderTooltip(cell, gdef, { value: gname, columnGroup: grp, colDef: gdef, location: 'headerGroup' }, gname);
        if (grp && gdef) {
          const st = typeof gdef.headerStyle === 'function' ? gdef.headerStyle({ colDef: gdef, api: this }) : gdef.headerStyle;
          if (st) Object.assign(cell.style, st);
          if (gdef.cellAriaRole) cell.setAttribute('role', gdef.cellAriaRole);
          const toggle = () => this.setColumnGroupOpened(grp, !grp.expanded);
          if (gdef.headerGroupComponent) {
            const comp = this.keptComponent(`hg:${grp.groupId}`, gdef.headerGroupComponent, {
              ...gdef.headerGroupComponentParams, displayName: gname, columnGroup: grp,
              setExpanded: (open: boolean) => this.setColumnGroupOpened(grp, open),
              setTooltip: (v: string) => cell.setAttribute('title', v), api: this as GridApi<T>,
            }, 'headerGroupComponent');
            cell.append(comp.element);
          } else {
            const glabel = h('span', { class: 'agr-header-label', text: gname });
            cell.append(glabel);
            if (gdef.headerNameEditable) glabel.addEventListener('dblclick', (e) => {
              e.stopPropagation();
              this.startGroupHeaderEdit(grp, glabel);
            });
            if (grp.isExpandable()) {
              const btn = h('button', {
                class: `agr-header-expand ${grp.expanded ? 'agr-header-expanded' : ''}`, type: 'button',
                'aria-label': grp.expanded ? this.t('collapseColumnGroup', 'Collapse column group') : this.t('expandColumnGroup', 'Expand column group'),
                text: grp.expanded ? '‹' : '›',
              });
              btn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggle();
              });
              cell.append(btn);
            }
          }
          cell.addEventListener('keydown', (e) => {
            if (gdef.suppressHeaderKeyboardEvent?.({ event: e, api: this })) return;
            if (e.key === 'Enter' && grp.isExpandable()) {
              e.preventDefault();
              toggle();
            }
          });
          cell.addEventListener('contextmenu', (e) => {
            e.stopPropagation();
            if (gdef.suppressHeaderContextMenu) return;
            e.preventDefault();
            this.openColumnGroupMenu(grp, { x: e.clientX, y: e.clientY });
          });
        }
        row.append(cell);
        i = j;
      }
      frag.append(row);
    }
    // column row
    this.headerCompUsed.clear();
    const ch = this.columnHeaderRowHeight();
    const row = h('div', { class: 'agr-header-row', role: 'row', 'aria-rowindex': String(depth + 1), style: `height:${ch}px;top:${depth * hh}px` });
    // counted only when a header checkbox needs them: each is a pass over every row
    let selCounts: { selected: number; selectable: number } | null = null;
    const counts = () => (selCounts ??= {
      selected: this.getSelectedNodes().length,
      selectable: this.infiniteModel ? this.getFilteredSortedLeaves().length : this.clientModel.filteredLeafCount,
    });
    this.displayedCols.forEach((col, i) => {
      const sortIdx = this.getSortColumns().indexOf(col);
      const multi = this.getSortColumns().length > 1;
      const filtered = this.isColumnFilterActive(col.colId);
      const cell = h('div', {
        class: `agr-header-cell ${this.pinClass(col)} ${col.isNumeric ? 'agr-header-right' : ''} ${classString(col.colDef.headerClass, { colDef: col.colDef, column: col, api: this })} ${filtered ? 'agr-header-filtered' : ''} ${col.colDef.wrapHeaderText ? 'agr-header-wrap' : ''} ${col.colDef.autoHeaderHeight ? 'agr-header-auto-height' : ''} ${col.isRowNumber ? 'agr-header-row-number' : ''} ${this.selectedColumns.has(col.colId) ? 'agr-header-col-selected' : ''}`,
        role: 'columnheader',
        id: this.cellDomId(-1, col.colId),
        'aria-colindex': String(i + 1),
        'aria-sort': col.sort === 'asc' ? 'ascending' : col.sort === 'desc' ? 'descending' : col.sortable ? 'none' : undefined,
        'data-col-id': col.colId,
        title: col.colDef.tooltipComponent ? undefined : this.headerTipText(col.colDef, { value: col.headerName, data: undefined, node: null, colDef: col.colDef, column: col, location: 'header', api: this }, col.headerName),
        style: `${this.xCss(this.colX.get(col.colId))};width:${col.actualWidth}px;height:${ch}px`,
        draggable: !col.isAutoGroup && !col.isRowNumber && !col.colDef.suppressMovable && !col.colDef.lockPosition && !this.options.suppressMovableColumns ? 'true' : undefined,
      });
      if (col.colDef.tooltipComponent) this.attachHeaderTooltip(cell, col.colDef, { value: col.headerName, column: col, colDef: col.colDef, location: 'header' }, col.headerName);
      const hs = typeof col.colDef.headerStyle === 'function' ? col.colDef.headerStyle({ colDef: col.colDef, column: col, api: this }) : col.colDef.headerStyle;
      if (hs) Object.assign(cell.style, hs);
      // a column outside any group spans up through the group rows (AG Grid), unless suppressSpanHeaderHeight
      if (depth && !col.groupPath.length && !col.colDef.suppressSpanHeaderHeight) {
        cell.style.top = `${-depth * hh}px`;
        cell.style.height = `${ch + depth * hh}px`;
        cell.classList.add('agr-header-spanned');
      }
      cell.addEventListener('mouseenter', () => {
        this.hoveredColId = col.colId;
        this.dispatch('columnHeaderMouseOver', { column: col } as Partial<GridEvent<T>>);
      });
      cell.addEventListener('mouseleave', () => {
        if (this.hoveredColId === col.colId) this.hoveredColId = null;
        this.dispatch('columnHeaderMouseLeave', { column: col } as Partial<GridEvent<T>>);
      });
      cell.addEventListener('contextmenu', (e) => {
        this.dispatch('columnHeaderContextMenu', { column: col, event: e } as Partial<GridEvent<T>>);
        // right-click on a header opens the column menu there (AG Grid), unless suppressHeaderContextMenu
        if (col.colDef.suppressHeaderContextMenu || col.colDef.suppressMenu || col.isRowNumber || (e.target as HTMLElement).closest('input, .agr-header-edit')) return;
        e.preventDefault();
        this.openColumnMenu(col, cell);
      });
      const custom = col.colDef.headerComponent;
      if (custom) {
        const comp = this.keptComponent(`h:${col.colId}`, custom, this.headerParams(col), 'headerComponent');
        comp.element.classList.add('agr-header-custom');
        cell.append(comp.element);
        cell.classList.add('agr-header-has-custom');
      }
      if (!custom && (col.colDef.headerCheckboxSelection || (col.isAutoGroup && this.checkboxesInAutoGroup() && this.selObj()!.headerCheckbox !== false)) && this.selMode() === 'multiple') {
        const cb = h('input', { type: 'checkbox', class: 'agr-checkbox', 'aria-label': this.t('selectAllRows', 'Select all rows'), tabindex: '-1' });
        const { selected, selectable } = counts();
        cb.checked = selectable > 0 && selected >= selectable;
        cb.indeterminate = selected > 0 && selected < selectable;
        cb.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleHeaderSelection();
        });
        cell.append(cb);
      }
      const label = h('span', { class: 'agr-header-label', text: col.getDisplayName('header') + (col.aggFunc && this.getRowGroupColumns().length && !this.options.suppressAggFuncInHeader && typeof col.aggFunc === 'string' ? ` (${this.t(`agg_${col.aggFunc}`, col.aggFunc)})` : '') });
      if (!custom) cell.append(label);
      if (!custom && (col.colDef.editableHeader || col.colDef.headerNameEditable)) {
        label.title = this.t('headerEditHint', 'Double-click to rename');
        label.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          this.startHeaderEdit(col, label);
        });
      }
      if (custom) {
        /* the custom header draws its own label, sort and menu */
      } else if (col.sort) {
        cell.append(h('span', { class: `agr-sort-ind ${col.sortType === 'absolute' ? 'agr-sort-absolute' : ''}`, 'aria-hidden': 'true' }, [this.iconFor(col.sort === 'asc' ? (col.sortType === 'absolute' ? 'sortAbsoluteAscending' : 'sortAscending') : (col.sortType === 'absolute' ? 'sortAbsoluteDescending' : 'sortDescending'), col.sort, 13, col), multi ? h('span', { class: 'agr-sort-idx', text: String(sortIdx + 1) }) : '']));
      }
      else if (col.sortable && (col.colDef.unSortIcon ?? this.options.unSortIcon)) {
        cell.append(h('span', { class: 'agr-sort-ind agr-sort-none', 'aria-hidden': 'true' }, [this.iconFor('sortUnSort', 'sortNone', 13, col)]));
      }
      if (!custom && filterKindFor(col) && !col.isAutoGroup && !col.colDef.suppressHeaderFilterButton) {
        const fb = h('button', {
          type: 'button', class: `agr-header-filter-btn ${filtered ? 'is-active' : ''}`, tabindex: '-1',
          'aria-label': filtered ? this.t('filterColumnActive', 'Filter {0} (active)', [col.headerName]) : this.t('filterColumn', 'Filter {0}', [col.headerName]), 'aria-haspopup': 'dialog', title: filtered ? this.t('filteredClickToChange', 'Filtered — click to change') : this.t('filter', 'Filter'),
        }, [this.iconFor('filter', 'filter', 13, col)]);
        fb.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openFilterPopup(col, fb);
        });
        cell.append(fb);
        cell.classList.add('agr-has-filter-btn');
      } else if (filtered && !custom) cell.append(h('span', { class: 'agr-filter-ind', title: this.t('filtered', 'Filtered'), 'aria-label': this.t('filtered', 'Filtered') }, [icon('filter', 12)]));
      if (!custom && !col.colDef.suppressMenu && !col.colDef.suppressHeaderMenuButton) {
        const btn = h('button', { type: 'button', class: 'agr-header-menu-btn', 'aria-label': this.t('columnMenuButton', 'Column menu for {0}', [col.headerName]), tabindex: '-1' }, [this.iconFor('menu', 'menu', 14, col)]);
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openColumnMenu(col, cell);
        });
        cell.append(btn);
      }
      if (col.resizable) {
        const grip = h('div', { class: 'agr-resize-handle', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': this.t('resizeColumn', 'Resize {0}', [col.headerName]) });
        grip.addEventListener('pointerdown', (e) => this.startColumnResize(e, col));
        grip.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          if (this.options.suppressAutoSize || col.colDef.suppressAutoSize) return;
          this.autoSizeColumns([col.colId]);
        });
        grip.addEventListener('click', (e) => e.stopPropagation());
        cell.append(grip);
      }
      cell.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('.agr-header-menu-btn, .agr-header-filter-btn, .agr-resize-handle, input, .agr-header-edit')) return;
        this.dispatch('columnHeaderClicked', { column: col, event: e } as Partial<GridEvent<T>>);
        this.setFocusedCell(-1, col.colId, false);
        if (custom) return; // a custom header sorts through params.progressSort()
        if (col.isRowNumber) return;
        // columnSelection: Alt+click (Option+click) selects the column; Shift adds to the selection
        if (this.options.columnSelection && e.altKey) {
          this.setColumnsSelected([col.colId], !this.selectedColumns.has(col.colId), !e.shiftKey);
          return;
        }
        this.cycleSort(col, this.multiSortFor(e));
      });
      cell.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('application/x-agr-col', col.colId);
        e.dataTransfer?.setData('text/plain', col.headerName);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        this.eRoot.classList.add('agr-col-dragging');
        // agr-column-moving drives the move animation (suppressColumnMoveAnimation turns it off)
        if (!this.options.suppressColumnMoveAnimation) this.eRoot.classList.add('agr-column-moving');
        this.armColumnDragCleanup(col);
        this.movingColId = col.colId;
        col.fire('movingChanged');
        this.dispatch('dragStarted', { target: cell, column: col } as Partial<GridEvent<T>>);
      });
      cell.addEventListener('dragend', (de) => this.endColumnDrag(col, de, cell));
      cell.addEventListener('dragover', (e) => {
        if (!e.dataTransfer?.types.includes('application/x-agr-col')) return;
        e.preventDefault();
        cell.classList.add('agr-header-drop');
        // AG Grid moves the column while you drag (suppressMoveWhenColumnDragging: only on drop)
        const moving = this.movingColId;
        if (!moving || moving === col.colId || this.options.suppressMoveWhenColumnDragging) return;
        const r = cell.getBoundingClientRect();
        const from = this.columns.findIndex((c) => c.colId === moving);
        const to = this.columns.indexOf(col);
        const pastHalf = r.width ? (from < to ? e.clientX > r.left + r.width / 2 : e.clientX < r.left + r.width / 2) : true;
        if (from >= 0 && to >= 0 && pastHalf) this.moveColumns([moving], to);
      });
      cell.addEventListener('dragleave', () => cell.classList.remove('agr-header-drop'));
      cell.addEventListener('drop', (e) => {
        cell.classList.remove('agr-header-drop');
        const id = e.dataTransfer?.getData('application/x-agr-col');
        if (!id || id === col.colId) return;
        e.preventDefault();
        this.moveColumns([id], this.columns.indexOf(col));
      });
      if (this.focused?.rowIndex === -1 && this.focused.colId === col.colId) cell.classList.add('agr-cell-focus');
      row.append(cell);
    });
    frag.append(row);
    // floating filters
    if (this.displayedCols.some((c) => c.colDef.floatingFilter)) {
      const fh = this.headerTotalHeight - depth * hh - ch;
      const frow = h('div', { class: 'agr-header-row agr-floating-row', role: 'row', 'aria-rowindex': String(depth + 2), style: `height:${fh}px;top:${depth * hh + ch}px` });
      this.displayedCols.forEach((col, i) => {
        const cell = h('div', {
          class: `agr-floating-cell ${this.pinClass(col)}`, role: 'gridcell', 'aria-colindex': String(i + 1), 'data-col-id': col.colId,
          style: `${this.xCss(this.colX.get(col.colId))};width:${col.actualWidth}px;height:${fh}px`,
        });
        const kind = col.colDef.floatingFilter ? filterKindFor(col) : null;
        const ffComp = col.colDef.floatingFilter ? col.colDef.floatingFilterComponent : undefined;
        if (ffComp) {
          const comp = this.keptComponent(`f:${col.colId}`, ffComp, {
            ...col.colDef.floatingFilterComponentParams,
            column: col,
            currentModel: this.getColumnFilterModel(col.colId) ?? null,
            setModel: (m: unknown) => this.setColumnFilterModel(col.colId, (m ?? null) as ColumnFilterModel | null),
            showParentFilter: () => this.openFilterPopup(col, cell),
            api: this as GridApi<T>,
          }, 'floatingFilterComponent');
          cell.append(comp.element);
        } else if (kind === 'text' || kind === 'number') {
          const cur = this.filterModel[col.colId];
          const input = h('input', {
            class: 'agr-input agr-floating-input', type: 'text', placeholder: kind === 'number' ? '> 0, < 5, =3' : this.t('filterEllipsis', 'Filter…'),
            'aria-label': this.t('filterColumn', 'Filter {0}', [col.headerName]),
          });
          if (cur && cur.filterType === 'text') input.value = cur.filter ?? '';
          if (cur && cur.filterType === 'number') input.value = `${opSymbol(cur.type)}${cur.filter ?? ''}`;
          let t: ReturnType<typeof setTimeout>;
          input.addEventListener('input', () => {
            this.dispatch('floatingFilterUiChanged', { column: col } as Partial<GridEvent<T>>);
            clearTimeout(t);
            t = setTimeout(() => {
              const v = input.value.trim();
              if (!v) return this.setColumnFilterModel(col.colId, null);
              if (kind === 'text') return this.setColumnFilterModel(col.colId, { filterType: 'text', type: 'contains', filter: v });
              const m = /^(>=|<=|>|<|=|!=)?\s*(-?[\d.,]+)$/.exec(v);
              if (!m) return;
              const map: Record<string, 'equals' | 'notEqual' | 'greaterThan' | 'lessThan' | 'greaterThanOrEqual' | 'lessThanOrEqual'> = {
                '>': 'greaterThan', '<': 'lessThan', '>=': 'greaterThanOrEqual', '<=': 'lessThanOrEqual', '=': 'equals', '!=': 'notEqual',
              };
              this.setColumnFilterModel(col.colId, { filterType: 'number', type: map[m[1] ?? '='], filter: Number(m[2].replace(/,/g, '')) });
            }, 220);
          });
          input.addEventListener('keydown', (e) => e.stopPropagation());
          cell.append(input, ...this.floatingFilterButton(col, cell));
        } else if (kind === 'date') {
          // AG Grid's date floating filter: pick a date to show rows on that day (equals)
          const cur = this.filterModel[col.colId];
          const entry = dateEntry(col, this.t('filterColumn', 'Filter {0}', [col.headerName]), this.t('filterEllipsis', 'Filter…'), 'floatingFilter', 'agr-input agr-floating-input');
          if (cur && cur.filterType === 'date' && !cur.namedRange && cur.type === 'equals') entry.value = cur.dateFrom ?? '';
          const onDate = () => {
            this.dispatch('floatingFilterUiChanged', { column: col } as Partial<GridEvent<T>>);
            const v = entry.value;
            this.setColumnFilterModel(col.colId, v ? { filterType: 'date', type: 'equals', dateFrom: v } : null);
          };
          entry.addEventListener('input', onDate);
          entry.addEventListener('change', onDate);
          entry.addEventListener('keydown', (e) => e.stopPropagation());
          cell.append(entry, ...this.floatingFilterButton(col, cell));
        } else if (kind) {
          const btn = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost agr-floating-btn', 'aria-label': this.t('openFilterFor', 'Open filter for {0}', [col.headerName]) }, [icon('filter', 12), ` ${this.isColumnFilterActive(col.colId) ? this.t('filtered', 'Filtered') : this.t('any', 'Any')}`]);
          btn.addEventListener('click', () => this.openColumnMenu(col, btn));
          cell.append(btn);
        }
        frow.append(cell);
      });
      frag.append(frow);
    }
    this.eHeader.replaceChildren(frag);
    // components no longer shown (column hidden or its component removed) are destroyed
    for (const [key, entry] of this.headerCompCache) {
      if (this.headerCompUsed.has(key)) continue;
      entry.handle.destroy();
      this.headerCompCache.delete(key);
    }
    if (this.displayedCols.some((c) => c.colDef.autoHeaderHeight) || this.measuredHeaderHeight || this.measuredGroupHeaderHeight || this.eHeader.querySelector('.agr-header-group-cell.agr-header-auto-height')) {
      if (this.measuringHeights < 3 && this.measureHeaderHeight()) {
        this.measuringHeights++;
        try {
          this.layoutAndRender(false);
        } finally {
          this.measuringHeights--;
        }
      }
    }
  }

  /** A header-area component that survives repaints: refreshed with new params, recreated only if it can't refresh. */
  private keptComponent<P>(key: string, comp: GridComponent<P>, params: P, what: string): ComponentHandle<P> {
    this.headerCompUsed.add(key);
    const cached = this.headerCompCache.get(key);
    if (cached && cached.comp === comp && cached.handle.refresh(params)) return cached.handle as ComponentHandle<P>;
    cached?.handle.destroy();
    const handle = createComponent(comp, params, what);
    this.headerCompCache.set(key, { comp, handle: handle as ComponentHandle });
    return handle;
  }

  /** What a custom header component receives (AG Grid IHeaderParams). */
  private headerParams(col: Column<T>): HeaderComponentParams<T> {
    return {
      ...col.colDef.headerComponentParams,
      column: col,
      displayName: col.headerName,
      enableSorting: col.sortable,
      enableMenu: !col.colDef.suppressMenu,
      progressSort: (multi?: boolean) => this.cycleSort(col, !!multi),
      setSort: (sort, multi) => {
        const model = multi ? this.getSortModel().filter((m) => m.colId !== col.colId) : [];
        if (sort) model.push({ colId: col.colId, sort });
        this.setSortModel(model);
      },
      showColumnMenu: (source: HTMLElement) => this.openColumnMenu(col, source),
      showFilter: (source: HTMLElement) => this.openFilterPopup(col, source),
      api: this as GridApi<T>,
    };
  }

  /** editableHeader: rename a column in place (Enter saves, Escape cancels). */
  /** colGroupDef.headerNameEditable: rename a column group in place (Enter keeps, Escape cancels). */
  startGroupHeaderEdit(grp: ColumnGroup<T>, label?: HTMLElement): void {
    const target = label ?? this.eHeader.querySelector<HTMLElement>(`.agr-header-group-cell[data-group-id="${cssEscape(grp.groupId)}"] .agr-header-label`);
    if (!target) return;
    const original = grp.colGroupDef.headerName ?? '';
    const input = h('input', { type: 'text', class: 'agr-input agr-header-edit', 'aria-label': this.t('headerGroupEditLabel', 'Column group name'), value: original });
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      const v = input.value.trim();
      if (save && v && v !== original) {
        grp.colGroupDef = { ...grp.colGroupDef, headerName: v };
        this.dispatch('columnHeaderNameChanged', { columnGroup: grp, oldValue: original, newValue: v } as Partial<GridEvent<T>>);
      }
      this.renderHeader();
      this.eViewport.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('mousedown', (e) => e.stopPropagation());
    target.replaceChildren(input);
    input.focus();
    input.select();
  }

  startHeaderEdit(col: Column<T>, label?: HTMLElement): void {
    const target = label ?? this.eHeader.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${cssEscape(col.colId)}"] .agr-header-label`);
    if (!target) return;
    // gridOptions.columnHeaderEdit: applyMode 'live' (default, every keystroke) or 'deferred' (Apply / Cancel)
    const opts = this.options.columnHeaderEdit ?? {};
    const live = opts.applyMode !== 'deferred';
    const cell = target.closest<HTMLElement>('.agr-header-cell');
    if (cell && !opts.suppressColumnHighlighting) cell.classList.add('agr-header-editing');
    const original = col.headerName;
    const input = h('input', { type: 'text', class: 'agr-input agr-header-edit', 'aria-label': this.t('headerEditLabel', 'Column name'), value: original });
    let done = false;
    const apply = (v: string) => {
      if (!v || v === col.headerName) return;
      const old = col.headerName;
      col.colDef = { ...col.colDef, headerName: v };
      this.logAudit({ action: 'rename', colId: col.colId, oldValue: old, newValue: v });
      this.dispatch('columnHeaderNameChanged', { column: col, colId: col.colId, oldValue: old, newValue: v });
    };
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      if (save) apply(input.value.trim());
      else if (live && col.headerName !== original) apply(original);
      this.renderHeader();
      this.eViewport.focus({ preventScroll: true });
    };
    if (live) input.addEventListener('input', () => apply(input.value.trim()));
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    const parts: HTMLElement[] = [input];
    if (!live) {
      const ok = h('button', { type: 'button', class: 'agr-btn agr-header-edit-apply', text: this.t('apply', 'Apply') });
      const cancel = h('button', { type: 'button', class: 'agr-btn agr-header-edit-cancel', text: this.t('cancel', 'Cancel') });
      ok.addEventListener('mousedown', (e) => e.preventDefault());
      cancel.addEventListener('mousedown', (e) => e.preventDefault());
      ok.addEventListener('click', (e) => { e.stopPropagation(); finish(true); });
      cancel.addEventListener('click', (e) => { e.stopPropagation(); finish(false); });
      parts.push(ok, cancel);
      input.addEventListener('blur', () => finish(false));
    } else input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
    target.replaceWith(...parts);
    input.focus();
    input.select();
  }

  /** The rows of a group that pass the filters. */
  private filteredLeavesOf(n: RowNode<T>): RowNode<T>[] {
    const out: RowNode<T>[] = [];
    const walk = (x: RowNode<T>) => {
      for (const c of x.childrenAfterFilter) {
        if (c.data !== undefined && !c.filler) out.push(c);
        if (c.childrenAfterFilter.length) walk(c);
      }
    };
    walk(n);
    return out;
  }

  /** The rows the header checkbox acts on: rowSelection.selectAll 'all', 'filtered' (default) or 'currentPage'. */
  private selectAllTargets(): RowNode<T>[] {
    // legacy colDef.headerCheckboxSelectionFilteredOnly / headerCheckboxSelectionCurrentPageOnly pick the rows
    const legacy = this.selObj() ? undefined : this.displayedCols.find((c) => c.colDef.headerCheckboxSelection);
    const mode = this.selObj()?.selectAll ?? (legacy?.colDef.headerCheckboxSelectionCurrentPageOnly ? 'currentPage' : legacy?.colDef.headerCheckboxSelectionFilteredOnly ? 'filtered' : 'filtered');
    if (mode === 'all') return this.clientModel.leaves;
    // the displayed rows are the current page already
    if (mode === 'currentPage' && this.options.pagination) return this.selectionScope('currentPage');
    return this.getFilteredSortedLeaves();
  }

  private toggleHeaderSelection(): void {
    const leaves = this.selectAllTargets();
    const allSelected = leaves.length > 0 && leaves.every((n) => n.selected || !this.canSelect(n));
    this.setNodesSelected({ nodes: leaves, newValue: !allSelected }, 'headerCheckbox');
  }

  private startColumnResize(e: PointerEvent, col: Column<T>): void {
    if (this.ignoresTouch(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = col.actualWidth;
    const target = e.target as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      /* jsdom */
    }
    this.eRoot.classList.add('agr-resizing');
    this.dispatch('dragStarted', { target, column: col } as Partial<GridEvent<T>>);
    // Shift (or colResizeDefault 'shift'): the next column gives or takes the width, so the total stays the same
    const shift = e.shiftKey || this.options.colResizeDefault === 'shift';
    const idx = this.displayedCols.indexOf(col);
    const neighbour = shift ? this.displayedCols.slice(idx + 1).find((c) => c.resizable && c.pinned === col.pinned) ?? null : null;
    const startN = neighbour?.actualWidth ?? 0;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) * (col.pinned === 'right' ? -1 : 1) * (this.rtl ? -1 : 1);
      if (neighbour) {
        // keep both within their min / max
        const w = clampWidth(startW + dx, col.colDef);
        const nw = clampWidth(startN - (w - startW), neighbour.colDef);
        const applied = startN - nw;
        col.actualWidth = startW + applied;
        neighbour.actualWidth = nw;
        neighbour.flex = null;
      } else col.actualWidth = clampWidth(startW + dx, col.colDef);
      col.flex = null;
      this.layoutAndRender(false);
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      this.eRoot.classList.remove('agr-resizing');
      this.userResizedColumn = true; // the user's widths win over autoSizeStrategy from now on
      this.dispatch('columnResized', { column: col, finished: true } as Partial<GridEvent<T>>, this.options.onColumnResized);
      this.dispatch('dragStopped', { target, column: col } as Partial<GridEvent<T>>);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  /* ---- menus: AG Grid item names (DefaultMenuItem), getMainMenuItems / getContextMenuItems, colDef menu items ---- */

  /** The default column menu, as AG Grid item names (our extras appended). */
  private defaultColumnMenuNames(col: Column<T>): string[] {
    const n: string[] = [];
    if (col.sortable) n.push('sortAscending', 'sortDescending', ...(col.isNumeric ? ['sortAbsoluteAscending', 'sortAbsoluteDescending'] : []), 'sortUnSort', 'separator');
    if (filterKindFor(col) && !col.isAutoGroup) n.push('columnFilter', 'separator');
    n.push('pinSubMenu', 'separator');
    if (col.isNumeric && !col.isAutoGroup && !col.isRowNumber && !col.masked && (this.getRowGroupColumns().length || col.aggFunc)) n.push('valueAggSubMenu');
    if (col.isNumeric && !col.isAutoGroup && !col.isRowNumber && !col.masked && col.colDef.enableShowValuesAs !== false) n.push('showValuesAsSubMenu');
    n.push('autoSizeThis', 'autoSizeAll', 'separator');
    if (!col.isAutoGroup && col.colDef.enableRowGroup !== false && !this.options.treeData) n.push(col.rowGroupActive ? 'rowUnGroup' : 'rowGroup');
    if (this.getRowGroupColumns().length || this.options.treeData) n.push('expandAll', 'contractAll');
    if ((col.colDef.editableHeader || col.colDef.headerNameEditable) && !col.isAutoGroup) n.push('editColumnName');
    if (this.options.enableCalculatedColumns || this.options.calculatedColumns) n.push('calculatedColumn', ...(col.colDef.calculated || col.colDef.calculatedExpression != null ? ['editCalculatedColumn', 'removeCalculatedColumn'] : []));
    n.push('separator', 'columnChooser', 'resetColumns');
    return n;
  }

  /** One built-in menu item by its AG Grid name (null when it doesn't apply). */
  menuItemByName(name: string, ctx: { col?: Column<T> | null; node?: RowNode<T> | null; anchor?: HTMLElement | null; mouse?: { x: number; y: number } | null }): MenuItemDef | null {
    const t = this.t.bind(this);
    const col = ctx.col ?? null;
    const node = ctx.node ?? null;
    const later = (fn: () => void) => () => setTimeout(fn, 0);
    switch (name) {
      case 'separator': return { name: '', separator: true };
      case 'sortAscending': return col?.sortable ? { name: t('sortAscending', 'Sort ascending'), checked: col.sort === 'asc' && col.sortType !== 'absolute', action: () => this.applySort(col, 'asc', 'default') } : null;
      case 'sortDescending': return col?.sortable ? { name: t('sortDescending', 'Sort descending'), checked: col.sort === 'desc' && col.sortType !== 'absolute', action: () => this.applySort(col, 'desc', 'default') } : null;
      case 'sortAbsoluteAscending': return col?.sortable ? { name: t('sortAbsoluteAscending', 'Sort absolute ascending'), checked: col.sort === 'asc' && col.sortType === 'absolute', action: () => this.applySort(col, 'asc', 'absolute') } : null;
      case 'sortAbsoluteDescending': return col?.sortable ? { name: t('sortAbsoluteDescending', 'Sort absolute descending'), checked: col.sort === 'desc' && col.sortType === 'absolute', action: () => this.applySort(col, 'desc', 'absolute') } : null;
      case 'sortUnSort': return col?.sortable ? { name: t('clearSort', 'Clear sort'), disabled: !col.sort, action: () => this.setSortModel(this.getSortModel().filter((m) => m.colId !== col.colId)) } : null;
      case 'columnFilter': return col && filterKindFor(col) ? { name: t('filterEllipsis', 'Filter…'), icon: 'filter', action: later(() => this.openFilterPopup(col)) } : null;
      case 'pinSubMenu':
        return col ? { name: t('pinColumn', 'Pin column'), icon: 'pin', disabled: !!col.colDef.lockPinned, subMenu: [this.menuItemByName('pinLeft', ctx)!, this.menuItemByName('pinRight', ctx)!, this.menuItemByName('clearPinned', ctx)!] } : null;
      case 'pinLeft': return col ? { name: t('pinLeft', 'Pin left'), checked: col.pinned === 'left', disabled: !!col.colDef.lockPinned, action: () => this.setColumnsPinned([col.colId], 'left') } : null;
      case 'pinRight': return col ? { name: t('pinRight', 'Pin right'), checked: col.pinned === 'right', disabled: !!col.colDef.lockPinned, action: () => this.setColumnsPinned([col.colId], 'right') } : null;
      case 'clearPinned': return col ? { name: t('noPin', 'No pin'), checked: !col.pinned, disabled: !!col.colDef.lockPinned, action: () => this.setColumnsPinned([col.colId], null) } : null;
      case 'moveLeft':
      case 'moveRight': {
        if (!col) return null;
        const i = this.columns.indexOf(col);
        const to = name === 'moveLeft' ? i - 1 : i + 1;
        const locked = !!col.colDef.lockPosition || !!col.colDef.suppressMovable || to < 0 || to >= this.columns.length;
        return { name: name === 'moveLeft' ? t('moveLeft', 'Move left') : t('moveRight', 'Move right'), disabled: locked, action: () => this.moveColumns([col.colId], to) };
      }
      case 'valueAggSubMenu': {
        if (!col) return null;
        const allowed = col.colDef.allowedAggFuncs ?? ['sum', 'min', 'max', 'count', 'avg', 'first', 'last', ...Object.keys(this.options.aggFuncs ?? {})];
        return {
          name: t('valueAggregation', 'Value aggregation'), icon: 'sum', disabled: !!this.options.functionsReadOnly,
          subMenu: [
            { name: t('noAgg', 'No agg'), checked: !col.aggFunc, action: () => this.setColumnAggFunc(col, null) },
            ...allowed.map((a) => ({ name: this.t(`agg_${a}`, a), checked: col.aggFunc === a, action: () => this.setColumnAggFunc(col, a as AggFunc) })),
          ],
        };
      }
      case 'showValuesAsSubMenu': {
        if (!col) return null;
        const current = normaliseShowValuesAs(col.showValuesAs)?.type ?? 'value';
        const def = { ...(this.options.defaultColDef?.showValuesAsDef ?? {}), ...(col.colDef.showValuesAsDef ?? {}) } as ShowValuesAsDef;
        const modes = resolveModes(def);
        const labels: Record<string, string> = {
          percentOfGrandTotal: t('showValuesAsGrandTotal', '% of grand total'), percentOfColumnTotal: t('showValuesAsColumnTotal', '% of column total'),
          percentOfRowTotal: t('showValuesAsRowTotal', '% of row total'), percentOfParentRowTotal: t('showValuesAsParentTotal', '% of parent group total'),
          percentOfParentColumnTotal: t('showValuesAsParentColumnTotal', '% of parent column total'),
        };
        const sub: MenuItemDef[] = [{ name: t('showValuesAsValue', 'Values'), checked: current === 'value', action: () => this.setColumnShowValuesAs(col.colId, null) }];
        for (const [name, m] of Object.entries(modes)) {
          const app = typeof m.applicability === 'function' ? m.applicability({ column: col, rowGroupActive: this.getRowGroupColumns().length > 0, treeData: !!this.options.treeData, pivotActive: !!this.options.pivotMode, api: this }) : m.applicability;
          if (app === 'hide') continue;
          sub.push({ name: labels[name] ?? modeLabel(name, m), checked: current === name, disabled: app === false || app === 'disabled' || app === 'inapplicable', action: () => this.setColumnShowValuesAs(col.colId, name as ShowValuesAs) });
        }
        return { name: t('showValuesAs', 'Show values as'), icon: 'chart', subMenu: sub };
      }
      case 'autoSizeThis': return col ? { name: t('autosizeThisColumn', 'Autosize this column'), icon: 'expand', disabled: !!col.colDef.suppressAutoSize, action: () => this.autoSizeColumns([col.colId]) } : null;
      case 'autoSizeAll': return { name: t('autosizeAllColumns', 'Autosize all columns'), action: () => this.autoSizeAllColumns() };
      case 'rowGroup': return col && !col.rowGroupActive ? { name: t('groupBy', 'Group by {0}', [col.headerName]), icon: 'group', action: () => this.uiGroupBy(col.colId) } : null;
      case 'rowUnGroup': return col && col.rowGroupActive ? { name: t('ungroupBy', 'Un-group by {0}', [col.headerName]), action: () => this.uiUngroup(col.colId) } : null;
      case 'resetColumns': return { name: t('resetColumns', 'Reset columns'), action: () => this.resetColumnState() };
      case 'expandAll': return { name: t('expandAll', 'Expand all'), action: () => this.expandAll() };
      case 'contractAll': return { name: t('collapseAll', 'Collapse all'), action: () => this.collapseAll() };
      case 'columnChooser': return { name: t('chooseColumns', 'Choose columns'), icon: 'columns', action: later(() => this.showColumnChooser({ column: col })) };
      case 'editColumnName': return col ? { name: t('renameColumn', 'Rename column…'), icon: 'edit', action: later(() => this.startHeaderEdit(col)) } : null;
      case 'calculatedColumn': return { name: t('addCalculatedColumnEllipsis', 'Add calculated column…'), icon: 'sparkle', action: later(() => this.showCalculatedColumnEditor(undefined, ctx.anchor ?? undefined)) };
      case 'editCalculatedColumn': return col && (col.colDef.calculated || col.colDef.calculatedExpression != null) ? { name: col.colDef.calculatedColumnReadOnly ? t('viewCalculatedColumnEllipsis', 'View calculated column…') : t('editFormula', 'Edit formula…'), icon: 'edit', action: later(() => this.showCalculatedColumnEditor(col.colId, ctx.anchor ?? undefined)) } : null;
      case 'removeCalculatedColumn': return col && (col.colDef.calculated || col.colDef.calculatedExpression != null) ? { name: t('removeColumn', 'Remove column'), icon: 'trash', disabled: !!col.colDef.calculatedColumnReadOnly, action: () => this.removeCalculatedColumn(col.colId) } : null;
      case 'copy': return { name: t('copy', 'Copy'), icon: 'copy', shortcut: 'Ctrl+C', action: () => void this.copyToClipboard() };
      case 'copyWithHeaders': return { name: t('copyWithHeaders', 'Copy with headers'), icon: 'table', action: () => void this.copySelectedRangeToClipboard({ includeHeaders: true }) };
      case 'copyWithGroupHeaders': return { name: t('copyWithGroupHeaders', 'Copy with group headers'), action: () => void this.copySelectedRangeToClipboard({ includeHeaders: true, includeGroupHeaders: true }) };
      case 'cut': return this.options.suppressCutToClipboard ? null : { name: t('cut', 'Cut'), icon: 'cut', shortcut: 'Ctrl+X', action: () => void this.cutToClipboard() };
      case 'paste': return this.options.suppressClipboardPaste ? null : { name: t('paste', 'Paste'), icon: 'paste', shortcut: 'Ctrl+V', action: () => void this.pasteFromClipboard() };
      case 'csvExport': return this.options.suppressCsvExport ? null : { name: 'CSV (.csv)', action: () => this.exportDataAsCsv() };
      case 'excelExport': return this.options.suppressExcelExport || typeof (this as unknown as { exportDataAsExcel?: unknown }).exportDataAsExcel !== 'function' ? null : { name: t('excelXlsx', 'Excel (.xlsx)'), action: () => (this as unknown as { exportDataAsExcel(): void }).exportDataAsExcel() };
      case 'pdfExport': return this.options.suppressPdfExport || typeof (this as unknown as { exportDataAsPdf?: unknown }).exportDataAsPdf !== 'function' ? null : { name: t('pdfFile', 'PDF (.pdf)'), action: () => (this as unknown as { exportDataAsPdf(): void }).exportDataAsPdf() };
      case 'export': {
        const sub = ['csvExport', 'excelExport', 'pdfExport'].map((k) => this.menuItemByName(k, ctx)).filter(Boolean) as MenuItemDef[];
        sub.push(
          { name: 'JSON (.json)', action: () => downloadText('aurum-grid-export.json', this.getDataAsJson(), 'application/json') },
          { name: 'XML (.xml)', action: () => downloadText('aurum-grid-export.xml', this.getDataAsXml(), 'application/xml') },
        );
        return { name: t('export', 'Export'), key: 'export', icon: 'download', subMenu: sub };
      }
      case 'pinRowSubMenu': {
        if (!node || !this.canPinRow(node)) return null;
        const sub = ['pinTop', 'pinBottom', 'unpinRow'].map((k) => this.menuItemByName(k, ctx)).filter(Boolean) as MenuItemDef[];
        return sub.length ? { name: t('pinRow', 'Pin row'), icon: 'pin', subMenu: sub } : null;
      }
      case 'pinTop': return node && this.canPinRow(node) && this.isRowPinned(node) !== 'top' && this.options.enableRowPinning !== 'bottom' ? { name: t('pinRowTop', 'Pin row to top'), icon: 'pin', action: () => this.setRowPinned(node, 'top') } : null;
      case 'pinBottom': return node && this.canPinRow(node) && this.isRowPinned(node) !== 'bottom' && this.options.enableRowPinning !== 'top' ? { name: t('pinRowBottom', 'Pin row to bottom'), icon: 'pin', action: () => this.setRowPinned(node, 'bottom') } : null;
      case 'unpinRow': return node && this.isRowPinned(node) ? { name: t('unpinRow', 'Unpin row'), action: () => this.setRowPinned(node, null) } : null;
      case 'note': {
        if (!(this.options.cellNotes || this.options.notesDataSource) || !node || !col || node.data === undefined || node.group || col.isRowNumber || node.rowPinned) return null;
        if (this.flagFor(col.colDef.suppressNoteActions, { value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this })) return null;
        const note = this.getCellNote(node.id, col.colId);
        const ro = (typeof this.options.cellNotes === 'object' && this.options.cellNotes.readOnly) || !!note?.readOnly;
        if (ro) return null;
        return { name: note ? t('editNoteEllipsis', 'Edit note…') : t('addNoteEllipsis', 'Add note…'), icon: 'edit', action: later(() => this.showCellNoteEditor(node, col.colId)) };
      }
      case 'deleteNote': {
        // Aurum Grid: next to 'note' when the cell has a note
        const n = this.menuItemByName('note', ctx);
        return n && node && col && this.getCellNote(node.id, col.colId) ? { name: t('deleteNote', 'Delete note'), icon: 'trash', action: () => this.setCellNote(node, col.colId, null) } : null;
      }
      default: {
        // modules (charts: chartRange / pivotChart) answer for their own names
        for (const hook of this.hooks.menuItemByName) {
          const item = hook(name, ctx as never);
          if (item) return item;
        }
        return null;
      }
    }
  }

  /** Names and MenuItemDefs → MenuItemDefs (unknown names and empty runs of separators are dropped). */
  resolveMenuItems(list: Array<string | MenuItemDef>, ctx: { col?: Column<T> | null; node?: RowNode<T> | null; anchor?: HTMLElement | null }): MenuItemDef[] {
    const out: MenuItemDef[] = [];
    for (const it of list) {
      const item = typeof it === 'string' ? this.menuItemByName(it, ctx) : it.subMenu ? { ...it, subMenu: this.resolveMenuItems(it.subMenu as Array<string | MenuItemDef>, ctx) } : it;
      if (!item) continue;
      if (item.separator && (!out.length || out[out.length - 1].separator)) continue;
      out.push(item);
    }
    while (out.length && out[out.length - 1].separator) out.pop();
    return out;
  }

  private applySort(col: Column<T>, dir: 'asc' | 'desc', type: 'default' | 'absolute'): void {
    col.sortType = type;
    this.setSortModel([{ colId: col.colId, sort: dir }]);
  }

  /** The items of a column's menu: colDef.mainMenuItems / columnMenuItems, getMainMenuItems / getColumnMenuItems, or the defaults. */
  private columnMenuList(col: Column<T>): MenuItemDef[] {
    const defaults = this.defaultColumnMenuNames(col);
    const p = { column: col, defaultItems: defaults, api: this, context: this.options.context };
    const fromDef = col.colDef.mainMenuItems ?? col.colDef.columnMenuItems;
    let list: Array<string | MenuItemDef> = defaults;
    if (fromDef) list = typeof fromDef === 'function' ? fromDef(p) : fromDef;
    else if (this.options.getMainMenuItems) list = this.options.getMainMenuItems(p);
    else if (this.options.getColumnMenuItems) list = this.options.getColumnMenuItems(p);
    const items = this.resolveMenuItems(list, { col });
    if (!fromDef && !this.options.getMainMenuItems && !this.options.getColumnMenuItems) {
      if (this.options.columnSelection && !col.isAutoGroup) {
        const sel = this.selectedColumns.has(col.colId);
        items.push({ name: sel ? this.t('deselectColumn', 'Deselect column') : this.t('selectColumn', 'Select column'), shortcut: 'Ctrl+Space', action: () => this.setColumnsSelected([col.colId], !sel, !sel) });
      }
      if (!col.isAutoGroup && !col.colDef.lockVisible) items.push({ name: this.t('hideColumn', 'Hide column'), action: () => this.setColumnsVisible([col.colId], false) });
      for (const provider of this.hooks.columnMenuItems) items.push(...provider(col));
    }
    return items;
  }

  /** A column group's menu (right-click on a group header): colGroupDef.mainMenuItems / columnMenuItems, getMainMenuItems, or the defaults. */
  private columnGroupMenuList(grp: ColumnGroup<T>): MenuItemDef[] {
    const gdef = (grp.getColGroupDef() ?? {}) as ColGroupDef<T>;
    const defaults = ['pinSubMenu', 'separator', 'autoSizeThis', 'autoSizeAll', 'separator', 'columnChooser', 'resetColumns'];
    const p = { column: null, columnGroup: grp, defaultItems: defaults, api: this, context: this.options.context };
    const fromDef = gdef.mainMenuItems ?? gdef.columnMenuItems;
    let list: Array<string | MenuItemDef> = defaults;
    if (fromDef) list = typeof fromDef === 'function' ? fromDef(p) : fromDef;
    else if (this.options.getMainMenuItems) list = this.options.getMainMenuItems(p as never);
    else if (this.options.getColumnMenuItems) list = this.options.getColumnMenuItems(p as never);
    const ids = () => grp.getLeafColumns().map((c) => c.colId);
    const locked = grp.getLeafColumns().some((c) => c.colDef.lockPinned);
    const t = this.t.bind(this);
    const pin = (side: 'left' | 'right' | null) => () => this.setColumnsPinned(ids(), side);
    const pinnedAs = (side: 'left' | 'right' | null) => grp.getLeafColumns().every((c) => (c.pinned ?? null) === side);
    const byName = (name: string): string | MenuItemDef | null => {
      switch (name) {
        case 'pinLeft': return { name: t('pinLeft', 'Pin left'), checked: pinnedAs('left'), disabled: locked, action: pin('left') };
        case 'pinRight': return { name: t('pinRight', 'Pin right'), checked: pinnedAs('right'), disabled: locked, action: pin('right') };
        case 'clearPinned': return { name: t('noPin', 'No pin'), checked: pinnedAs(null), disabled: locked, action: pin(null) };
        case 'pinSubMenu': return { name: t('pinColumn', 'Pin column'), icon: 'pin', disabled: locked, subMenu: [byName('pinLeft') as MenuItemDef, byName('pinRight') as MenuItemDef, byName('clearPinned') as MenuItemDef] };
        case 'autoSizeThis': return { name: t('autosizeThisColumn', 'Autosize this column'), icon: 'expand', action: () => this.autoSizeColumns(ids()) };
        default: return name;
      }
    };
    const mapped = list.map((it) => (typeof it === 'string' ? byName(it) : it)).filter((x): x is string | MenuItemDef => x != null);
    return this.resolveMenuItems(mapped, { col: null });
  }

  /** Open a column group's menu at its header. */
  private openColumnGroupMenu(grp: ColumnGroup<T>, at: HTMLElement | { x: number; y: number }): void {
    const items = this.columnGroupMenuList(grp);
    if (!items.length) return;
    const label = this.t('columnMenu', 'Column menu');
    const handle = this.popups.show(at, buildMenu(items, () => this.popups.close(), label), { label, restoreFocus: this.eViewport, role: 'presentation' });
    this.postPopup('columnMenu', handle.el, { eventSource: at instanceof HTMLElement ? at : null });
  }

  openColumnMenu(col: Column<T>, anchorEl?: HTMLElement): void {
    const anchor = anchorEl ?? this.eHeader.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${cssEscape(col.colId)}"]`) ?? this.eHeader;
    const t = this.t.bind(this);
    const close = () => this.popups.close();
    const label = t('columnMenuFor', '{0} column menu', [col.headerName]);
    let content: HTMLElement;
    if (this.options.columnMenu === 'legacy') {
      // the tabbed column menu: colDef.menuTabs picks the tabs ('generalMenuTab', 'filterMenuTab', 'columnsMenuTab')
      const tabs = (col.colDef.menuTabs ?? ['generalMenuTab', 'filterMenuTab', 'columnsMenuTab']).filter((k) => k !== 'filterMenuTab' || filterKindFor(col));
      const body = h('div', { class: 'agr-menu-tab-body' });
      const strip = h('div', { class: 'agr-menu-tabs', role: 'tablist' });
      const show = (k: string) => {
        strip.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === k)));
        if (k === 'generalMenuTab') body.replaceChildren(buildMenu(this.columnMenuList(col), close, label));
        else if (k === 'filterMenuTab') body.replaceChildren(buildFilterPanel(this, col, { onDone: close }));
        else body.replaceChildren(this.columnChooserList(col.colDef.columnChooserParams));
      };
      for (const k of tabs) {
        const b = h('button', { type: 'button', role: 'tab', class: 'agr-menu-tab', 'data-tab': k, 'aria-label': k === 'generalMenuTab' ? t('generalTab', 'General') : k === 'filterMenuTab' ? t('filterTab', 'Filter') : t('columnsTab', 'Columns') }, [icon(k === 'generalMenuTab' ? 'menu' : k === 'filterMenuTab' ? 'filter' : 'columns', 14)]);
        b.addEventListener('click', () => show(k));
        strip.append(b);
      }
      content = h('div', { class: 'agr-column-menu agr-column-menu-legacy' }, [strip, body]);
      if (tabs.length) show(tabs[0]);
    } else {
      content = h('div', { class: 'agr-column-menu' }, [h('div', { class: 'agr-popup-title', text: col.headerName }), buildMenu(this.columnMenuList(col), close, label)]);
    }
    this.menuColId = col.colId;
    this.dispatch('columnMenuVisibleChanged', { visible: true, switchingTab: false, key: 'columnMenu', column: col } as Partial<GridEvent<T>>);
    const handle = this.popups.show(anchor, content, {
      label, restoreFocus: this.eViewport,
      onClose: () => {
        this.menuColId = null;
        this.dispatch('columnMenuVisibleChanged', { visible: false, switchingTab: false, key: 'columnMenu', column: col } as Partial<GridEvent<T>>);
      },
    });
    this.postPopup('columnMenu', handle.el, { column: col, eventSource: anchor });
  }

  /** gridOptions.postProcessPopup after a popup is placed. */
  private postPopup(type: string, ePopup: HTMLElement, extra: { column?: Column<T> | null; rowNode?: RowNode<T> | null; eventSource?: HTMLElement | null; mouseEvent?: MouseEvent | null } = {}): void {
    try {
      this.options.postProcessPopup?.({ type, ePopup, api: this, ...extra });
    } catch (err) {
      console.error('Aurum Grid: postProcessPopup threw', err);
    }
  }

  /* ---- column chooser (AG Grid showColumnChooser) ---- */

  private columnChooserList(params: ColDef<T>['columnChooserParams'] = {}): HTMLElement {
    const p = params ?? {};
    const wrap = h('div', { class: 'agr-column-chooser' });
    const cols = () => this.columns.filter((c) => !c.colDef.suppressColumnsToolPanel);
    const list = h('div', { class: 'agr-chooser-list', role: 'list' });
    let q = '';
    const render = () => {
      list.replaceChildren(...cols().filter((c) => c.headerName.toLowerCase().includes(q)).map((c) => {
        const cb = h('input', { type: 'checkbox', checked: c.visible, disabled: !!c.colDef.lockVisible, 'aria-label': this.t('showColumn', 'Show {0}', [c.headerName]) });
        cb.addEventListener('change', () => this.setColumnsVisible([c.colId], cb.checked));
        return h('label', { class: 'agr-chooser-item', role: 'listitem' }, [cb, h('span', { text: c.headerName })]);
      }));
    };
    if (!p.suppressColumnSelectAll) {
      const all = h('input', { type: 'checkbox', 'aria-label': this.t('selectAllColumns', 'Select all columns') });
      const sync = () => {
        const cs = cols().filter((c) => !c.colDef.lockVisible);
        all.checked = cs.every((c) => c.visible);
        all.indeterminate = !all.checked && cs.some((c) => c.visible);
      };
      sync();
      all.addEventListener('change', () => {
        this.setColumnsVisible(cols().filter((c) => !c.colDef.lockVisible).map((c) => c.colId), all.checked);
        render();
      });
      wrap.append(h('label', { class: 'agr-chooser-all' }, [all, h('span', { text: this.t('selectAll', 'Select all') })]));
    }
    if (!p.suppressColumnFilter) {
      const search = h('input', { type: 'search', class: 'agr-input', placeholder: this.t('searchColumnsEllipsis', 'Search columns…'), 'aria-label': this.t('searchColumns', 'Search columns') });
      search.addEventListener('input', () => {
        q = search.value.toLowerCase();
        render();
      });
      wrap.append(search);
    }
    render();
    wrap.append(list);
    return wrap;
  }

  /** Open the column chooser: tick columns to show or hide them. */
  showColumnChooser(params: { column?: Column<T> | null; columnChooserParams?: ColDef<T>['columnChooserParams'] } = {}): void {
    const content = h('div', { class: 'agr-column-chooser-popup' }, [
      h('div', { class: 'agr-popup-title', text: this.t('chooseColumns', 'Choose columns') }),
      this.columnChooserList(params.columnChooserParams ?? params.column?.colDef.columnChooserParams),
    ]);
    const anchor = params.column ? this.eHeader.querySelector<HTMLElement>(`.agr-header-cell[data-col-id="${cssEscape(params.column.colId)}"]`) ?? this.eHeader : this.eHeader;
    const handle = this.popups.show(anchor, content, { label: this.t('chooseColumns', 'Choose columns'), restoreFocus: this.eViewport, className: 'agr-chooser-popup' });
    this.chooserOpen = true;
    const prev = handle.close;
    handle.close = () => {
      this.chooserOpen = false;
      prev();
    };
    this.postPopup('columnChooser', handle.el, { column: params.column ?? null });
  }

  private chooserOpen = false;

  hideColumnChooser(): void {
    if (this.chooserOpen) this.popups.close();
  }

  /** Open the context menu from code (at a row / column, or at a mouse position). */
  showContextMenu(params: { rowNode?: RowNode<T> | null; column?: Column<T> | string | null; value?: unknown; x?: number; y?: number; mouseEvent?: MouseEvent; touchEvent?: TouchEvent } = {}): void {
    const col = typeof params.column === 'string' ? this.getColumn(params.column) ?? null : params.column ?? null;
    const node = params.rowNode ?? null;
    const items = this.contextMenuItems(node, col);
    if (!items.length) return;
    let at: { x: number; y: number };
    if (params.mouseEvent) at = { x: params.mouseEvent.clientX, y: params.mouseEvent.clientY };
    else if (params.x != null && params.y != null) at = { x: params.x, y: params.y };
    else {
      const cell = node && col ? this.renderedRows.get(node.id)?.cells.get(col.colId) : null;
      const r = (cell ?? this.eViewport).getBoundingClientRect();
      at = { x: r.left + 8, y: r.top + r.height / 2 };
    }
    const handle = this.popups.show(at, buildMenu(items, () => this.popups.close(), this.t('cellActions', 'Cell actions')), {
      label: this.t('contextMenu', 'Context menu'), role: 'presentation', restoreFocus: this.eViewport, className: 'agr-context-popup',
      onClose: () => this.dispatch('contextMenuVisibleChanged', { visible: false, source: 'api' } as Partial<GridEvent<T>>),
    });
    this.dispatch('contextMenuVisibleChanged', { visible: true, source: 'api' } as Partial<GridEvent<T>>);
    this.postPopup('contextMenu', handle.el, { column: col, rowNode: node, mouseEvent: params.mouseEvent ?? null });
  }

  /** Excel-style filter popup for one column (search, select all, value checkboxes, optional rules). */
  openFilterPopup(colOrId: Column<T> | string, anchor?: HTMLElement): void {
    const col = typeof colOrId === 'string' ? this.getColumn(colOrId) : colOrId;
    if (!col || !filterKindFor(col)) return;
    const at = anchor ?? (this.eHeader.querySelector(`.agr-header-cell[data-col-id="${cssEscape(col.colId)}"]`) as HTMLElement | null) ?? this.eRoot;
    const close = () => this.popups.close();
    const fp = col.colDef.filterParams;
    const readOnly = !!fp?.readOnly;
    const buttons = readOnly ? [] : fp?.buttons ?? [];
    const staged = buttons.includes('apply');
    // with an Apply button, changes wait in pendingFilters until Apply (AG Grid filterParams.buttons)
    const host: FilterHost = staged
      ? {
          getColumnFilterModel: (id) => (this.pendingFilters.has(id) ? this.pendingFilters.get(id) ?? undefined : this.getColumnFilterModel(id)),
          setColumnFilterModel: (id, m) => {
            this.pendingFilters.set(id, m);
          },
          getDistinctValues: (c) => this.getDistinctValues(c as Column<T>),
          t: (k, d, v) => this.t(k, d, v),
          customFilterGui: (c) => this.customFilterGui(c as Column<T>),
        }
      : this;
    const panelSlot = h('div', { class: 'agr-filter-panel-slot' });
    const buildPanel = () => {
      const panel = buildFilterPanel(host, col, buttons.length || readOnly ? { noActions: true } : { onDone: close });
      if (readOnly) {
        panel.classList.add('agr-filter-readonly');
        for (const el of panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button')) el.disabled = true;
      }
      panelSlot.replaceChildren(panel);
    };
    buildPanel();
    const labels: Record<FilterAction, string> = {
      apply: this.t('applyFilter', 'Apply'),
      clear: this.t('clearFilter', 'Clear'),
      reset: this.t('resetFilter', 'Reset'),
      cancel: this.t('cancelFilter', 'Cancel'),
    };
    const actionRow = buttons.length
      ? h('div', { class: 'agr-filter-actions agr-filter-buttons' }, buttons.map((a) => {
          const b = h('button', { type: 'button', class: a === 'apply' ? 'agr-btn' : 'agr-btn agr-btn-ghost', 'data-action': a, text: labels[a] });
          b.addEventListener('click', () => {
            this.doFilterAction({ colId: col.colId, action: a });
            if (fp?.closeOnApply && (a === 'apply' || a === 'cancel' || (a === 'reset' && staged))) close();
          });
          return b;
        }))
      : null;
    const content = h('div', { class: 'agr-filter-popup' }, [
      h('div', { class: 'agr-popup-title' }, [icon('filter', 13), h('span', { text: this.t('filterTitle', 'Filter · {0}', [col.headerName]) })]),
      panelSlot,
      ...(actionRow ? [actionRow] : []),
    ]);
    this.filterPanelRefresh = buildPanel;
    this.popups.show(at, content, {
      label: this.t('filterColumn', 'Filter {0}', [col.headerName]),
      restoreFocus: this.eViewport,
      onClose: () => {
        if (this.filterPanelRefresh === buildPanel) this.filterPanelRefresh = null;
        // closing without Apply discards the staged change, as AG Grid does
        this.pendingFilters.delete(col.colId);
      },
    });
    this.dispatch('filterOpened', { column: col, source: 'COLUMN_MENU', eGui: content } as Partial<GridEvent<T>>);
    // filterUiChanged / filterModified: the user changed something in the filter (before or as it applies)
    const uiChanged = () => {
      this.dispatch('filterUiChanged', { column: col } as Partial<GridEvent<T>>);
      this.dispatch('filterModified', { column: col } as Partial<GridEvent<T>>);
    };
    content.addEventListener('input', uiChanged);
    content.addEventListener('change', uiChanged);
    (content.querySelector('input[type="search"], .agr-filter-custom input, .agr-filter-rules select') as HTMLInputElement | null)?.focus();
  }

  renderGroupPanel(): void {
    // rowGroupPanelShow: 'always', or 'onlyWhenGrouping' (shown while rows are grouped)
    const mode = this.options.rowGroupPanelShow;
    const show = !this.options.treeData && (mode === 'always' || (mode === 'onlyWhenGrouping' && this.getRowGroupColumns().length > 0));
    this.eGroupPanel.hidden = !show;
    if (!show) return;
    const groups = this.getRowGroupColumns();
    const kids: Node[] = [icon('group', 14)];
    if (!groups.length) kids.push(h('span', { class: 'agr-muted', text: this.t('dragHereToGroup', 'Drag column headers here to group rows') }));
    const locked = this.lockedGroupCount();
    groups.forEach((c, i) => {
      const isLocked = i < locked;
      const remove = h('button', { type: 'button', class: 'agr-chip-remove', 'aria-label': this.t('removeGroupingBy', 'Remove grouping by {0}', [c.headerName]) }, [icon('close', 11)]);
      remove.addEventListener('click', (e) => {
        e.stopPropagation();
        this.uiUngroup(c.colId);
      });
      if (i > 0) kids.push(h('span', { class: 'agr-chip-sep', 'aria-hidden': 'true', text: '›' }));
      const parts: Node[] = [h('span', { text: c.headerName })];
      // the chip sorts the groups by that column (rowGroupPanelSuppressSort turns it off)
      if (!this.options.rowGroupPanelSuppressSort && c.sortable) {
        if (c.sort) parts.push(h('span', { class: 'agr-chip-sort', 'aria-hidden': 'true' }, [icon(c.sort, 11)]));
      }
      if (!isLocked) parts.push(remove);
      const chip = h('span', { class: `agr-chip${!this.options.rowGroupPanelSuppressSort && c.sortable ? ' agr-chip-sortable' : ''}${isLocked ? ' agr-chip-locked' : ''}`, draggable: isLocked ? 'false' : 'true', 'data-col-id': c.colId }, parts);
      if (!this.options.rowGroupPanelSuppressSort && c.sortable) chip.addEventListener('click', () => this.cycleSort(c, false));
      // drag a chip onto another to change the grouping order
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/x-agr-group-index', String(i));
        e.stopPropagation();
      });
      chip.addEventListener('dragover', (e) => {
        if (e.dataTransfer?.types.includes('text/x-agr-group-index')) e.preventDefault();
      });
      chip.addEventListener('drop', (e) => {
        const from = e.dataTransfer?.getData('text/x-agr-group-index');
        if (from == null || from === '') return;
        e.preventDefault();
        e.stopPropagation();
        // locked group columns keep their places at the front
        if (Number(from) < locked) return;
        this.moveRowGroupColumn(Number(from), Math.max(i, locked));
      });
      kids.push(chip);
    });
    this.eGroupPanel.replaceChildren(...kids);
  }

  private wireDom(): void {
    const vp = this.eViewport;
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement | Document, type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      el.addEventListener(type, fn as EventListener);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener));
    };
    // grid inputs: browser autocomplete off unless enableInputAutoComplete (inputs with their own suggestions stay off);
    // popups may sit outside the grid (popupParent), so the document is watched for inputs the grid owns
    const autoComplete = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (!(el instanceof HTMLInputElement) || !(this.eRoot.contains(el) || this.popupLayer?.contains(el) || el.closest('.agr-popup'))) return;
      if (el.getAttribute('role') === 'combobox' || el.classList.contains('agr-rs-search')) return;
      el.setAttribute('autocomplete', this.options.enableInputAutoComplete ? 'on' : 'off');
    };
    this.getGridDocument().addEventListener('focusin', autoComplete, true);
    this.disposers.push(() => this.getGridDocument().removeEventListener('focusin', autoComplete, true));
    // suppressScrollWhenPopupsAreOpen: no wheel scrolling while a menu or popup is open
    vp.addEventListener('wheel', (e) => {
      if (this.options.suppressScrollWhenPopupsAreOpen && this.popups.isOpen()) e.preventDefault();
    }, { passive: false });
    // suppressMiddleClickScrolls: a middle click doesn't start the browser's auto-scroll
    on(this.eBody, 'mousedown', (e) => {
      if (this.options.suppressMiddleClickScrolls && (e as MouseEvent).button === 1) e.preventDefault();
    });
    on(vp, 'scroll', () => {
      this.onScroll();
      this.alignScroll();
    });
    // tooltips: only when a column asks for them (or the whenTruncated mode is on)
    const wantsTips = () => this.options.tooltipShowMode === 'whenTruncated' || this.columns.some((c) => c.colDef.tooltipField || c.colDef.tooltipValueGetter || c.colDef.tooltipComponent || c.colDef.tooltipComponentSelector || (c.colDef.tooltip != null && c.colDef.tooltip !== false)) || this.notesOn();
    on(this.eBody, 'mousemove', (e) => {
      // tooltipMouseTrack: the tooltip follows the pointer
      if (!this.options.tooltipMouseTrack || !this.tooltipEl) return;
      const p = clampToViewport(e.clientX + 12, e.clientY + 16, this.tooltipEl.offsetWidth || 160, this.tooltipEl.offsetHeight || 28);
      this.tooltipEl.style.left = `${Math.round(p.x)}px`;
      this.tooltipEl.style.top = `${Math.round(p.y)}px`;
    });
    on(this.eBody, 'mouseover', (e) => {
      if (!wantsTips() || this.options.tooltipTrigger === 'focus') return;
      const cell = (e.target as HTMLElement).closest<HTMLElement>('.agr-cell');
      const from = (e.relatedTarget as HTMLElement | null)?.closest?.('.agr-cell');
      if (cell && cell !== from) this.scheduleTooltip(cell);
    });
    on(this.eBody, 'mouseout', (e) => {
      const to = (e.relatedTarget as HTMLElement | null)?.closest?.('.agr-cell');
      const from = (e.target as HTMLElement).closest('.agr-cell');
      if (from && to !== from) this.scheduleTooltip(null);
    });
    on(vp, 'scroll', () => this.scheduleTooltip(null));
    on(vp, 'keydown', (e) => { if (e.key === 'Escape') this.scheduleTooltip(null); });
    on(vp, 'focusout', () => this.scheduleTooltip(null));
    this.addEventListener('cellFocused', () => {
      if (!wantsTips() || !this.focused || this.focused.rowIndex < 0 || this.options.tooltipTrigger === 'hover') return;
      const node = this.getDisplayedRowAtIndex(this.focused.rowIndex);
      const cell = node ? this.renderedRows.get(node.id)?.cells.get(this.focused.colId) : null;
      this.scheduleTooltip(cell ?? null);
    });
    on(vp, 'keydown', (e) => this.onKeyDown(e));
    on(vp, 'focus', (e) => {
      // focusGridInnerElement: tabbing into the grid from outside — you may put the focus somewhere else
      const from = (e as FocusEvent).relatedTarget as Node | null;
      if (this.options.focusGridInnerElement && (!from || !this.eRoot.contains(from))) {
        const backwards = !!from && !!(from.compareDocumentPosition(vp) & Node.DOCUMENT_POSITION_PRECEDING);
        try {
          if (this.options.focusGridInnerElement({ backwards, api: this as GridApi<T>, context: this.options.context })) return;
        } catch (err) {
          console.error('Aurum Grid: focusGridInnerElement threw', err);
        }
      }
      if (!this.focused) {
        const first = this.displayedCols.find((c) => !c.colDef.suppressNavigable) ?? this.displayedCols[0];
        if (first && this.getDisplayedRowCount() && !this.options.suppressCellFocus) this.setFocusedCell(0, first.colId, false);
        else if (first && !this.options.suppressHeaderFocus) this.setFocusedCell(-1, first.colId, false);
        else this.paintFocus(null);
      } else this.paintFocus(null);
    });
    // Safari and Firefox only fire 'copy' / 'cut' when something is selected. A focused cell is not a text
    // selection, so give them a tiny hidden one; the browser then fires the event and the handler below copies.
    on(vp, 'keydown', (e) => {
      const ke = e as KeyboardEvent;
      if (this.editing || ke.altKey || !(ke.ctrlKey || ke.metaKey)) return;
      const k = ke.key.toLowerCase();
      if (k !== 'c' && k !== 'x') return;
      const sel = globalThis.getSelection?.();
      if (!sel || (!sel.isCollapsed && sel.toString())) return; // the user's own text selection wins
      const sink = h('span', { class: 'agr-copy-sink', 'aria-hidden': 'true', text: '\u00a0' });
      vp.append(sink);
      const range = document.createRange();
      range.selectNodeContents(sink);
      sel.removeAllRanges();
      sel.addRange(range);
      setTimeout(() => {
        sink.remove();
        sel.removeAllRanges(); // there was no user selection before, so leave none behind
      }, 0);
    });
    on(vp, 'copy', (e) => {
      if (this.editing) return;
      // enableCellTextSelection: the user's own text selection wins over the focused cell
      const s = globalThis.getSelection?.();
      const inSink = !!s?.anchorNode && !!(s.anchorNode instanceof Element ? s.anchorNode : s.anchorNode.parentElement)?.closest('.agr-copy-sink');
      const native = this.options.enableCellTextSelection && !inSink ? (s?.toString() ?? '') : '';
      const raw = native || this.copyText(!!this.options.copyHeadersToClipboard);
      if (!raw) return;
      const text = this.guardCopy(raw, 'keyboard');
      e.preventDefault();
      if (text == null) {
        e.clipboardData?.setData('text/plain', '');
        return;
      }
      if (this.options.sendToClipboard) void this.sendClipboard(text);
      else e.clipboardData?.setData('text/plain', text);
      this.announce(this.t('copied', 'Copied'));
    });
    on(vp, 'cut', (e) => {
      if (this.editing || this.options.suppressCutToClipboard || this.options.suppressClipboardPaste) return;
      const raw = this.copyText(false);
      if (!raw) return;
      const text = this.guardCopy(raw, 'keyboard');
      e.preventDefault();
      if (text == null) return;
      this.dispatch('cutStart', { source: 'ui' } as Partial<GridEvent<T>>);
      if (this.options.sendToClipboard) void this.sendClipboard(text);
      else e.clipboardData?.setData('text/plain', text);
      this.clearCells(this.cutTargets(), 'cut');
      this.dispatch('cutEnd', { source: 'ui' } as Partial<GridEvent<T>>);
    });
    on(vp, 'paste', (e) => {
      if (this.editing || this.options.suppressClipboardPaste) return;
      const text = e.clipboardData?.getData('text/plain');
      if (text) {
        e.preventDefault();
        this.pasteFromText(text);
      }
    });
    const cellFrom = (e: Event) => {
      const cellEl = (e.target as HTMLElement).closest<HTMLElement>('.agr-cell');
      const rowEl = (e.target as HTMLElement).closest<HTMLElement>('.agr-row');
      if (!rowEl) return null;
      const index = Number(rowEl.dataset.rowIndex);
      const node = this.getDisplayedRowAtIndex(index);
      if (!node) return null;
      const colId = cellEl?.dataset.colId ?? null;
      return { index, node, colId, col: colId ? this.getColumn(colId) ?? null : null, cellEl };
    };
    on(this.eBody, 'pointerdown', (e) => {
      const hit = cellFrom(e);
      if (!hit || !hit.colId || e.button !== 0) return;
      if ((e.target as HTMLElement).closest('.agr-cell-editor, .agr-cell-editor-host, .agr-row-popup-trigger')) return;
      if (this.editing && !(this.editing.node === hit.node && this.editing.col.colId === hit.colId)) this.stopEditing(false);
      if (this.rowEdit && this.rowEdit.node !== hit.node && !this.saveRowEdit()) return;
      for (const hook of this.hooks.cellMouseDown) if (hook(e, { rowIndex: hit.index, colId: hit.colId, node: hit.node })) return;
      if (document.activeElement !== vp && !(e.target as HTMLElement).closest('input,select,button,textarea,a')) {
        vp.focus({ preventScroll: true });
      }
      this.setFocusedCell(hit.index, hit.colId, false);
      // rowDragEntireRow: the press may become a row drag once the pointer moves (not with cell selection)
      const o = this.options;
      if (o.rowDragEntireRow && !o.suppressRowDrag && !o.cellSelection && !hit.node.group && !hit.node.detail
        && !(e.target as HTMLElement).closest('input,select,button,textarea,a,.agr-row-drag-handle')) {
        const rowEl = (e.target as HTMLElement).closest<HTMLElement>('.agr-row');
        if (rowEl) this.rowDrag.startFromRow(e as PointerEvent, hit.node, rowEl);
      }
    });
    on(this.eBody, 'mouseover', (e) => {
      const hit = cellFrom(e);
      this.setHoveredNode(hit?.node ?? null, e as MouseEvent);
      if (this.options.columnHoverHighlight) this.setHoveredColumnHighlight(hit?.colId ?? null);
      if (!hit || !hit.colId) return;
      const from = (e.relatedTarget as HTMLElement | null)?.closest?.('.agr-cell');
      if (hit.col && hit.cellEl !== from) this.dispatch('cellMouseOver', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.colId, rowIndex: hit.index, value: this.valueOf(hit.col, hit.node), event: e });
      for (const hook of this.hooks.cellMouseOver) hook(e, { rowIndex: hit.index, colId: hit.colId, node: hit.node });
    });
    on(this.eBody, 'mouseout', (e) => {
      const hit = cellFrom(e);
      if (!this.eBody.contains((e as MouseEvent).relatedTarget as Node | null)) {
        this.setHoveredNode(null, e as MouseEvent);
        if (this.options.columnHoverHighlight) this.setHoveredColumnHighlight(null);
      }
      if (!hit?.col) return;
      const to = (e.relatedTarget as HTMLElement | null)?.closest?.('.agr-cell');
      if (to !== hit.cellEl) this.dispatch('cellMouseOut', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: hit.index, value: this.valueOf(hit.col, hit.node), event: e });
    });
    on(this.eBody, 'mousedown', (e) => {
      const hit = cellFrom(e);
      if (hit?.col) this.dispatch('cellMouseDown', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: hit.index, value: this.valueOf(hit.col, hit.node), event: e });
    });
    on(this.eBody, 'click', (e) => {
      const hit = cellFrom(e);
      if (!hit) return;
      const t = e.target as HTMLElement;
      if (t.closest('.agr-group-toggle')) {
        const n = this.toggleOwner.get(t.closest<HTMLElement>('.agr-group-toggle')!) ?? hit.node;
        this.setRowNodeExpanded(n, !n.expanded);
        return;
      }
      if (t.closest('.agr-row-checkbox')) {
        const cb = t.closest<HTMLInputElement>('.agr-row-checkbox')!;
        if (e.shiftKey && this.selectionAnchor != null) this.handleRowClickSelection(hit.node, hit.index, e, true);
        else {
          this.selectionAnchor = hit.index;
          this.setNodesSelected({ nodes: [hit.node], newValue: cb.checked }, 'checkboxSelected');
        }
        return;
      }
      if (t.closest('.agr-row-drag-handle, .agr-cell-editor, a, button')) return;
      if (hit.col) {
        if (this.options.noteTrigger === 'click' && hit.col && this.notesOn()) {
          const note = this.getCellNote(hit.node.id, hit.col.colId);
          if (note && hit.cellEl) {
            this.showTooltip(hit.cellEl, note.author ? `${note.author}: ${note.text}` : note.text, hit.col, hit.node);
            this.tooltipEl?.classList.add('agr-tooltip-note');
          }
        }
        this.dispatch('cellClicked', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: hit.index, value: this.valueOf(hit.col, hit.node), event: e }, this.options.onCellClicked);
      }
      this.dispatch('rowClicked', { node: hit.node, data: hit.node.data, rowIndex: hit.index, event: e }, this.options.onRowClicked);
      if (!hit.node.detail) this.handleRowClickSelection(hit.node, hit.index, e);
      if ((this.options.singleClickEdit || hit.col?.colDef.singleClickEdit) && !this.options.suppressClickEdit && hit.col && this.isCellEditable(hit.col, hit.node)) {
        this.startEditingCell({ rowIndex: hit.index, colKey: hit.col.colId });
      }
    });
    on(this.eBody, 'dblclick', (e) => {
      const hit = cellFrom(e);
      if (!hit) return;
      if ((e.target as HTMLElement).closest('.agr-row-checkbox, .agr-group-toggle, .agr-row-drag-handle')) return;
      this.dispatch('rowDoubleClicked', { node: hit.node, data: hit.node.data, rowIndex: hit.index, event: e });
      if (!hit.col) return;
      this.dispatch('cellDoubleClicked', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: hit.index, event: e }, this.options.onCellDoubleClicked);
      if (this.isCellEditable(hit.col, hit.node) && !this.options.suppressClickEdit) this.startEditingCell({ rowIndex: hit.index, colKey: hit.col.colId });
      else if (hit.node.group && !this.isCellEditable(hit.col, hit.node)) this.setRowNodeExpanded(hit.node, !hit.node.expanded);
    });
    on(this.eBody, 'contextmenu', (e) => {
      const hit = cellFrom(e);
      if (!hit) return;
      this.dispatch('cellContextMenu', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.colId ?? undefined, rowIndex: hit.index, event: e });
      if (!this.contextMenuAllowed(e)) return;
      const items = this.contextMenuItems(hit.node, hit.col);
      if (!items.length) return;
      e.preventDefault();
      if (hit.colId) this.setFocusedCell(hit.index, hit.colId, false);
      this.popups.show({ x: e.clientX, y: e.clientY }, buildMenu(items, () => this.popups.close(), this.t('cellActions', 'Cell actions')), { label: this.t('contextMenu', 'Context menu'), role: 'presentation', restoreFocus: vp, className: 'agr-context-popup', onClose: () => this.dispatch('contextMenuVisibleChanged', { visible: false, source: 'ui' } as Partial<GridEvent<T>>) });
      this.dispatch('contextMenuVisibleChanged', { visible: true, source: 'ui' } as Partial<GridEvent<T>>);
    });
    // pinned rows: click / double-click events and the context menu (to unpin)
    for (const box of [this.ePinnedTop, this.ePinnedBottom]) {
      on(box, 'click', (e) => {
        const hit = this.pinnedHit(e);
        if (!hit) return;
        if (hit.col) this.dispatch('cellClicked', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: -1, value: this.valueOf(hit.col, hit.node), event: e }, this.options.onCellClicked);
        this.dispatch('rowClicked', { node: hit.node, data: hit.node.data, rowIndex: -1, event: e }, this.options.onRowClicked);
      });
      on(box, 'dblclick', (e) => {
        const hit = this.pinnedHit(e);
        if (hit?.col) this.dispatch('cellDoubleClicked', { node: hit.node, data: hit.node.data, column: hit.col, colId: hit.col.colId, rowIndex: -1, event: e }, this.options.onCellDoubleClicked);
      });
      on(box, 'contextmenu', (e) => {
        const hit = this.pinnedHit(e);
        if (!hit || !this.contextMenuAllowed(e)) return;
        const items = this.contextMenuItems(hit.node, hit.col);
        if (!items.length) return;
        e.preventDefault();
        this.popups.show({ x: e.clientX, y: e.clientY }, buildMenu(items, () => this.popups.close(), this.t('cellActions', 'Cell actions')), { label: this.t('contextMenu', 'Context menu'), role: 'presentation', restoreFocus: vp, className: 'agr-context-popup', onClose: () => this.dispatch('contextMenuVisibleChanged', { visible: false, source: 'ui' } as Partial<GridEvent<T>>) });
      this.dispatch('contextMenuVisibleChanged', { visible: true, source: 'ui' } as Partial<GridEvent<T>>);
      });
    }
    // group panel drop target
    on(this.eGroupPanel, 'dragover', (e) => {
      if (!e.dataTransfer?.types.includes('application/x-agr-col')) return;
      e.preventDefault();
      this.eGroupPanel.classList.add('agr-group-panel-drop');
    });
    on(this.eGroupPanel, 'dragleave', () => this.eGroupPanel.classList.remove('agr-group-panel-drop'));
    on(this.eGroupPanel, 'drop', (e) => {
      this.eGroupPanel.classList.remove('agr-group-panel-drop');
      const id = e.dataTransfer?.getData('application/x-agr-col');
      const col = id ? this.getColumn(id) : undefined;
      if (col && col.colDef.enableRowGroup !== false) {
        e.preventDefault();
        this.uiGroupBy(col.colId);
      }
    });
    if (typeof ResizeObserver === 'function') {
      let last = '';
      this.resizeObserver = new ResizeObserver(() => {
        const sig = `${this.eViewport.clientWidth}x${this.eViewport.clientHeight}`;
        if (sig === last || this.destroyed) return;
        last = sig;
        if (this.options.pagination && this.options.paginationAutoPageSize && this.pageSize() !== this.lastAutoPageSize) this.refreshModel();
        this.layoutAndRender(true);
        this.applyAutoSizeStrategy();
        this.dispatch('gridSizeChanged', { clientWidth: this.eRoot.clientWidth, clientHeight: this.eRoot.clientHeight } as Partial<GridEvent<T>>);
      });
      this.resizeObserver.observe(this.eViewport);
    }
  }

  contextMenuItems(node: RowNode<T> | null, col: Column<T> | null): MenuItemDef[] {
    // AG Grid default context menu, as item names
    const names: string[] = ['copy', 'copyWithHeaders'];
    if (col?.groupPath.length) names.push('copyWithGroupHeaders');
    if (!this.options.suppressCutToClipboard && this.hooks.cutCells.size) names.push('cut');
    names.push('paste', 'separator', 'export');
    const feature: string[] = [];
    if (node && this.canPinRow(node)) feature.push('separator', 'pinTop', 'pinBottom', 'unpinRow');
    if (node && col && (this.options.cellNotes || this.options.notesDataSource)) feature.push('separator', 'note', 'deleteNote');
    for (const hookName of this.hooks.contextMenuNames) feature.push(...hookName({ node, column: col }));
    const featureItems = this.resolveMenuItems(feature, { col, node });
    names.push(...feature);
    const params: GetContextMenuItemsParams<T> = { node, column: col, value: node && col ? this.valueOf(col, node) : undefined, api: this, defaultItems: names };
    let extra: MenuItemDef[] = [];
    for (const p of this.hooks.contextMenuItems) extra = extra.concat(p(params));
    // colDef.contextMenuItems (per column), then gridOptions.getContextMenuItems, then the defaults
    const fromDef = col?.colDef.contextMenuItems;
    let list: Array<string | MenuItemDef>;
    if (fromDef) list = typeof fromDef === 'function' ? fromDef({ ...params, defaultItems: [...names, ...extra] }) : fromDef;
    else if (this.options.getContextMenuItems) list = this.options.getContextMenuItems({ ...params, defaultItems: [...names, ...extra] });
    else {
      // the context menu comes with features that add to it (Enterprise menu, charts, row pinning, notes); a plain grid has none
      if (!extra.length && !featureItems.some((i) => !i.separator)) return [];
      list = [...names, ...extra];
    }
    return this.resolveMenuItems(list, { col, node });
  }

  /** Render (or recycle) the rows within the visible window. */
  renderRows(force: boolean): void {
    if (this.destroyed) return;
    const count = this.getDisplayedRowCount();
    const buffer = this.options.rowBuffer ?? 6;
    let first = 0;
    let last = count - 1;
    if (!this.options.suppressRowVirtualisation && this.options.domLayout !== 'autoHeight' && this.options.domLayout !== 'print') {
      const top = this.eViewport.scrollTop;
      const vh = this.bodyViewportHeight();
      first = Math.max(0, indexAtOffset(this.offsets, top) - buffer);
      last = Math.min(count - 1, indexAtOffset(this.offsets, top + vh) + buffer);
    }
    // at most 500 rows are drawn at once (suppressMaxRenderedRowRestriction lifts it; print layout draws all)
    if (!this.options.suppressMaxRenderedRowRestriction && this.options.domLayout !== 'print' && last - first + 1 > 500) last = first + 499;
    this.spanCache.clear();
    // Row spanning: a merged cell is drawn by the row it starts in, so render that row too.
    if (this.options.enableCellSpan && count) {
      for (const c of this.displayedCols) {
        if (!c.colDef.spanRows) continue;
        const sp = this.spanOf(c, first);
        if (sp) first = Math.min(first, sp.start);
      }
    }
    this.renderedRange = { first, last };

    // visible columns
    const vw = this.viewportWidth();
    const sl = this.scrollX();
    const colBuffer = 220;
    const anySpan = this.displayedCols.some((c) => c.colDef.colSpan);
    const visCols = this.displayedCols.filter((c) => {
      if (c.pinned || this.options.suppressColumnVirtualisation || anySpan || this.options.domLayout === 'print') return true;
      const x = this.colX.get(c.colId)!;
      return x + c.actualWidth >= sl + this.leftWidth - colBuffer && x <= sl + vw - this.rightWidth + colBuffer;
    });
    const visIds = new Set(visCols.map((c) => c.colId));
    if (!this.firstDataRendered && this.getDisplayedRowCount() > 0) {
      this.firstDataRendered = true;
      queueMicrotask(() => {
        if (this.destroyed) return;
        this.dispatch('firstDataRendered', { firstRow: this.renderedRange.first, lastRow: this.renderedRange.last } as Partial<GridEvent<T>>);
        // enableContentVisibilityAuto: the browser may skip drawing the grid while it is off screen
        if (this.options.enableContentVisibilityAuto) {
          setTimeout(() => {
            if (!this.destroyed) this.eRoot.style.setProperty('content-visibility', 'auto');
          }, this.options.contentVisibilityAutoDelay ?? 1000);
        }
      });
    }
    const colsChanged = visIds.size !== this.visibleColIds.size || [...visIds].some((id) => !this.visibleColIds.has(id));
    this.visibleColIds = visIds;
    if (colsChanged) queueMicrotask(() => !this.destroyed && this.dispatch('virtualColumnsChanged', { afterScroll: true } as Partial<GridEvent<T>>));

    const keep = new Set<string>();
    for (let i = first; i <= last; i++) {
      const node = this.getDisplayedRowAtIndex(i);
      if (!node) continue;
      keep.add(node.id);
      let r = this.renderedRows.get(node.id);
      const isNew = !r;
      if (!r) {
        const el = this.rowPool.pop() ?? h('div', { class: 'agr-row', role: 'row' });
        this.eBody.append(el);
        r = { el, node, index: i, cells: new Map(), fullWidth: false };
        this.renderedRows.set(node.id, r);
      }
      const moved = r.index !== i;
      r.index = i;
      r.node = node;
      this.positionRow(r, i);
      if (isNew || force || moved || colsChanged) this.renderRowContent(r, visCols, isNew || force || moved);
      if (isNew && this.options.processRowPostCreate) {
        try {
          this.options.processRowPostCreate({ eRow: r.el, node, rowIndex: i, api: this as GridApi<T>, context: this.options.context });
        } catch (err) {
          console.error('Aurum Grid: processRowPostCreate threw', err);
        }
      }
    }
    // ensureDomOrder: rows in the DOM in the order they are shown (for screen readers)
    if (this.options.ensureDomOrder) {
      const ordered = [...this.renderedRows.values()].filter((x) => keep.has(x.node.id)).sort((a, b) => a.index - b.index);
      let prev: Element | null = null;
      for (const x of ordered) {
        if (x.el.parentElement !== this.eBody) continue;
        if (prev ? prev.nextElementSibling !== x.el : this.eBody.firstElementChild !== x.el) {
          if (prev) prev.after(x.el);
          else this.eBody.prepend(x.el);
        }
        prev = x.el;
      }
    }
    for (const [id, r] of this.renderedRows) {
      if (keep.has(id)) continue;
      if (r.node.detail && this.options.keepDetailRows && r.cells.get('__detail__')) {
        // keepDetailRows: keep the detail (and its grid) to show again; drop the oldest past keepDetailRowsCount
        const el = r.cells.get('__detail__')!;
        r.cells.delete('__detail__');
        this.keptDetails.set(r.node.detailOf!.id, { el });
        const max = this.options.keepDetailRowsCount ?? 10;
        while (this.keptDetails.size > max) {
          const [oldest, v] = this.keptDetails.entries().next().value as [string, { el: HTMLElement }];
          this.keptDetails.delete(oldest);
          this.destroyDetailElement(v.el, oldest);
        }
      }
      this.destroyRowCells(r);
      r.el.remove();
      r.el.className = 'agr-row';
      r.el.replaceChildren();
      if (this.rowPool.length < 60) this.rowPool.push(r.el);
      this.renderedRows.delete(id);
      this.dispatch('virtualRowRemoved', { node: r.node, data: r.node.data, rowIndex: r.index } as Partial<GridEvent<T>>);
    }
    this.paintFocus(null);
    // autoHeight: measure what was drawn; if a row grew or shrank, lay the rows out again (bounded)
    if (!this.infiniteModel && this.measuringHeights < 3 && this.measureAutoHeights()) {
      this.measuringHeights++;
      try {
        this.computeRowOffsets();
        const totalH = this.offsets[this.offsets.length - 1] ?? 0;
        this.eBody.style.height = `${totalH}px`;
        if (this.options.domLayout === 'autoHeight' || this.options.domLayout === 'print') this.eViewport.style.height = `${this.headerTotalHeight + totalH + 2}px`;
        this.renderRows(false);
      } finally {
        this.measuringHeights--;
      }
      return;
    }
    this.renderStickyRows(force);
    for (const hook of this.hooks.afterRender) hook();
  }

  /* ---- sticky rows: open group rows stay at the top while their rows scroll, totals at the bottom ---- */

  private eStickyTop: HTMLElement | null = null;
  private eStickyBottom: HTMLElement | null = null;
  private stickyCells = new Set<HTMLElement>();
  private stickyKeys = { top: '', bottom: '' };

  /** The rows that stick (AG Grid: group rows unless suppressGroupRowsSticky, totals unless suppressStickyTotalRow). */
  private stickyRows(): { top: RowNode<T>[]; bottom: RowNode<T>[] } {
    const o = this.options;
    const none = { top: [] as RowNode<T>[], bottom: [] as RowNode<T>[] };
    if (this.infiniteModel || o.domLayout === 'autoHeight' || o.domLayout === 'print') return none;
    const grouped = this.getRowGroupColumns().length > 0 || !!o.treeData;
    const count = this.getDisplayedRowCount();
    if (!count) return none;
    const scrollTop = this.eViewport.scrollTop;
    const vh = this.bodyViewportHeight();
    const budget = Math.max(0, Math.min(1, o.stickyRowsMaxViewportRatio ?? 0.5)) * vh;
    const heightOf = (n: RowNode<T>) => this.rowTop((n.rowIndex ?? 0) + 1) - this.rowTop(n.rowIndex ?? 0);
    const top: RowNode<T>[] = [];
    if (grouped && !o.suppressGroupRowsSticky && scrollTop > 0) {
      let used = 0;
      for (let depth = 0; depth < 20; depth++) {
        const y = scrollTop + used;
        const idx = Math.min(this.rowIndexAtY(y), count - 1);
        const at = this.getDisplayedRowAtIndex(idx);
        if (!at) break;
        // the open groups above this row, from the top level down (and the row itself when it is an open group)
        const chain: RowNode<T>[] = [];
        for (let p: RowNode<T> | null = at.footer ? at.sibling?.parent ?? null : at.group && at.expanded && at.childrenAfterFilter.length ? at : at.parent; p; p = p.parent) {
          if (p.rowIndex != null && p.group) chain.unshift(p);
        }
        const g = chain[depth];
        if (!g || g.rowIndex == null || this.rowTop(g.rowIndex) >= y) break;
        const h0 = heightOf(g);
        if (used + h0 > budget) break;
        top.push(g);
        used += h0;
      }
    }
    const bottom: RowNode<T>[] = [];
    const st = o.suppressStickyTotalRow;
    let usedB = 0;
    const viewBottom = scrollTop + vh;
    const stickBottom = (n: RowNode<T> | undefined) => {
      if (!n || n.rowIndex == null) return false;
      if (this.rowTop(n.rowIndex + 1) <= viewBottom - usedB) return false;
      const h0 = heightOf(n);
      if (usedB + h0 > budget) return false;
      bottom.unshift(n);
      usedB += h0;
      return true;
    };
    // the grand total row in the body ('bottom') stays in view while there are rows above it
    if (st !== true && st !== 'grand' && o.grandTotalRow === 'bottom') {
      const last = this.getDisplayedRowAtIndex(count - 1);
      if (last?.grandTotal) stickBottom(last);
    }
    // group total rows stay at the bottom while their group's rows are in view
    if (grouped && st !== true && st !== 'group') {
      const idx = Math.min(this.rowIndexAtY(Math.max(0, viewBottom - usedB - 1)), count - 1);
      const at = this.getDisplayedRowAtIndex(idx);
      const footers = this.footerIndex();
      for (let p: RowNode<T> | null = at ? (at.footer ? at.sibling?.parent ?? null : at.group && at.expanded ? at : at.parent) : null; p; p = p.parent) {
        const fi = footers.get(p.id);
        if (fi == null || fi <= idx) continue;
        if (!stickBottom(this.getDisplayedRowAtIndex(fi))) break;
      }
    }
    return { top, bottom };
  }

  private footerIndexCache: { list: RowNode<T>[]; map: Map<string, number> } | null = null;
  /** group id → the display index of its total row. */
  private footerIndex(): Map<string, number> {
    if (this.footerIndexCache?.list === this.displayed) return this.footerIndexCache.map;
    const map = new Map<string, number>();
    this.displayed.forEach((n, i) => {
      if (n.footer && n.sibling) map.set(n.sibling.id, i);
    });
    this.footerIndexCache = { list: this.displayed, map };
    return map;
  }

  private renderStickyRows(force: boolean): void {
    const { top, bottom } = this.stickyRows();
    const paint = (where: 'top' | 'bottom', nodes: RowNode<T>[]) => {
      let box = where === 'top' ? this.eStickyTop : this.eStickyBottom;
      const key = nodes.map((n) => `${n.id}:${n.expanded}`).join('|');
      if (!nodes.length) {
        if (box) {
          for (const c of box.querySelectorAll<HTMLElement>('.agr-cell')) {
            this.destroyCell(c);
            this.stickyCells.delete(c);
          }
          box.remove();
        }
        if (where === 'top') this.eStickyTop = null;
        else this.eStickyBottom = null;
        this.stickyKeys[where] = '';
        return;
      }
      if (!box) {
        box = h('div', { class: `agr-sticky-rows agr-sticky-${where}`, role: 'presentation' });
        this.eBody.append(box);
        if (where === 'top') this.eStickyTop = box;
        else this.eStickyBottom = box;
      }
      let height = 0;
      for (const n of nodes) height += this.rowTop((n.rowIndex ?? 0) + 1) - this.rowTop(n.rowIndex ?? 0);
      const scrollTop = this.eViewport.scrollTop;
      box.style.top = `${where === 'top' ? scrollTop : scrollTop + this.bodyViewportHeight() - height}px`;
      box.style.height = `${height}px`;
      box.style.width = `${this.totalWidth}px`;
      if (!force && key === this.stickyKeys[where] && box.childElementCount === nodes.length) return;
      this.stickyKeys[where] = key;
      for (const c of box.querySelectorAll<HTMLElement>('.agr-cell')) {
        this.destroyCell(c);
        this.stickyCells.delete(c);
      }
      let y = 0;
      const rows = nodes.map((node) => {
        const i = node.rowIndex ?? 0;
        const rh = this.rowTop(i + 1) - this.rowTop(i);
        const rowEl = h('div', { class: `${this.rowClasses(node, i)} agr-row-sticky`, role: 'row', 'aria-hidden': 'true', 'data-row-index': String(i), 'data-row-id': node.id });
        rowEl.style.transform = `translateY(${y}px)`;
        rowEl.style.height = `${rh}px`;
        rowEl.style.width = `${this.totalWidth}px`;
        y += rh;
        if (this.isFullWidth(node)) {
          // groupDisplayType 'groupRows': the group row spans the grid
          const fake = { showRowGroup: null } as unknown as Column<T>;
          const groupCol = node.field ? this.colById.get(node.field) : undefined;
          const label = groupCol ? this.formattedOf(groupCol, node) : String(node.key ?? '');
          rowEl.append(h('div', { class: 'agr-full-width-inner agr-group-row-inner agr-cell-group', role: 'gridcell' }, this.groupCellContent(node, fake, label)));
          return rowEl;
        }
        for (const col of this.displayedCols) {
          const cell = h('div', { role: 'gridcell' });
          cell.dataset.colId = col.colId;
          this.renderCell(cell, node, col, i);
          cell.removeAttribute('id');
          this.stickyCells.add(cell);
          rowEl.append(cell);
        }
        return rowEl;
      });
      box.replaceChildren(...rows);
    };
    paint('top', top);
    paint('bottom', bottom);
  }

  private positionRow(r: RenderedRow<T>, i: number): void {
    const top = this.offsets[i];
    const height = this.offsets[i + 1] - top;
    // suppressRowTransform: CSS top instead of transform
    if (this.options.suppressRowTransform) r.el.style.top = `${top}px`;
    else r.el.style.transform = `translateY(${top}px)`;
    r.el.style.height = `${height}px`;
    r.el.style.width = `${this.totalWidth}px`;
    r.el.dataset.rowIndex = String(i);
    r.el.dataset.rowId = r.node.id;
    r.el.setAttribute('aria-rowindex', String(i + this.headerRowCount + 1));
  }

  private rowClasses(node: RowNode<T>, i: number): string {
    const cls = ['agr-row', i % 2 ? 'agr-row-odd' : 'agr-row-even'];
    if (node.selected) cls.push('agr-row-selected');
    if (this.rowEdit?.node === node) cls.push('agr-row-editing');
    if (node.group) cls.push('agr-row-group');
    if (node.group && node.data === undefined) cls.push('agr-row-group-only');
    if (node.footer) cls.push('agr-row-group-footer');
    if (node.level) cls.push(`agr-row-level-${Math.min(node.level, 6)}`);
    if (node.stub) cls.push(node.failed ? 'agr-row-failed' : 'agr-row-loading');
    if (node.detail) cls.push('agr-row-detail');
    if (this.userPinned.has(node.id)) cls.push('agr-row-pinned-source');
    if (this.rowDrag.isDragging(node)) cls.push('agr-row-drag-source');
    if (this.dropIndicator.row === node && this.dropIndicator.dropIndicatorPosition !== 'none') cls.push(`agr-row-drop-${this.dropIndicator.dropIndicatorPosition}`);
    if (this.focused?.rowIndex === i) cls.push('agr-row-focus');
    const rc = this.options.rowClass;
    if (rc) cls.push(...(Array.isArray(rc) ? rc : [rc]));
    const extra = this.options.getRowClass?.({ node, data: node.data, rowIndex: i });
    if (extra) cls.push(...(Array.isArray(extra) ? extra : [extra]));
    if (this.options.rowClassRules) {
      for (const [name, fn] of Object.entries(this.options.rowClassRules)) {
        try {
          if (fn({ node, data: node.data })) cls.push(name);
        } catch {
          /* ignore rule errors */
        }
      }
    }
    return cls.join(' ');
  }

  /** rowStyle / getRowStyle on a row element (styles set before are cleared first). */
  private applyRowStyle(el: HTMLElement & { agrStyled?: string[] }, node: RowNode<T>, rowIndex: number): void {
    for (const k of el.agrStyled ?? []) el.style.removeProperty(k);
    const style: Record<string, string | number> = { ...(this.options.rowStyle ?? {}) };
    if (this.options.getRowStyle) {
      try {
        Object.assign(style, this.options.getRowStyle({ node, data: node.data, rowIndex, api: this as GridApi<T>, context: this.options.context }) ?? {});
      } catch (err) {
        console.error('Aurum Grid: getRowStyle threw', err);
      }
    }
    const keys: string[] = [];
    for (const [k, v] of Object.entries(style)) {
      if (v == null) continue;
      const prop = k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      el.style.setProperty(prop, String(v));
      keys.push(prop);
    }
    el.agrStyled = keys;
    // getBusinessKeyForNode: row-business-key attribute (handy for automated tests)
    if (this.options.getBusinessKeyForNode) {
      const key = this.options.getBusinessKeyForNode(node);
      if (key != null && key !== '') el.setAttribute('row-business-key', String(key));
      else el.removeAttribute('row-business-key');
    }
  }

  private renderRowContent(r: RenderedRow<T>, visCols: Column<T>[], full: boolean): void {
    const { node, index } = r;
    r.el.className = this.rowClasses(node, index);
    this.applyRowStyle(r.el, node, index);
    if (node.selected) r.el.setAttribute('aria-selected', 'true');
    else if (this.selMode()) r.el.setAttribute('aria-selected', 'false');
    else r.el.removeAttribute('aria-selected');
    if (node.group && !node.leafGroup) r.el.setAttribute('aria-expanded', String(node.expanded));
    else r.el.removeAttribute('aria-expanded');
    if (this.options.treeData || this.getRowGroupColumns().length) r.el.setAttribute('aria-level', String(node.level + 1));
    else r.el.removeAttribute('aria-level');

    if (!node.detail && this.isFullWidth(node)) {
      if (!r.fullWidth || full) {
        this.destroyRowCells(r);
        r.fullWidth = true;
        const inner = h('div', { class: `agr-full-width-inner${this.options.embedFullWidthRows ? ' agr-detail-embedded' : ''}`, role: 'gridcell', 'aria-colspan': String(this.displayedCols.length) });
        if (this.isGroupRowFullWidth(node)) {
          // groupDisplayType 'groupRows': the group's name, open/close button and count across the row
          const groupCol = node.field ? this.colById.get(node.field) : undefined;
          const label = groupCol ? this.formattedOf(groupCol, node) : String(node.key ?? '');
          inner.classList.add('agr-group-row-inner', 'agr-cell-group');
          const fake = { showRowGroup: null } as unknown as Column<T>;
          // groupRowRenderer (+ groupRowRendererParams): your renderer, or the built-in one with
          // AG Grid's group cell renderer params (suppressCount, innerRenderer, innerRendererParams)
          let gr = this.options.groupRowRenderer as unknown;
          const grp = (this.options.groupRowRendererParams ?? {}) as Record<string, unknown>;
          if (typeof gr === 'string') gr = gr === 'agGroupRowRenderer' || gr === 'agGroupCellRenderer' ? null : this.options.components?.[gr] ?? null;
          const rParams = { ...grp, node, data: node.data, value: node.key, valueFormatted: label, api: this as GridApi<T>, context: this.options.context, eGridCell: inner, column: groupCol };
          if (gr) {
            const comp = createComponent(gr as GridComponent<typeof rParams>, rParams, 'groupRowRenderer');
            inner.append(comp.element);
            this.cellDestroyers.set(inner, () => comp.destroy());
          } else {
            const parts = this.groupCellContent(node, fake, label);
            const kept = grp.suppressCount ? parts.filter((p) => !(p instanceof HTMLElement && p.classList.contains('agr-group-count'))) : parts;
            let inr = grp.innerRenderer as unknown;
            if (typeof inr === 'string') inr = this.options.components?.[inr] ?? null;
            if (inr) {
              const comp = createComponent(inr as GridComponent<typeof rParams>, { ...rParams, ...(grp.innerRendererParams as object | undefined) }, 'innerRenderer');
              const i = kept.findIndex((p) => p instanceof HTMLElement && p.classList.contains('agr-group-label'));
              const wrap = h('span', { class: 'agr-group-label agr-group-inner' }, [comp.element]);
              if (i >= 0) kept[i] = wrap;
              else kept.push(wrap);
              this.cellDestroyers.set(inner, () => comp.destroy());
            }
            inner.append(...kept);
          }
        } else {
          const comp = createComponent(this.options.fullWidthCellRenderer!, {
            ...this.options.fullWidthCellRendererParams, data: node.data, node, rowIndex: index, api: this as GridApi<T>,
          }, 'fullWidthCellRenderer');
          inner.append(comp.element);
          this.cellDestroyers.set(inner, () => comp.destroy());
        }
        r.el.replaceChildren(inner);
        r.el.classList.add('agr-row-full-width');
        r.cells.set('__fullWidth__', inner);
      }
      return;
    }
    if (node.detail) {
      // refresh of a detail grid: refreshStrategy 'rows' (default) reloads its rows, 'nothing' keeps it, 'everything' rebuilds
      const existing = r.fullWidth ? (r.cells.get('__detail__')?.firstElementChild as (HTMLElement & { agrDetailRefresh?: () => void }) | null) : null;
      if (full && existing?.agrDetailRefresh) {
        const p = this.options.detailCellRendererParams;
        const strategy = (typeof p === 'function' ? undefined : p?.refreshStrategy) ?? 'rows';
        if (strategy !== 'everything') {
          existing.agrDetailRefresh();
          return;
        }
      }
      if (!r.fullWidth || full) {
        this.destroyRowCells(r);
        r.fullWidth = true;
        const master = node.detailOf!;
        // keepDetailRows: reuse the detail element (and its grid) kept when the row was closed
        const kept = this.keptDetails.get(master.id);
        if (kept) {
          this.keptDetails.delete(master.id);
          r.el.replaceChildren(kept.el);
          r.cells.set('__detail__', kept.el);
          return;
        }
        const inner = h('div', { class: `agr-detail-inner${this.options.embedFullWidthRows ? ' agr-detail-embedded' : ''}`, role: 'gridcell', 'aria-colspan': String(this.displayedCols.length) });
        const res = this.options.detailCellRenderer
          ? this.options.detailCellRenderer({ data: node.data as T, node: master, api: this })
          : this.options.detailCellRendererParams ? this.buildDetailGrid(master, node, inner) : null;
        if (res) {
          if (res instanceof Node) inner.append(res);
          else {
            inner.append(res.element);
            if (res.destroy) this.cellDestroyers.set(inner, res.destroy);
          }
        } else if (!this.options.detailCellRendererParams) inner.append(h('p', { class: 'agr-muted', text: this.t('noDetailRenderer', 'No detail renderer configured.') }));
        r.el.replaceChildren(inner);
        r.cells.set('__detail__', inner);
      }
      return;
    }
    if (r.fullWidth) {
      this.destroyRowCells(r);
      r.el.replaceChildren();
      r.fullWidth = false;
    }
    if (node.stub) {
      this.destroyRowCells(r);
      // colDef.loadingCellRenderer / loadingCellRendererSelector: each cell shows its own loading content
      // the server-side model shows one full-width loading row unless suppressServerSideFullWidthLoadingRow
      const perCell = !node.failed && (this.serverModel
        ? !!this.options.suppressServerSideFullWidthLoadingRow
        : visCols.some((c) => c.colDef.loadingCellRenderer || c.colDef.loadingCellRendererSelector));
      if (perCell) {
        const cells: HTMLElement[] = [];
        for (const col of visCols) {
          const cell = h('div', { class: `agr-cell agr-loading-cell ${this.pinClass(col)}`, role: 'gridcell' });
          cell.dataset.colId = col.colId;
          this.placeX(cell, this.colX.get(col.colId));
          cell.style.width = `${col.actualWidth}px`;
          const base = { node, column: col, colDef: col.colDef, api: this as GridApi<T>, context: this.options.context, rowIndex: index };
          const picked = col.colDef.loadingCellRendererSelector?.({ ...base } as never);
          const comp = picked?.component ?? col.colDef.loadingCellRenderer;
          if (comp) {
            const handle = createComponent(comp, { ...base, ...col.colDef.loadingCellRendererParams, ...picked?.params } as Record<string, unknown>, 'loadingCellRenderer');
            cell.append(handle.element);
            this.cellDestroyers.set(cell, () => handle.destroy());
          } else cell.append(h('span', { class: 'agr-skeleton', 'aria-hidden': 'true' }));
          cells.push(cell);
          r.cells.set(col.colId, cell);
        }
        r.el.replaceChildren(...cells);
        return;
      }
      // gridOptions.loadingCellRenderer: your loading row
      const rowPick = !node.failed ? this.options.loadingCellRendererSelector?.({ node, api: this as GridApi<T> }) : undefined;
      const rowComp = !node.failed ? rowPick?.component ?? this.options.loadingCellRenderer : undefined;
      if (rowComp) {
        const inner = h('div', { class: 'agr-stub-cell', role: 'gridcell', 'aria-colspan': String(this.displayedCols.length) });
        const handle = createComponent(rowComp, { node, api: this as GridApi<T>, context: this.options.context, rowIndex: index, ...this.options.loadingCellRendererParams, ...rowPick?.params } as Record<string, unknown>, 'loadingCellRenderer');
        inner.append(handle.element);
        this.cellDestroyers.set(inner, () => handle.destroy());
        r.el.replaceChildren(inner);
        r.cells.set('__stub__', inner);
        return;
      }
      const msg = node.failed ? (this.loadError ? this.t('loadRowsFailedReason', "Couldn't load rows: {0}.", [this.loadError]) : this.t('loadRowsFailed', "Couldn't load rows.")) : this.t('loadingOoo', 'Loading…');
      const inner = h('div', { class: 'agr-stub-cell', role: 'gridcell', 'aria-colspan': String(this.displayedCols.length) }, [
        h('span', { class: node.failed ? 'agr-stub-error' : 'agr-skeleton', text: msg }),
      ]);
      if (node.failed) {
        const retry = h('button', { type: 'button', class: 'agr-btn agr-btn-ghost', text: this.t('retry', 'Retry') });
        retry.addEventListener('click', () => this.refreshInfiniteCache());
        inner.append(retry);
      }
      r.el.replaceChildren(inner);
      r.cells.set('__stub__', inner);
      return;
    }
    if (r.cells.has('__stub__')) {
      this.destroyCell(r.cells.get('__stub__')!);
      r.cells.get('__stub__')!.remove();
      r.cells.delete('__stub__');
    }
    if (r.cells.size && r.cells.values().next().value?.classList.contains('agr-loading-cell')) this.destroyRowCells(r);

    const covered = this.coveredBySpan(node);
    const visIds = new Set(visCols.filter((c) => !covered.has(c.colId)).map((c) => c.colId));
    for (const [colId, cell] of r.cells) {
      if (!visIds.has(colId)) {
        this.destroyCell(cell);
        cell.remove();
        r.cells.delete(colId);
      }
    }
    const colIndex = new Map(this.displayedCols.map((c, i) => [c.colId, i]));
    for (const col of visCols) {
      if (covered.has(col.colId)) continue;
      let cell = r.cells.get(col.colId);
      const fresh = !cell;
      if (!cell) {
        cell = h('div', { role: 'gridcell' });
        cell.dataset.colId = col.colId;
        r.el.append(cell);
        r.cells.set(col.colId, cell);
      }
      this.placeX(cell, this.colX.get(col.colId));
      cell.style.width = `${this.cellWidth(col, node)}px`;
      cell.setAttribute('aria-colindex', String((colIndex.get(col.colId) ?? 0) + 1));
      cell.id = this.cellDomId(index, col.colId);
      if (fresh || full) {
        if (this.editing && this.editing.node === node && this.editing.col === col && (this.editing.comp || cell.querySelector('.agr-cell-editor'))) continue;
        if (this.rowEdit && this.rowEdit.node === node && cell.querySelector('.agr-cell-editor')) continue;
        this.renderCell(cell, node, col, index);
      } else this.applySpan(cell, col, index);
    }
  }

  /** The 1-based number shown in the row-number column (counts across pages). */
  private rowNumberOf(rowIndex: number): number {
    const pageOffset = this.options.pagination && !this.infiniteModel ? this.page * this.pageSize() : 0;
    return pageOffset + rowIndex + 1;
  }

  /** Drag the row resizer (rowNumbers.enableRowResizer) to set a row's height. */
  private startRowResize(e: PointerEvent, node: RowNode<T>): void {
    if (this.ignoresTouch(e)) return;
    e.preventDefault();
    e.stopPropagation();
    this.dispatch('rowResizeStarted', { node, data: node.data, event: e } as Partial<GridEvent<T>>);
    const startY = e.clientY;
    const startH = node.rowHeight || this.rowHeightFor(node);
    const grip = e.currentTarget as HTMLElement;
    try {
      grip.setPointerCapture?.(e.pointerId);
    } catch {
      /* jsdom / synthetic events */
    }
    let frame: number | null = null;
    const move = (ev: PointerEvent) => {
      const want = clamp(startH + (ev.clientY - startY), 16, 2000);
      this.setNodeRowHeight(node, want);
      if (frame == null) frame = raf(() => {
        frame = null;
        this.onRowHeightChanged();
      });
    };
    const up = () => {
      this.getGridDocument().removeEventListener('pointermove', move);
      this.getGridDocument().removeEventListener('pointerup', up);
      if (frame != null) caf(frame);
      this.onRowHeightChanged();
      this.dispatch('rowHeightChanged', { node, data: node.data, newValue: node.rowHeight, oldValue: startH });
      this.dispatch('rowResizeEnded', { node, data: node.data } as Partial<GridEvent<T>>);
    };
    this.getGridDocument().addEventListener('pointermove', move);
    this.getGridDocument().addEventListener('pointerup', up);
  }

  /** gridOptions.isFullWidthRow + fullWidthCellRenderer. */
  /** groupDisplayType 'groupRows': group rows are drawn full width. */
  private isGroupRowFullWidth(node: RowNode<T>): boolean {
    return this.options.groupDisplayType === 'groupRows' && !this.options.treeData && node.group && node.data === undefined;
  }

  private isFullWidth(node: RowNode<T>): boolean {
    if (this.isGroupRowFullWidth(node)) return true;
    if (!this.options.isFullWidthRow || !this.options.fullWidthCellRenderer || node.stub || node.detail || node.rowPinned) return false;
    try {
      return !!this.options.isFullWidthRow({ rowNode: node });
    } catch (err) {
      console.error('Aurum Grid: isFullWidthRow threw', err);
      return false;
    }
  }

  /* ---- column spanning (colDef.colSpan) ---- */

  /** How many columns this cell covers (1 when colSpan isn't set), kept inside its pinned section. */
  private colSpanOf(col: Column<T>, node: RowNode<T>): number {
    const fn = col.colDef.colSpan;
    if (!fn || node.stub) return 1;
    let n = 1;
    try {
      n = Math.floor(Number(fn({ value: this.valueOf(col, node), data: node.data, node, colDef: col.colDef, column: col, api: this })));
    } catch (err) {
      console.error('Aurum Grid: colSpan threw', err);
    }
    if (!(n > 1)) return 1;
    const i = this.displayedCols.indexOf(col);
    let k = 1;
    while (k < n && i + k < this.displayedCols.length && this.displayedCols[i + k].pinned === col.pinned) k++;
    return k;
  }

  /** Column ids hidden under another cell's colSpan in this row. */
  private coveredBySpan(node: RowNode<T>): Set<string> {
    const out = new Set<string>();
    if (!this.displayedCols.some((c) => c.colDef.colSpan)) return out;
    for (let i = 0; i < this.displayedCols.length; i++) {
      const col = this.displayedCols[i];
      if (out.has(col.colId)) continue;
      const n = this.colSpanOf(col, node);
      for (let k = 1; k < n; k++) out.add(this.displayedCols[i + k].colId);
    }
    return out;
  }

  private cellWidth(col: Column<T>, node: RowNode<T>): number {
    const n = col.colDef.colSpan ? this.colSpanOf(col, node) : 1;
    if (n === 1) return col.actualWidth;
    const i = this.displayedCols.indexOf(col);
    return this.displayedCols.slice(i, i + n).reduce((sum, c) => sum + c.actualWidth, 0);
  }

  /* ---- row spanning (enableCellSpan + colDef.spanRows) ---- */

  private spanCache = new Map<string, { start: number; end: number } | null>();

  /** The run of rows sharing this cell's value, if it spans more than one row. */
  private spanOf(col: Column<T>, i: number): { start: number; end: number } | null {
    const key = `${col.colId}\u0000${i}`;
    if (this.spanCache.has(key)) return this.spanCache.get(key)!;
    const rule = col.colDef.spanRows;
    const at = (k: number) => {
      const n = this.getDisplayedRowAtIndex(k);
      return n && !n.group && !n.stub && !n.detail && !n.footer ? n : null;
    };
    const same = (a: number, b: number): boolean => {
      const na = at(a), nb = at(b);
      if (!na || !nb) return false;
      const va = this.valueOf(col, na), vb = this.valueOf(col, nb);
      if (typeof rule === 'function') return !!rule({ valueA: va, valueB: vb, nodeA: na, nodeB: nb, column: col, colDef: col.colDef });
      return va != null && va !== '' && Object.is(va, vb);
    };
    let res: { start: number; end: number } | null = null;
    if (at(i)) {
      const count = this.getDisplayedRowCount();
      let start = i, end = i;
      // bounded so a column of identical values can't make one render walk the whole data set
      while (start > 0 && i - start < 500 && same(start - 1, start)) start--;
      while (end < count - 1 && end - i < 500 && same(end, end + 1)) end++;
      if (end > start) res = { start, end };
    }
    this.spanCache.set(key, res);
    return res;
  }

  private applySpan(cell: HTMLElement, col: Column<T>, index: number): void {
    const sp = this.options.enableCellSpan && col.colDef.spanRows ? this.spanOf(col, index) : null;
    cell.classList.remove('agr-cell-span', 'agr-cell-span-covered');
    cell.style.height = '';
    cell.removeAttribute('aria-rowspan');
    cell.removeAttribute('aria-hidden');
    if (!sp) {
      // colDef.rowSpan (AG Grid): this cell grows down over the next rows (style overlapped cells as you like)
      if (col.colDef.rowSpan && !this.options.enableCellSpan) {
        const node = this.getDisplayedRowAtIndex(index);
        const n = node ? Math.min(this.rowSpanFor(col, node), this.getDisplayedRowCount() - index) : 1;
        if (n > 1) {
          cell.classList.add('agr-cell-span', 'agr-cell-row-span');
          cell.style.height = `${this.offsets[index + n] - this.offsets[index]}px`;
          cell.setAttribute('aria-rowspan', String(n));
          cell.parentElement?.classList.add('agr-row-has-span');
        }
      }
      return;
    }
    if (sp.start === index) {
      cell.classList.add('agr-cell-span');
      cell.style.height = `${this.offsets[sp.end + 1] - this.offsets[sp.start]}px`;
      cell.setAttribute('aria-rowspan', String(sp.end - sp.start + 1));
      cell.parentElement?.classList.add('agr-row-has-span');
    } else {
      cell.classList.add('agr-cell-span-covered');
      cell.setAttribute('aria-hidden', 'true');
    }
  }

  private destroyCell(cell: HTMLElement): void {
    this.rendererInstances.delete(cell);
    const d = this.cellDestroyers.get(cell);
    if (d) {
      try {
        d();
      } catch (err) {
        console.error('Aurum Grid: cell renderer destroy failed', err);
      }
      this.cellDestroyers.delete(cell);
    }
  }

  private destroyRowCells(r: RenderedRow<T>): void {
    for (const cell of r.cells.values()) {
      this.destroyCell(cell);
      cell.remove();
    }
    r.cells.clear();
  }

  private renderCell(cell: HTMLElement, node: RowNode<T>, col: Column<T>, rowIndex: number): void {
    this.destroyCell(cell);
    const def = col.colDef;
    // an open group with a total row under it shows its totals there, not on the group row (groupSuppressBlankHeader keeps both)
    const blankHeader = node.group && node.data === undefined && !node.footer && node.expanded && !col.displaysGroups && !col.showRowGroup
      && col.colId !== node.field && !this.options.groupSuppressBlankHeader && this.groupTotalBelow(node);
    const value = blankHeader ? undefined : this.valueOf(col, node);
    const formatted = blankHeader ? '' : this.formattedOf(col, node);
    const params = { value, data: node.data, node, colDef: def, column: col, api: this as GridApi<T> };
    const cls = ['agr-cell'];
    const pin = this.pinClass(col);
    if (pin) cls.push(...pin.split(' '));
    if (col.isNumeric) cls.push('agr-cell-right');
    if (this.isCellEditable(col, node)) cls.push('agr-cell-editable');
    if (this.isPending(node, col.colId)) cls.push('agr-cell-pending');
    if (col.displaysGroups) cls.push('agr-cell-group');
    if (col.isRowNumber) cls.push('agr-cell-row-number');
    if (def.wrapText) cls.push('agr-cell-wrap');
    if (this.selectedColumns.has(col.colId)) cls.push('agr-cell-col-selected');
    if (this.notesOn() && this.getCellNote(node.id, col.colId)) cls.push('agr-cell-has-note');
    if (def.autoHeight) cls.push('agr-cell-auto-height');
    if (this.focused && this.focused.rowIndex === rowIndex && this.focused.colId === col.colId) cls.push('agr-cell-focus');
    if (def.cellClass) {
      const c = typeof def.cellClass === 'function' ? def.cellClass(params) : def.cellClass;
      if (c) cls.push(...(Array.isArray(c) ? c : [c]));
    }
    if (def.cellClassRules) {
      for (const [name, fn] of Object.entries(def.cellClassRules)) {
        try {
          if (fn(params)) cls.push(name);
        } catch {
          /* ignore */
        }
      }
    }
    for (const p of this.hooks.cellClass) {
      const c = p(node, col, rowIndex);
      if (c) cls.push(c);
    }
    const prevText = cell.dataset.v;
    cell.className = cls.join(' ');
    cell.setAttribute('role', def.cellAriaRole ?? 'gridcell');
    cell.removeAttribute('style');
    this.placeX(cell, this.colX.get(col.colId));
    const span = def.colSpan ? this.colSpanOf(col, node) : 1;
    cell.style.width = `${span > 1 ? this.cellWidth(col, node) : col.actualWidth}px`;
    if (span > 1) {
      cell.classList.add('agr-cell-col-span');
      cell.setAttribute('aria-colspan', String(span));
    } else cell.removeAttribute('aria-colspan');
    if (def.cellStyle) {
      const st = typeof def.cellStyle === 'function' ? def.cellStyle(params) : def.cellStyle;
      if (st) Object.assign(cell.style, st);
    }
    for (const f of this.hooks.cellStyle) {
      const st = f(node, col, rowIndex);
      if (!st) continue;
      for (const [k, v] of Object.entries(st)) {
        if (k.startsWith('--') || k.includes('-')) cell.style.setProperty(k, v);
        else (cell.style as unknown as Record<string, string>)[k] = v;
      }
    }
    let hookTitle: string | null = null;
    for (const f of this.hooks.cellTooltip) if ((hookTitle = f(node, col))) break;
    if (this.isPending(node, col.colId)) cell.title = 'Pending edit — not yet committed';
    else if (hookTitle) cell.title = hookTitle;
    else cell.removeAttribute('title');
    if (this.rowEdit && this.rowEdit.node === node && this.isCellEditable(col, node)) {
      this.renderRowEditor(cell, node, col);
      return;
    }
    const kids: Node[] = [];

    // prefixes
    if (this.flagFor(def.rowDrag, params) && (!node.group || (!!this.rowDrag.treeDrag() && (node.data !== undefined || this.rowDrag.treeDrag() === 'path'))) && !this.options.suppressRowDrag) kids.push(this.rowDrag.createHandle(node, col));
    // colDef.dndSource: a native drag handle (drag the row to anywhere on the page)
    if (!node.group && col.isDndSource(node)) {
      const grip = h('span', { class: 'agr-dnd-source', draggable: 'true', role: 'button', tabindex: '-1', 'aria-label': this.t('dragRow', 'Drag row') }, [icon('grip', 14)]);
      grip.addEventListener('dragstart', (e) => {
        const fn = def.dndSourceOnRowDrag;
        if (fn) {
          try {
            fn({ rowNode: node, dragEvent: e } as never);
          } catch (err) {
            console.error('Aurum Grid: dndSourceOnRowDrag threw', err);
          }
          return;
        }
        const json = safeJson(node.data ?? null);
        e.dataTransfer?.setData('application/json', json);
        e.dataTransfer?.setData('text/plain', json);
      });
      grip.addEventListener('pointerdown', (e) => e.stopPropagation());
      kids.push(grip);
    }
    const wantsBox = (this.flagFor(def.checkboxSelection, params) || (col.isAutoGroup && this.checkboxesInAutoGroup() && this.flagFor(this.selObj()!.checkboxes as never, params)))
      && this.selMode() && !node.detail && !(this.selObj()?.hideDisabledCheckboxes && !this.canSelect(node))
      // legacy rowSelection: a row that can't be selected shows its (disabled) checkbox only with colDef.showDisabledCheckboxes
      && !(!this.selObj() && def.checkboxSelection && !this.canSelect(node) && !def.showDisabledCheckboxes);
    if (wantsBox) {
      const cb = h('input', { type: 'checkbox', class: 'agr-checkbox agr-row-checkbox', tabindex: '-1', 'aria-label': this.t('selectRow', 'Select row {0}', [rowIndex + 1]) });
      if (!this.canSelect(node)) cb.disabled = true;
      if (node.group && node.data === undefined) {
        const leaves = node.allLeafChildren;
        const sel = leaves.filter((l) => l.selected).length;
        cb.checked = leaves.length > 0 && sel === leaves.length;
        cb.indeterminate = sel > 0 && sel < leaves.length;
      } else cb.checked = node.selected;
      kids.push(cb);
    }
    const isFirstDataCol = this.options.masterDetail && !this.autoGroupCol && this.displayedCols.find((c) => !c.colDef.checkboxSelection || c.colDef.field) === col;
    if (isFirstDataCol && node.master) {
      kids.push(this.toggleButton(node, node.expanded ? this.t('hideDetails', 'Hide details') : this.t('showDetails', 'Show details'), true));
    }

    if (col.isRowNumber) {
      kids.length = 0;
      const num = node.rowPinned ? '' : String(this.rowNumberOf(rowIndex));
      kids.push(h('span', { class: 'agr-cell-value', text: num }));
      const cfg = this.options.rowNumbers;
      if (typeof cfg === 'object' && cfg.enableRowResizer && !node.rowPinned && !node.detail) {
        const grip = h('div', { class: 'agr-row-resizer', role: 'separator', 'aria-orientation': 'horizontal', 'aria-label': this.t('resizeRow', 'Resize row {0}', [num]) });
        grip.addEventListener('pointerdown', (e) => this.startRowResize(e, node));
        grip.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          this.setNodeRowHeight(node, null);
          this.onRowHeightChanged();
        });
        kids.push(grip);
      }
    } else if (col.displaysGroups && (col.isAutoGroup || node.group || col.showRowGroup)) {
      kids.push(...this.groupCellContent(node, col, formatted));
    } else if (!def.cellRenderer && !def.cellRendererSelector && col.dataType?.base === 'boolean' && !col.dataType.suppressDefaultProperties && !col.dataType.valueFormatter && node.data !== undefined && !node.group) {
      // cellDataType 'boolean': a checkbox (AG Grid's checkbox renderer); ticking it edits the cell when editable
      const v = this.valueOf(col, node);
      const editable = this.isCellEditable(col, node);
      const box = h('input', { type: 'checkbox', class: 'agr-checkbox agr-cell-checkbox', tabindex: '-1', 'aria-label': `${col.headerName}: ${v ? this.t('true', 'True') : this.t('false', 'False')}` }) as HTMLInputElement;
      box.checked = v === true;
      box.indeterminate = v == null;
      box.disabled = !editable;
      box.addEventListener('click', (e) => e.stopPropagation());
      box.addEventListener('change', () => this.setCellValue(node, col.colId, box.checked, 'edit'));
      kids.push(box);
    } else if ((def.cellRenderer || def.cellRendererSelector) && !(node.group && node.data === undefined)) {
      const rp: CellRendererParams<T> = { ...params, ...def.cellRendererParams, valueFormatted: formatted, eGridCell: cell, setValue: (v: unknown) => this.setCellValue(node, col.colId, v, 'edit') };
      let picked: { component: NonNullable<ColDef<T>['cellRenderer']>; params?: Record<string, unknown> } | undefined;
      try {
        picked = def.cellRendererSelector?.(rp);
      } catch (err) {
        console.error('Aurum Grid: cellRendererSelector threw', err);
      }
      const renderer = picked?.component ?? def.cellRenderer;
      if (renderer) kids.push(...this.runRenderer(renderer, cell, picked?.params ? { ...rp, ...picked.params } : rp));
      else kids.push(h('span', { class: 'agr-cell-value', text: formatted }));
    } else {
      const findHit = this.findQuery() && formatted && !col.masked && this.findCount(formatted) > 0;
      if (findHit) {
        const span = h('span', { class: 'agr-cell-value' });
        for (const part of this.findGetParts({ node, column: col, value: formatted })) {
          span.append(part.match ? h('mark', { class: `agr-find-match${part.activeMatch ? ' agr-find-active-match' : ''}`, text: part.value }) : document.createTextNode(part.value));
        }
        kids.push(span);
        cls.push('agr-cell-find-match');
        const a = this.findActive >= 0 ? this.findMatches()[this.findActive] : null;
        if (a && a.node === node && a.colId === col.colId) cls.push('agr-cell-find-active');
        cell.className = cls.join(' ');
      } else kids.push(this.highlightQuickFilterMatches && formatted && !col.masked ? this.highlighted(formatted) : h('span', { class: 'agr-cell-value', text: formatted }));
    }
    cell.replaceChildren(...kids);
    // One Tab stop per grid (ARIA grid pattern): controls inside cells are reached with Enter, not Tab.
    for (const el of this.cellControls(cell)) if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    if ((this.flashNext || def.enableCellChangeFlash) && prevText != null && prevText !== formatted && (!node.group || this.flashGroupsToo)) {
      this.flashCell(cell, typeof value === 'number' && Number(prevText.replace(/[^\d.-]/g, '')) > value ? 'down' : 'up');
    }
    cell.dataset.v = formatted;
    this.applySpan(cell, col, rowIndex);
  }

  /** What an auto group cell shows: indent, open/close button, group name and row count. */
  /** The group has a total row under it (groupTotalRow 'bottom', or the older groupIncludeFooter). */
  private groupTotalBelow(node: RowNode<T>): boolean {
    const o = this.options;
    if (o.treeData) return false;
    const opt = o.groupTotalRow ?? (o.groupIncludeFooter ? 'bottom' : undefined);
    if (typeof opt === 'function') {
      try {
        return opt({ node }) === 'bottom';
      } catch {
        return false;
      }
    }
    return opt === 'bottom';
  }

  private groupCellContent(node: RowNode<T>, col: Column<T>, formatted: string): Node[] {
    const kids: Node[] = [];
    const countKnown = (n: RowNode<T>) => this.options.rowModelType !== 'serverSide' || n.serverChildCount != null;
    if (col.showRowGroup) {
      // groupDisplayType 'multipleColumns': each column shows the groups of its own level only
      const own = node.group && node.field === col.showRowGroup ? node : null;
      const hidden = own ? null : this.openParentAt(node, col);
      const g = own ?? hidden;
      if (!g) {
        // showOpenedGroup: the data row names the group it is in
        if (this.options.showOpenedGroup && !node.group && formatted) kids.push(h('span', { class: 'agr-group-label agr-opened-group', text: formatted }));
        return kids;
      }
      if (g.footer) {
        kids.push(h('span', { class: 'agr-group-label agr-group-total-label', text: this.t('totalFor', 'Total {0}', [formatted]) }));
        return kids;
      }
      if (!g.leafGroup) kids.push(this.toggleButton(g, g.expanded ? this.t('collapseGroup', 'Collapse {0}', [formatted]) : this.t('expandGroup', 'Expand {0}', [formatted]), false));
      kids.push(h('span', { class: 'agr-group-label', text: formatted }));
      if (countKnown(g)) kids.push(h('span', { class: 'agr-group-count', text: `(${g.childCount.toLocaleString()})` }));
      return kids;
    }
    kids.push(h('span', { class: 'agr-indent', style: `width:${node.level * 18}px` }));
    if (node.footer) {
      kids.push(h('span', { class: 'agr-toggle-spacer', 'aria-hidden': 'true' }));
      kids.push(h('span', { class: 'agr-group-label agr-group-total-label', text: node.grandTotal ? this.t('grandTotal', 'Grand total') : this.t('totalFor', 'Total {0}', [formatted]) }));
      return kids;
    }
    if (node.group && !node.leafGroup) kids.push(this.toggleButton(node, node.expanded ? this.t('collapseGroup', 'Collapse {0}', [formatted]) : this.t('expandGroup', 'Expand {0}', [formatted]), false));
    else kids.push(h('span', { class: 'agr-toggle-spacer', 'aria-hidden': 'true' }));
    kids.push(h('span', { class: 'agr-group-label', text: formatted }));
    // on the server-side model a group's children aren't loaded, so show a count only when the server sent one
    if (node.group && countKnown(node)) kids.push(h('span', { class: 'agr-group-count', text: `(${node.childCount.toLocaleString()})` }));
    return kids;
  }

  private toggleButton(node: RowNode<T>, label: string, detail: boolean): HTMLElement {
    const b = h('button', {
      type: 'button', class: `agr-group-toggle ${node.expanded ? 'agr-expanded' : ''}`, tabindex: '-1',
      'aria-label': label, 'aria-expanded': String(node.expanded), 'data-detail': detail ? '1' : undefined,
    }, [icon(node.expanded ? 'chevronDown' : 'chevronRight', 14)]);
    this.toggleOwner.set(b, node);
    return b;
  }

  private runRenderer(renderer: NonNullable<ColDef<T>['cellRenderer']>, cell: HTMLElement, params: CellRendererParams<T>): Node[] {
    let r = renderer;
    if (typeof r === 'string') {
      // your components first, then AG Grid's built-in renderer names (sparklines come from @aurum-grid/charts)
      const reg = this.options.components?.[r] ?? BUILT_IN_RENDERERS[r] ?? ModuleRegistry.getProvider<NonNullable<ColDef<T>['cellRenderer']>>(`cellRenderer:${r}`);
      if (!reg) return [h('span', { class: 'agr-cell-value', text: params.valueFormatted })];
      r = reg as NonNullable<ColDef<T>['cellRenderer']>;
    }
    try {
      if (typeof r === 'function' && r.prototype && typeof r.prototype.getGui === 'function') {
        const comp = new (r as new () => ICellRendererComp<T>)();
        comp.init?.(params);
        if (comp.destroy) this.cellDestroyers.set(cell, () => comp.destroy!());
        this.rendererInstances.set(cell, comp);
        return [comp.getGui()];
      }
      const out = (r as (p: CellRendererParams<T>) => unknown)(params);
      if (out == null) return [];
      if (out instanceof Node) {
        this.rendererInstances.set(cell, { getGui: () => out as HTMLElement });
        return [out];
      }
      if (typeof out === 'object' && 'element' in (out as object)) {
        const fr = out as FrameworkRendererResult;
        if (fr.destroy) this.cellDestroyers.set(cell, fr.destroy);
        this.rendererInstances.set(cell, (fr as { instance?: unknown }).instance ?? fr);
        return [fr.element];
      }
      return [h('span', { class: 'agr-cell-value', text: String(out) })];
    } catch (err) {
      console.error('Aurum Grid: cell renderer threw', err);
      return [h('span', { class: 'agr-cell-value agr-cell-error-text', text: '#ERROR' })];
    }
  }

  private flashCell(cell: HTMLElement, dir: 'up' | 'down' | 'plain', duration?: number): void {
    cell.classList.remove('agr-flash-up', 'agr-flash-down', 'agr-flash');
    void cell.offsetWidth;
    cell.classList.add(dir === 'up' ? 'agr-flash-up' : dir === 'down' ? 'agr-flash-down' : 'agr-flash');
    // gridOptions.cellFlashDuration (ms the colour holds) + cellFadeDuration (ms it fades), as in AG Grid
    const ms = duration ?? (this.options.cellFlashDuration ?? 500) + (this.options.cellFadeDuration ?? 400);
    cell.style.setProperty('--agr-flash-ms', `${ms}ms`);
    const t = setTimeout(() => {
      cell.classList.remove('agr-flash-up', 'agr-flash-down', 'agr-flash');
      this.flashTimers.delete(t);
    }, ms);
    this.flashTimers.add(t);
  }

  refreshRowCells(node: RowNode<T>, flashCols?: string[], rebuildEditors = false): void {
    const r = this.renderedRows.get(node.id);
    if (!r) return;
    if (r.cells.has('__fullWidth__') || (!r.fullWidth && this.isFullWidth(node))) {
      this.renderRowContent(r, this.displayedCols.filter((c) => this.visibleColIds.has(c.colId)), true);
      return;
    }
    r.el.className = this.rowClasses(node, r.index);
    const keepEditors = !rebuildEditors && this.rowEdit?.node === node;
    for (const [colId, cell] of r.cells) {
      const col = this.getColumn(colId);
      if (!col) continue;
      if (keepEditors && cell.querySelector('.agr-cell-editor')) continue;
      const before = cell.dataset.v;
      this.renderCell(cell, node, col, r.index);
      if (flashCols?.includes(colId) && before !== cell.dataset.v) this.flashCell(cell, 'up');
    }
  }

  refreshCells(params: { rowNodes?: RowNode<T>[]; columns?: string[]; force?: boolean } = {}): void {
    const keep = this.focusInBody();
    if (params.rowNodes) params.rowNodes.forEach((n) => this.refreshRowCells(n));
    else this.renderRows(true);
    this.restoreFocusAfterRefresh(keep);
  }

  redrawRows(): void {
    const keep = this.focusInBody();
    for (const r of this.renderedRows.values()) {
      this.destroyRowCells(r);
      r.el.remove();
    }
    this.renderedRows.clear();
    this.renderRows(true);
    this.restoreFocusAfterRefresh(keep);
  }

  /** Was the keyboard focus in the grid's body (the viewport or a control in a cell)? */
  private focusInBody(): boolean {
    const a = document.activeElement;
    return !!a && (a === this.eViewport || this.eBody.contains(a));
  }
  /** After a refresh the focus goes back to the focused cell (unless suppressFocusAfterRefresh). */
  private restoreFocusAfterRefresh(had: boolean): void {
    if (!had || this.options.suppressFocusAfterRefresh || !this.focused) return;
    const a = document.activeElement;
    if (a && (a === this.eViewport || this.eRoot.contains(a))) return;
    this.eViewport.focus({ preventScroll: true });
    this.paintFocus(null);
  }

  /** Which overlay the grid would show now (AG Grid OverlayType, plus our load-error state). */
  private overlayType(): 'loading' | 'noRows' | 'noMatchingRows' | 'exporting' | 'fileInput' | 'error' | null {
    const o = this.options;
    const suppressed = new Set<string>(o.suppressOverlays ?? []);
    if (o.suppressNoRowsOverlay) suppressed.add('noRows');
    if (o.suppressLoadingOverlay) suppressed.add('loading');
    const count = this.getDisplayedRowCount();
    if (this.exportingCount > 0 && !suppressed.has('exporting')) return 'exporting';
    if ((o.loading || this.overlayForced === 'loading') && !suppressed.has('loading')) return 'loading';
    if (this.overlayForced === 'noRows') return 'noRows';
    if (!this.infiniteModel && count === 0) {
      const hasData = this.clientModel.leaves.length > 0;
      if (!hasData && o.processFileInput && !suppressed.has('fileInput')) return 'fileInput';
      const t = hasData && this.isAnyFilterPresent() ? 'noMatchingRows' : 'noRows';
      return suppressed.has(t) ? null : t;
    }
    if (this.infiniteModel && this.loadError && this.infiniteModel.getLoadedNodes().length === 0) return 'error';
    return null;
  }

  private exportingCount = 0;
  private fileInputError: string | null = null;
  /** Show the exporting overlay while work runs (async work keeps it until it settles). */
  /** @internal */
  withExportingOverlay<R>(fn: () => R): R {
    this.exportingCount++;
    this.renderOverlay();
    const done = () => {
      this.exportingCount = Math.max(0, this.exportingCount - 1);
      if (!this.destroyed) this.renderOverlay();
    };
    try {
      const out = fn();
      if (out && typeof (out as { then?: unknown }).then === 'function') (out as unknown as Promise<unknown>).then(done, done);
      else done();
      return out;
    } catch (err) {
      done();
      throw err;
    }
  }

  private renderOverlay(): void {
    const o = this.options;
    const type = this.overlayType();
    // activeOverlay: an overlay you show on demand (wins over the grid's own)
    const active = o.activeOverlay;
    const named: Record<string, 'loading' | 'noRows' | 'noMatchingRows' | 'exporting'> = { agLoadingOverlay: 'loading', agNoRowsOverlay: 'noRows', agNoMatchingRowsOverlay: 'noMatchingRows', agExportingOverlay: 'exporting' };
    let showType: string | null = type;
    let comp: unknown = null;
    let compParams: Record<string, unknown> = {};
    if (active != null) {
      if (typeof active === 'string' && named[active]) showType = named[active];
      else {
        showType = 'active';
        comp = typeof active === 'string' ? o.components?.[active] ?? null : active;
        compParams = { ...(o.activeOverlayParams ?? {}) };
      }
    }
    // loadingRows: skeleton rows instead of the loading overlay (client-side rows)
    const skeleton = showType === 'loading' && !!o.loadingRows && !this.infiniteModel && active == null;
    this.eOverlay.hidden = !showType;
    this.eOverlay.dataset.kind = showType === 'noRows' || showType === 'noMatchingRows' ? 'empty' : showType ?? '';
    this.eOverlay.dataset.overlayType = showType ?? '';
    this.eOverlay.classList.toggle('agr-overlay-skeleton', skeleton);
    if (!showType) {
      this.dropOverlayComp();
      this.eOverlay.replaceChildren();
      return;
    }
    if (skeleton) {
      this.dropOverlayComp();
      const n = typeof o.loadingRows === 'object' ? o.loadingRows.rowCount ?? 10 : 10;
      const top = this.headerTotalHeight;
      const rh = this.theme.rowHeight;
      const rowsEl = Array.from({ length: n }, (_, i) => h('div', { class: 'agr-skeleton-row', style: `top:${top + i * rh}px;height:${rh}px` },
        this.displayedCols.map((c) => h('div', { class: 'agr-skeleton-cell', style: `${this.xCss(this.colX.get(c.colId))};width:${c.actualWidth}px` }, [h('span', { class: 'agr-skeleton', 'aria-hidden': 'true' })]))));
      this.eOverlay.replaceChildren(h('div', { class: 'agr-skeleton-rows', 'aria-label': this.t('loadingOoo', 'Loading…'), role: 'status' }, rowsEl));
      return;
    }
    const kind = showType as 'loading' | 'noRows' | 'noMatchingRows' | 'exporting' | 'fileInput' | 'error' | 'active';
    const userParams = (o.overlayComponentParams as Record<string, Record<string, unknown> | undefined> | undefined)?.[kind] ?? {};
    const base = { api: this as GridApi<T>, context: o.context, overlayType: kind === 'active' ? type ?? 'loading' : kind };
    if (kind !== 'active') {
      // your component for this overlay: the per-type options, then overlayComponentSelector, then overlayComponent
      const legacy = kind === 'loading' ? o.loadingOverlayComponent : kind === 'noRows' || kind === 'noMatchingRows' ? o.noRowsOverlayComponent : undefined;
      if (legacy) {
        comp = legacy;
        compParams = { ...(kind === 'loading' ? o.loadingOverlayComponentParams : o.noRowsOverlayComponentParams) };
      } else if (kind !== 'error') {
        let picked: { component?: unknown; params?: Record<string, unknown> } | undefined;
        try {
          picked = o.overlayComponentSelector?.({ ...base } as never);
        } catch (err) {
          console.error('Aurum Grid: overlayComponentSelector threw', err);
        }
        comp = picked?.component ?? o.overlayComponent ?? null;
        if (typeof comp === 'string') comp = o.components?.[comp] ?? null;
        compParams = { ...(o.overlayComponentParams ?? {}), ...userParams, ...(picked?.params ?? {}) };
      }
    }
    const sig = `${kind}|${String(comp && (comp as { name?: string }).name)}|${JSON.stringify(compParams, (_k, v) => (typeof v === 'function' ? undefined : v))}`;
    if (comp) {
      if (this.overlayComp && this.overlayComp.kind === sig) return;
      this.dropOverlayComp();
      const handle = createComponent(comp as GridComponent<Record<string, unknown>>, { ...compParams, ...base }, 'overlay component');
      this.overlayComp = Object.assign(handle, { kind: sig });
      this.eOverlay.replaceChildren(h('div', { class: 'agr-overlay-panel agr-overlay-custom' }, [handle.element]));
      return;
    }
    this.dropOverlayComp();
    // templates (overlayLoadingTemplate / overlayNoRowsTemplate): your HTML (sanitised)
    const template = kind === 'loading' ? o.overlayLoadingTemplate : kind === 'noRows' || kind === 'noMatchingRows' ? o.overlayNoRowsTemplate : undefined;
    if (template) {
      this.eOverlay.replaceChildren(h('div', { class: 'agr-overlay-panel agr-overlay-template' }, [templateFromMarkup(template)]));
      return;
    }
    const text = (userParams.overlayText as string | undefined);
    const kids: Node[] = [];
    if (kind === 'loading' || kind === 'exporting') kids.push(h('span', { class: 'agr-spinner', 'aria-hidden': 'true' }));
    if (kind === 'loading') kids.push(h('span', { text: text ?? o.overlayLoadingText ?? this.t('loadingOoo', 'Loading…') }));
    else if (kind === 'exporting') kids.push(h('span', { text: text ?? this.t('exportingOoo', 'Exporting…') }));
    else if (kind === 'noMatchingRows') {
      kids.push(h('span', { text: text ?? this.t('noMatchingRows', 'No rows match the current filters') }));
      const clear = h('button', { type: 'button', class: 'agr-btn', text: this.t('clearFilters', 'Clear filters') });
      clear.addEventListener('click', () => {
        this.filterModel = {};
        this.options.quickFilterText = '';
        for (const f of this.customFilters.values()) this.setCustomModel(f.col, null);
        this.filterHooks.clear();
        this.onFilterChanged();
        this.dispatch('filterChanged', { source: 'clearAll' });
      });
      kids.push(clear);
    } else if (kind === 'noRows') kids.push(h('span', { text: text ?? o.overlayNoRowsText ?? this.t('noRowsToShow', 'No rows to show') }));
    else if (kind === 'fileInput') kids.push(...this.fileInputOverlay(text));
    else if (kind === 'error') {
      kids.push(h('span', { text: this.t('loadFailed', "Couldn't load data: {0}", [this.loadError ?? '']) }));
      const retry = h('button', { type: 'button', class: 'agr-btn', text: this.t('retry', 'Retry') });
      retry.addEventListener('click', () => this.purgeInfiniteCache());
      kids.push(retry);
    }
    this.eOverlay.replaceChildren(h('div', { class: 'agr-overlay-panel' }, kids));
  }

  private dropOverlayComp(): void {
    if (!this.overlayComp) return;
    this.overlayComp.destroy();
    this.overlayComp = null;
  }

  /** processFileInput: drop a file on the empty grid, or browse for one; you parse it and call success(rows) or fail(message). */
  private fileInputOverlay(text?: string): Node[] {
    const input = h('input', { type: 'file', class: 'agr-file-input', hidden: true, multiple: true }) as HTMLInputElement;
    const zone = h('div', { class: 'agr-file-drop', role: 'button', tabindex: '0', 'aria-label': this.t('dropFileHere', 'Drop a file here, or browse') });
    const browse = h('button', { type: 'button', class: 'agr-btn', text: this.t('browseFiles', 'Browse…') });
    const err = this.fileInputError ? h('p', { class: 'agr-file-error', role: 'alert', text: this.fileInputError }) : '';
    const handle = (files: File[]) => {
      if (!files.length || !this.options.processFileInput) return;
      this.fileInputError = null;
      try {
        this.options.processFileInput({
          files, api: this as GridApi<T>, context: this.options.context,
          success: (rowData: T[]) => {
            this.fileInputError = null;
            this.setGridOption('rowData', rowData);
          },
          fail: (message?: string) => {
            this.fileInputError = message ?? this.t('fileLoadFailed', "Couldn't read the file");
            this.renderOverlay();
          },
        });
      } catch (e) {
        this.fileInputError = (e as Error).message;
        this.renderOverlay();
      }
    };
    browse.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', () => handle(Array.from(input.files ?? [])));
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('agr-file-drop-over');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('agr-file-drop-over'));
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('agr-file-drop-over');
      handle(Array.from(e.dataTransfer?.files ?? []));
    });
    zone.append(icon('download', 18), h('span', { text: text ?? this.t('dropFileHere', 'Drop a file here, or browse') }), browse, input);
    return err ? [zone, err] : [zone];
  }

  renderStatusBar(): void {
    const cfg = this.options.statusBar;
    const show = !!cfg;
    this.eStatus.hidden = !show;
    if (!show) {
      this.destroyStatusComps();
      return;
    }
    const item = (it: { label: string; value: string }) => h('span', { class: 'agr-status-item' }, [h('span', { class: 'agr-status-label', text: `${it.label}: ` }), h('strong', { text: it.value })]);
    const total = this.infiniteModel ? null : this.clientModel.leaves.length;
    const filtered = this.infiniteModel ? null : this.clientModel.filteredLeafCount;
    const rowsItem = (): { label: string; value: string } => this.infiniteModel
      ? { label: this.t('rows', 'Rows'), value: this.infiniteModel.isLastRowKnown() ? this.getDisplayedRowCount().toLocaleString() : `${this.infiniteModel.getLoadedNodes().length.toLocaleString()}+` }
      : { label: this.t('rows', 'Rows'), value: total!.toLocaleString() };
    const sel = this.getSelectedNodes().length;
    if (cfg === true) {
      const items: Array<{ label: string; value: string }> = [rowsItem()];
      if (filtered != null && filtered !== total) items.push({ label: this.t('filtered', 'Filtered'), value: filtered.toLocaleString() });
      if (sel) items.push({ label: this.t('selected', 'Selected'), value: sel.toLocaleString() });
      if (this.pending.size) items.push({ label: this.t('pendingEdits', 'Pending edits'), value: String(this.pending.size) });
      for (const p of this.hooks.statusBarItems) items.push(...p());
      this.destroyStatusComps();
      this.eStatus.replaceChildren(...items.map(item));
      return;
    }
    // statusBar: { statusPanels: [...] } — chosen panels, in order, aligned left / center / right
    const panels = (cfg as { statusPanels?: StatusPanelDef[] }).statusPanels ?? [];
    if (this.statusConfig !== cfg && !sameShape(this.statusConfig, cfg)) {
      this.destroyStatusComps();
    }
    this.statusConfig = cfg;
    const boxes = { left: h('div', { class: 'agr-status-left' }), center: h('div', { class: 'agr-status-center' }), right: h('div', { class: 'agr-status-right' }) };
    let customIndex = 0;
    this.statusByKey.clear();
    for (const p of panels) {
      const box = boxes[p.align ?? 'left'];
      const name = p.statusPanel;
      const key = p.key ?? (typeof name === 'string' ? name : undefined);
      if (typeof name === 'function') {
        let comp = this.statusComps[customIndex];
        if (!comp) {
          comp = createComponent(name, { ...p.statusPanelParams, api: this as GridApi<T>, key }, 'status panel');
          this.statusComps[customIndex] = comp;
        }
        customIndex++;
        box.append(h('span', { class: 'agr-status-item agr-status-custom' }, [comp.element]));
        if (key) this.statusByKey.set(key, comp.instance ?? { getGui: () => comp!.element });
        continue;
      }
      if (key) {
        const before = box.childElementCount;
        const gui = () => Array.from(box.children).slice(before)[0] as HTMLElement | undefined ?? null;
        this.statusByKey.set(key, { key, statusPanel: name, getGui: gui });
      }
      if (name === 'agTotalRowCountComponent') box.append(item(rowsItem()));
      else if (name === 'agFilteredRowCountComponent' && filtered != null) box.append(item({ label: this.t('filtered', 'Filtered'), value: filtered.toLocaleString() }));
      else if (name === 'agTotalAndFilteredRowCountComponent' && filtered != null) box.append(item({ label: this.t('rows', 'Rows'), value: filtered === total ? total!.toLocaleString() : this.t('countOf', '{0} of {1}', [filtered, total!]) }));
      else if (name === 'agSelectedRowCountComponent' && sel) box.append(item({ label: this.t('selected', 'Selected'), value: sel.toLocaleString() }));
      else if (name === 'agAggregationComponent') for (const hook of this.hooks.statusBarItems) for (const it of hook()) box.append(item(it));
    }
    this.eStatus.replaceChildren(boxes.left, boxes.center, boxes.right);
    this.eStatus.classList.add('agr-status-panels');
  }

  private statusByKey = new Map<string, unknown>();
  /** A status bar panel by its key (statusPanels[].key): your component's instance, or a handle with getGui() for a built-in panel. */
  getStatusPanel<P = unknown>(key: string): P | undefined {
    return this.statusByKey.get(key) as P | undefined;
  }

  private destroyStatusComps(): void {
    for (const c of this.statusComps) c?.destroy();
    this.statusComps = [];
    this.statusConfig = null;
    this.eStatus.classList.remove('agr-status-panels');
  }

  private renderPaging(): void {
    const o = this.options;
    const panels = o.paginationPanels;
    const show = !!o.pagination && !this.infiniteModel && !o.suppressPaginationPanel && !(Array.isArray(panels) && panels.length === 0);
    this.ePaging.hidden = !show;
    if (!show) return;
    const total = this.clientModel.flat.length;
    const units = this.paginationUnits(this.clientModel.flat).length;
    const size = this.pageSize();
    const pages = this.paginationGetTotalPages();
    const fromUnit = units ? this.page * size : 0;
    const from = units ? this.paginationUnits(this.clientModel.flat).slice(0, fromUnit).reduce((n, u) => n + u.length, 0) + 1 : 0;
    const to = units ? from - 1 + this.displayed.length : 0;
    // paginationNumberFormatter: your formatting of the numbers in the panel
    const fmt = (v: number) => {
      if (o.paginationNumberFormatter) {
        try {
          return String(o.paginationNumberFormatter({ value: v, api: this as GridApi<T>, context: o.context }));
        } catch (err) {
          console.error('Aurum Grid: paginationNumberFormatter threw', err);
        }
      }
      return v.toLocaleString();
    };
    const btn = (name: string, label: string, disabled: boolean, fn: () => void) => {
      const b = h('button', { type: 'button', class: 'agr-icon-btn', 'aria-label': label, title: label, disabled }, [icon(name, 14)]);
      b.addEventListener('click', fn);
      return b;
    };
    type Panel = { type: 'pageSize' | 'rowSummary' | 'pageSummary' | 'pageNumbers'; suppressPageInput?: boolean; paginationPageSize?: number; paginationPageSizeSelector?: number[] | boolean };
    const list: Panel[] = (panels ?? ['pageSize', 'rowSummary', 'pageSummary']).map((p) => (typeof p === 'string' ? { type: p } : p) as Panel);
    const parts: HTMLElement[] = [];
    for (const p of list) {
      if (p.type === 'pageSize') {
        // paginationPageSizeSelector: a list of sizes, true (the defaults), or false (no selector); hidden with paginationAutoPageSize
        const opt = p.paginationPageSizeSelector ?? o.paginationPageSizeSelector;
        if (opt === false || o.paginationAutoPageSize) continue;
        const sizes = Array.isArray(opt) ? opt : [20, 50, 100, 500];
        const sel = h('select', { class: 'agr-input agr-page-size', 'aria-label': this.t('rowsPerPage', 'Rows per page') });
        for (const sz of Array.from(new Set([...sizes, size])).sort((a, b) => a - b)) sel.append(h('option', { value: String(sz), text: fmt(sz), selected: sz === size }));
        sel.addEventListener('change', () => this.setPaginationPageSize(Number(sel.value)));
        parts.push(h('label', { class: 'agr-inline-field agr-paging-page-size' }, [h('span', { text: this.t('pageSizeLabel', 'Page size:') }), sel]));
      } else if (p.type === 'rowSummary') {
        parts.push(h('span', { class: 'agr-paging-summary', text: this.t('pagingSummary', '{0} to {1} of {2}', [fmt(from), fmt(to), fmt(total)]) }));
      } else if (p.type === 'pageSummary') {
        let pageEl: HTMLElement;
        if (p.suppressPageInput) pageEl = h('span', { class: 'agr-paging-page', text: this.t('pageOf', 'Page {0} of {1}', [fmt(this.page + 1), fmt(pages)]) });
        else {
          const inp = h('input', { class: 'agr-input agr-paging-input', type: 'number', min: '1', max: String(pages), value: String(this.page + 1), 'aria-label': this.t('pageNumber', 'Page number') }) as HTMLInputElement;
          const go = () => {
            const n = Math.round(Number(inp.value));
            if (Number.isFinite(n)) this.paginationGoToPage(clamp(n, 1, pages) - 1);
          };
          inp.addEventListener('change', go);
          inp.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter') go();
          });
          // the translated "Page {0} of {1}" with the input in place of {0}
          const [before, after = ''] = this.t('pageOf', 'Page {0} of {1}', ['\u0000', fmt(pages)]).split('\u0000');
          pageEl = h('span', { class: 'agr-paging-page', title: this.t('pageOf', 'Page {0} of {1}', [fmt(this.page + 1), fmt(pages)]) }, [h('span', { text: before }), inp, h('span', { text: after })]);
        }
        parts.push(h('span', { class: 'agr-paging-nav' }, [
          btn('first', this.t('firstPage', 'First page'), this.page === 0, () => this.paginationGoToFirstPage()),
          btn('prev', this.t('previousPage', 'Previous page'), this.page === 0, () => this.paginationGoToPreviousPage()),
          pageEl,
          btn('next', this.t('nextPage', 'Next page'), this.page >= pages - 1, () => this.paginationGoToNextPage()),
          btn('last', this.t('lastPage', 'Last page'), this.page >= pages - 1, () => this.paginationGoToLastPage()),
        ]));
      } else if (p.type === 'pageNumbers') {
        // page number buttons: the first, the last, and a window around the current page
        const nums = new Set<number>([0, pages - 1]);
        for (let i = this.page - 2; i <= this.page + 2; i++) if (i >= 0 && i < pages) nums.add(i);
        const sorted = [...nums].sort((a, b) => a - b);
        const wrap = h('span', { class: 'agr-paging-numbers', role: 'group', 'aria-label': this.t('pages', 'Pages') });
        sorted.forEach((i, k) => {
          if (k && i - sorted[k - 1] > 1) wrap.append(h('span', { class: 'agr-paging-gap', text: '…', 'aria-hidden': 'true' }));
          const b = h('button', { type: 'button', class: `agr-btn agr-paging-number${i === this.page ? ' agr-active' : ''}`, text: fmt(i + 1), 'aria-current': i === this.page ? 'page' : undefined, 'aria-label': this.t('goToPage', 'Page {0}', [fmt(i + 1)]) });
          b.addEventListener('click', () => this.paginationGoToPage(i));
          wrap.append(b);
        });
        parts.push(wrap);
      }
    }
    this.ePaging.replaceChildren(...parts);
  }

  /**
   * Show or clear the notice drawn over the grid. Community grids never show one; the Enterprise
   * licence module uses it during an expired trial or with an invalid key.
   */
  setWatermark(content: Array<Node | string> | null): void {
    const show = !!content?.length;
    this.eWatermark.hidden = !show;
    this.eRoot.classList.toggle('agr-unlicensed', show);
    this.eWatermark.replaceChildren(...(content ?? []));
  }

  /* ======================================================================
   * Destroy
   * ==================================================================== */

  destroy(): void {
    for (const it of this.toolbarItems.values()) it.destroy();
    this.toolbarItems.clear();
    try {
      this.formulaSource?.destroy?.();
    } catch (err) {
      console.error('Aurum Grid: formulaDataSource.destroy threw', err);
    }
    if (this.destroyed) return;
    registerRowNodeOwner(this, false);
    this.dispatch('gridPreDestroyed');
    this.stopEditing(true);
    this.cancelRowEdit();
    if (this.tooltipTimer) clearTimeout(this.tooltipTimer);
    this.hideTooltip();
    this.destroyed = true;
    for (const d of this.moduleDisposers.splice(0)) {
      try {
        d();
      } catch (err) {
        console.error('Aurum Grid: module dispose failed', err);
      }
    }
    for (const d of this.disposers.splice(0)) d();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.scrollRaf != null) caf(this.scrollRaf);
    if (this.asyncTimer) clearTimeout(this.asyncTimer);
    for (const t of this.flashTimers) clearTimeout(t);
    this.flashTimers.clear();
    this.formulaAssistCleanup?.();
    for (const u of this.qatUnsub.splice(0)) u();
    this.popups.destroy();
    this.rowDrag.destroy();
    this.infiniteModel?.destroy();
    for (const r of this.renderedRows.values()) this.destroyRowCells(r);
    this.renderedRows.clear();
    for (const el of this.pinnedComps) this.destroyCell(el);
    this.pinnedComps.clear();
    for (const e of this.headerCompCache.values()) e.handle.destroy();
    this.headerCompCache.clear();
    for (const f of this.customFilters.values()) f.handle.destroy();
    this.customFilters.clear();
    this.overlayComp?.destroy();
    this.overlayComp = null;
    for (const c of this.statusComps) c.destroy();
    this.statusComps = [];
    this.rowPool = [];
    this.events.clear();
    for (const set of Object.values(this.hooks)) (set as Set<unknown>).clear();
    this.eRoot.remove();
    this.popupLayer?.remove();
    this.themeStyleEl?.remove();
  }

  /** Listener count — exposed for leak tests. */
  listenerCount(): number {
    return this.events.count();
  }
}

/** Deep equality for option objects; functions count as equal when their source is the same (inline arrow functions). */
function sameShape(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a === 'function' && typeof b === 'function') return a.toString() === b.toString();
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || depth > 6) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => sameShape((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], depth + 1));
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b) || (a && typeof a === 'object') || (b && typeof b === 'object')) {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return (a ?? '') === (b ?? '') || (a != null && b != null && String(a) === String(b) && typeof a === typeof b);
}

function coerceSelect(raw: string, values?: unknown[]): unknown {
  if (!values) return raw;
  const hit = values.find((v) => String(v) === raw);
  return hit === undefined ? raw : hit;
}

function opSymbol(type: string): string {
  return ({ greaterThan: '>', lessThan: '<', greaterThanOrEqual: '>=', lessThanOrEqual: '<=', notEqual: '!=', equals: '' } as Record<string, string>)[type] ?? '';
}

function cssEscape(s: string): string {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/["\\]/g, '\\$&');
}

/** Create a grid inside `container`. Returns the grid API. */
export function createGrid<T = any>(container: HTMLElement, options: GridOptions<T>): Grid<T> {
  if (!container) throw new Error('Aurum Grid: createGrid requires a container element');
  return new Grid<T>(container, options);
}

export { RowNode, Column };
