import { h, icon, buildFilterPanel, filterKindFor, createComponent, type Column, type ColumnGroup, type ComponentHandle, type Grid, type GridApi, type GridComponent, type GridModule, type AggFuncName } from '@aurum-grid/core';

/** Built-in panel ids, and AG Grid's component names for them. */
export type ToolPanelId = 'columns' | 'filters' | 'filters-new';
type BuiltIn = 'agColumnsToolPanel' | 'agFiltersToolPanel' | 'agNewFiltersToolPanel';

/** Columns tool panel options (toolPanelParams of the columns panel). */
export interface ColumnsToolPanelParams {
  suppressRowGroups?: boolean;
  suppressValues?: boolean;
  suppressPivots?: boolean;
  suppressPivotMode?: boolean;
  suppressColumnFilter?: boolean;
  suppressColumnSelectAll?: boolean;
  suppressColumnExpandAll?: boolean;
  /** Start with column groups collapsed. */
  contractColumnSelection?: boolean;
}
/** Filters tool panel options (toolPanelParams of the filters panel). */
export interface FiltersToolPanelParams {
  suppressExpandAll?: boolean;
  suppressFilterSearch?: boolean;
}

/** A tool panel: a built-in one (toolPanel 'agColumnsToolPanel' / 'agFiltersToolPanel') or your own component. */
export interface ToolPanelDef {
  id: string;
  labelDefault: string;
  /** Locale key for the tab label (falls back to labelDefault). */
  labelKey?: string;
  /** A built-in icon name, e.g. 'columns', 'filter', 'chart'. */
  iconKey?: string;
  toolPanel?: GridComponent<ToolPanelParams> | BuiltIn | string;
  toolPanelParams?: Record<string, unknown> & (ColumnsToolPanelParams | FiltersToolPanelParams);
  /** Panel width in px (default 260), and the limits when the user drags its edge (min default 100). */
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  /** Render the panel in this element, outside the grid. */
  parent?: HTMLElement | null;
}

export interface ToolPanelParams {
  api: GridApi<any>;
  [key: string]: unknown;
}

export interface SideBarDef {
  toolPanels?: Array<ToolPanelId | string | ToolPanelDef>;
  /** Panel open at start; none → the side bar starts closed. */
  defaultToolPanel?: string | null;
  /** Start with the side bar hidden. */
  hiddenByDefault?: boolean;
  position?: 'right' | 'left';
  /** Hide the tab buttons (open panels from the API). */
  hideButtons?: boolean;
}

/** Fired while the user drags a tool panel's edge. */
export interface ToolPanelSizeChangedEvent {
  type: 'toolPanelSizeChanged';
  started: boolean;
  ended: boolean;
  width: number;
}

declare module '@aurum-grid/core' {
  interface GridOptions<T> {
    sideBar?: boolean | string | string[] | SideBarDef | null;
    /** Let columns be dragged from the columns tool panel onto the grid's header (showing them there). */
    allowDragFromColumnsToolPanel?: boolean;
  }
  interface Grid<T> {
    openToolPanel(id: ToolPanelId | string, parent?: HTMLElement): void;
    closeToolPanel(): void;
    getOpenedToolPanel(): string | null;
    isToolPanelShowing(): boolean;
    /** Your tool panel's component instance (e.g. to call its methods), once it has been opened. */
    getToolPanelInstance(id: string): unknown;
    /** Re-render the built-in panels and call refresh() on yours. */
    refreshToolPanel(): void;
    setSideBarVisible(visible: boolean): void;
    isSideBarVisible(): boolean;
    setSideBarPosition(position: 'left' | 'right'): void;
    /** The side bar in long form (SideBarDef), whichever form it was given in. */
    getSideBar(): SideBarDef | undefined;
  }
}

const AGGS: AggFuncName[] = ['sum', 'avg', 'min', 'max', 'count'];
const COLUMNS_DEF: ToolPanelDef = { id: 'columns', labelDefault: 'Columns', labelKey: 'columns', iconKey: 'columns', toolPanel: 'agColumnsToolPanel' };
const FILTERS_DEF: ToolPanelDef = { id: 'filters', labelDefault: 'Filters', labelKey: 'filters', iconKey: 'filter', toolPanel: 'agFiltersToolPanel' };
const NEW_FILTERS_DEF: ToolPanelDef = { id: 'filters-new', labelDefault: 'Filters', labelKey: 'filters', iconKey: 'filter', toolPanel: 'agNewFiltersToolPanel' };
const BY_KEY: Record<string, ToolPanelDef> = { columns: COLUMNS_DEF, filters: FILTERS_DEF, 'filters-new': NEW_FILTERS_DEF };

/** AG Grid's rules for the short forms of sideBar. */
export function parseSideBar(opt: unknown): SideBarDef | null {
  if (opt == null || opt === false) return null;
  const def = (k: string): ToolPanelDef => {
    const d = BY_KEY[k];
    if (!d) console.warn(`Aurum Grid: sideBar: unknown tool panel '${k}'`);
    return { ...(d ?? { id: k, labelDefault: k }) };
  };
  if (opt === true) return { toolPanels: [def('columns'), def('filters')], defaultToolPanel: 'columns' };
  if (typeof opt === 'string') return { toolPanels: [def(opt)], defaultToolPanel: opt };
  if (Array.isArray(opt)) return { toolPanels: opt.map((k) => def(String(k))) };
  const d = opt as SideBarDef;
  return { ...d, toolPanels: (d.toolPanels ?? [COLUMNS_DEF, FILTERS_DEF]).map((p) => (typeof p === 'string' ? def(p) : { ...p })) };
}

const kindOf = (p: ToolPanelDef): 'columns' | 'filters' | 'custom' => {
  const tp = p.toolPanel;
  if (tp === 'agColumnsToolPanel' || (tp == null && p.id === 'columns')) return 'columns';
  if (tp === 'agFiltersToolPanel' || tp === 'agNewFiltersToolPanel' || (tp == null && (p.id === 'filters' || p.id === 'filters-new'))) return 'filters';
  return 'custom';
};

const classesOf = (v: unknown): string[] => (typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : Array.isArray(v) ? v.map(String) : []);

/** Tool panels for columns (visibility, grouping, values, pivot) and filters, plus your own. */
export const SideBarModule: GridModule = {
  name: 'SideBarModule',
  install(grid: Grid<any>) {
    let def: SideBarDef | null = parseSideBar(grid.options.sideBar);
    let panels: ToolPanelDef[] = (def?.toolPanels as ToolPanelDef[] | undefined) ?? [];
    const customs = new Map<string, ComponentHandle>();
    const widths = new Map<string, number>();
    let open: string | null = def?.defaultToolPanel ?? null;
    let visible = !!def && !def.hiddenByDefault;
    let outside: HTMLElement | null = null; // openToolPanel(id, parent)
    const strip = h('div', { class: 'agr-side-tabs', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': grid.t('toolPanels', 'Tool panels') });
    const content = h('div', { class: 'agr-side-panel-content' });
    const handle = h('div', { class: 'agr-side-resize', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': grid.t('resizeToolPanel', 'Resize tool panel'), tabindex: '-1' });
    const body = h('div', { class: 'agr-side-panel', role: 'tabpanel' }, [handle, content]);
    const root = h('div', { class: 'agr-side-bar' }, [body, strip]);
    let search = '';
    let filterSearch = '';
    const collapsed = new Set<string>();

    const panelById = (id: string | null) => (id == null ? undefined : panels.find((p) => p.id === id));
    const label = (p: ToolPanelDef) => {
      if (p.labelKey === 'columns') return grid.t('columnsPanel', 'Columns');
      if (p.labelKey === 'filters') return grid.t('filtersPanel', 'Filters');
      const tr = grid.t.bind(grid); // your own labelKey, looked up like any locale key
      return p.labelKey ? tr(p.labelKey, p.labelDefault) : p.labelDefault;
    };
    const widthOf = (p: ToolPanelDef) => {
      const w = widths.get(p.id) ?? p.width ?? 260;
      return Math.min(p.maxWidth ?? Infinity, Math.max(p.minWidth ?? 100, w));
    };

    /* ---- columns panel ---- */
    const columnsPanel = (params: ColumnsToolPanelParams) => {
      const wrap = h('div', { class: 'agr-tool-columns' });
      const pivotAvailable = typeof (grid as any).setPivotMode === 'function';
      if (pivotAvailable && !params.suppressPivotMode) {
        const on = (grid as any).isPivotMode() as boolean;
        const sw = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': grid.t('pivotMode', 'Pivot mode') });
        sw.addEventListener('change', () => {
          if (sw.checked) {
            const text = grid.getColumns().filter((c) => filterKindFor(c) !== 'number' && c.visible);
            const groups = grid.getRowGroupColumns().map((c) => c.colId);
            const rows = groups.length ? groups : text.slice(0, 1).map((c) => c.colId);
            const pivotCol = text.find((c) => !rows.includes(c.colId));
            const values = grid.getColumns().filter((c) => filterKindFor(c) === 'number' && c.visible).slice(0, 2)
              .map((c) => ({ colId: c.colId, aggFunc: (typeof c.aggFunc === 'string' ? c.aggFunc : 'sum') as AggFuncName }));
            (grid as any).setPivotMode(true, { rows, columns: pivotCol ? [pivotCol.colId] : [], values });
          } else (grid as any).setPivotMode(false);
          render();
        });
        wrap.append(h('label', { class: 'agr-switch-row' }, [sw, h('span', { text: grid.t('pivotMode', 'Pivot mode') })]));
        if (on) {
          const cfg = (grid as any).getPivotConfig();
          wrap.append(h('p', { class: 'agr-muted agr-tool-note', text: `Rows: ${cfg.rows.join(', ') || '—'} · Columns: ${cfg.columns.join(', ') || '—'} · Values: ${cfg.values.map((v: { aggFunc: string; colId: string }) => `${v.aggFunc}(${v.colId})`).join(', ')}` }));
          return wrap;
        }
      }
      // columns hidden from this panel: their own flag, or any parent group's
      const shown = (c: Column<any>) => {
        if (c.colDef.suppressColumnsToolPanel) return false;
        for (let g = c.getOriginalParent(); g; g = g.getOriginalParent()) if (g.getColGroupDef().suppressColumnsToolPanel) return false;
        return true;
      };
      const all = () => grid.getColumns().filter(shown);
      const toggleable = () => all().filter((c) => !c.colDef.lockVisible);
      const head = h('div', { class: 'agr-tool-head' });
      if (!params.suppressColumnSelectAll) {
        const cb = h('input', { type: 'checkbox', class: 'agr-tool-select-all', 'aria-label': grid.t('selectAllColumns', 'Select all columns') });
        const cs = toggleable();
        cb.checked = cs.length > 0 && cs.every((c) => c.visible);
        cb.indeterminate = !cb.checked && cs.some((c) => c.visible);
        cb.addEventListener('change', () => grid.setColumnsVisible(toggleable().map((c) => c.colId), cb.checked));
        head.append(cb);
      }
      if (!params.suppressColumnFilter) {
        const q = h('input', { class: 'agr-input', type: 'search', placeholder: grid.t('searchColumnsEllipsis', 'Search columns…'), 'aria-label': grid.t('searchColumns', 'Search columns') });
        q.value = search;
        q.addEventListener('input', () => {
          search = q.value;
          renderList();
        });
        head.append(q);
      }
      if (head.childElementCount) wrap.append(head);
      const list = h('div', { class: 'agr-tool-list', role: 'list' });
      const dragOn = !!grid.options.allowDragFromColumnsToolPanel;
      const item = (c: Column<any>, depth: number) => {
        const cb = h('input', { type: 'checkbox', checked: c.visible, disabled: !!c.colDef.lockVisible, 'aria-label': grid.t('showColumn', 'Show {0}', [c.headerName]) });
        cb.addEventListener('change', () => grid.setColumnsVisible([c.colId], cb.checked));
        const items: Node[] = [cb, h('span', { class: 'agr-tool-name', text: c.headerName })];
        if (!params.suppressRowGroups) {
          const grouped = c.rowGroupActive;
          const groupBtn = h('button', {
            type: 'button', class: `agr-icon-btn ${grouped ? 'agr-active' : ''}`, 'aria-pressed': String(grouped),
            'aria-label': grouped ? grid.t('ungroupBy', 'Un-group by {0}', [c.headerName]) : grid.t('groupBy', 'Group by {0}', [c.headerName]),
            disabled: c.colDef.enableRowGroup === false || !!grid.options.treeData,
          }, [icon('group', 14)]);
          groupBtn.addEventListener('click', () => (grouped ? grid.uiUngroup(c.colId) : grid.uiGroupBy(c.colId)));
          items.push(groupBtn);
        }
        if (!params.suppressValues && filterKindFor(c) === 'number') {
          const sel = h('select', { class: 'agr-input agr-tool-agg', 'aria-label': grid.t('aggregationFor', 'Aggregation for {0}', [c.headerName]) });
          sel.append(h('option', { value: '', text: grid.t('noAgg', 'No agg') }));
          for (const a of (c.colDef.allowedAggFuncs as AggFuncName[] | undefined) ?? AGGS) sel.append(h('option', { value: a, text: grid.t(`agg_${a}`, a), selected: c.aggFunc === a }));
          sel.addEventListener('change', () => grid.applyColumnState({ state: [{ colId: c.colId, aggFunc: (sel.value || null) as AggFuncName | null }] }));
          items.push(sel);
        }
        const tpc = c.colDef.toolPanelClass;
        const extra = typeof tpc === 'function' ? classesOf(tpc({ colDef: c.colDef, column: c, api: grid as GridApi<any> })) : classesOf(tpc);
        const row = h('div', { class: ['agr-tool-item', ...extra].join(' '), role: 'listitem', 'data-col-id': c.colId, draggable: dragOn && !c.colDef.suppressMovable ? 'true' : undefined }, items);
        if (depth) row.style.paddingInlineStart = `${depth * 14}px`;
        if (dragOn) row.addEventListener('dragstart', (e) => {
          e.dataTransfer?.setData('application/x-agr-panel-col', c.colId);
          e.dataTransfer?.setData('text/plain', c.headerName);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        });
        return row;
      };
      const groupRow = (g: ColumnGroup<any>, depth: number, leaves: Column<any>[]) => {
        const gdef = g.getColGroupDef();
        const id = g.getGroupId();
        const isCollapsed = collapsed.has(id);
        const tw = h('button', { type: 'button', class: 'agr-icon-btn agr-tool-twisty', 'aria-expanded': String(!isCollapsed), 'aria-label': gdef.headerName ?? id }, [icon(isCollapsed ? 'chevronRight' : 'chevronDown', 12)]);
        tw.addEventListener('click', () => {
          if (collapsed.has(id)) collapsed.delete(id);
          else collapsed.add(id);
          renderList();
        });
        const free = leaves.filter((c) => !c.colDef.lockVisible);
        const cb = h('input', { type: 'checkbox', disabled: !free.length, 'aria-label': grid.t('showColumn', 'Show {0}', [gdef.headerName ?? id]) });
        cb.checked = free.length > 0 && free.every((c) => c.visible);
        cb.indeterminate = !cb.checked && free.some((c) => c.visible);
        cb.addEventListener('change', () => grid.setColumnsVisible(free.map((c) => c.colId), cb.checked));
        const tpc = gdef.toolPanelClass;
        const extra = typeof tpc === 'function' ? classesOf(tpc({ colDef: gdef, columnGroup: g, api: grid as GridApi<any> } as never)) : classesOf(tpc);
        const row = h('div', { class: ['agr-tool-item', 'agr-tool-group', ...extra].join(' '), role: 'listitem', 'data-group-id': id }, [tw, cb, h('span', { class: 'agr-tool-name', text: gdef.headerName ?? '' })]);
        if (depth) row.style.paddingInlineStart = `${depth * 14}px`;
        return row;
      };
      const renderList = () => {
        list.replaceChildren();
        const q = search.toLowerCase();
        const cols = all().filter((c) => c.headerName.toLowerCase().includes(q));
        const seen = new Set<string>();
        for (const c of cols) {
          // the group chain (outermost first) — groups shown once, in column order
          const chain: ColumnGroup<any>[] = [];
          for (let g = c.getOriginalParent(); g; g = g.getOriginalParent()) chain.unshift(g);
          let hidden = false;
          chain.forEach((g, i) => {
            if (hidden) return;
            const id = g.getGroupId();
            if (!seen.has(id)) {
              seen.add(id);
              list.append(groupRow(g, i, g.getLeafColumns().filter(shown)));
            }
            if (collapsed.has(id)) hidden = true;
          });
          if (!hidden) list.append(item(c, chain.length));
        }
        if (!cols.length) list.append(h('p', { class: 'agr-muted', text: grid.t('noColumnsMatch', 'No columns match') }));
      };
      renderList();
      wrap.append(list);
      if (!params.suppressRowGroups) {
        const groupCols = grid.getRowGroupColumns();
        wrap.append(h('div', { class: 'agr-tool-section', text: grid.t('rowGroups', 'Row groups') }),
          groupCols.length ? h('div', { class: 'agr-tool-chips' }, groupCols.map((c) => {
            const x = h('button', { type: 'button', class: 'agr-chip-remove', 'aria-label': grid.t('removeGrouping', 'Remove {0} grouping', [c.headerName]) }, [icon('close', 11)]);
            x.addEventListener('click', () => grid.uiUngroup(c.colId));
            // groupLockGroupColumns: locked group columns have no remove button
            const locked = grid.isGroupColumnLocked(c.colId);
            return h('span', { class: `agr-chip${locked ? ' agr-chip-locked' : ''}` }, locked ? [h('span', { text: c.headerName })] : [h('span', { text: c.headerName }), x]);
          })) : h('p', { class: 'agr-muted agr-tool-note', text: grid.t('useGroupButton', 'Use the group button next to a column.') }));
      }
      return wrap;
    };

    /* ---- filters panel ---- */
    const filtersPanel = (params: FiltersToolPanelParams) => {
      const wrap = h('div', { class: 'agr-tool-filters' });
      const listed = (c: Column<any>) => {
        if (c.colDef.suppressFiltersToolPanel) return false;
        for (let g = c.getOriginalParent(); g; g = g.getOriginalParent()) if (g.getColGroupDef().suppressFiltersToolPanel) return false;
        return !!filterKindFor(c) && c.visible;
      };
      const items: HTMLDetailsElement[] = [];
      const list = h('div', { class: 'agr-tool-filter-list' });
      const draw = () => {
        list.replaceChildren();
        items.length = 0;
        const q = filterSearch.toLowerCase();
        for (const c of grid.getColumns().filter(listed).filter((c) => c.headerName.toLowerCase().includes(q))) {
          const active = !!grid.getFilterModel()[c.colId];
          const det = h('details', { class: 'agr-tool-filter', 'data-col-id': c.colId }) as HTMLDetailsElement;
          const sum = h('summary', {}, [h('span', { text: c.headerName }), active ? h('span', { class: 'agr-filter-ind', 'aria-label': grid.t('filtered', 'Filtered') }, [icon('filter', 12)]) : '']);
          det.append(sum);
          det.addEventListener('toggle', () => {
            if (det.open && det.childElementCount === 1) det.append(buildFilterPanel(grid, c));
          });
          items.push(det);
          list.append(det);
        }
      };
      const head = h('div', { class: 'agr-tool-head' });
      if (!params.suppressExpandAll) {
        const btn = h('button', { type: 'button', class: 'agr-icon-btn agr-tool-expand-all', 'aria-label': grid.t('expandAll', 'Expand all') }, [icon('chevronDown', 12)]);
        btn.addEventListener('click', () => {
          const openAll = items.some((d) => !d.open);
          for (const d of items) d.open = openAll;
        });
        head.append(btn);
      }
      if (!params.suppressFilterSearch) {
        const q = h('input', { class: 'agr-input', type: 'search', placeholder: grid.t('searchEllipsis', 'Search…'), 'aria-label': grid.t('searchFilters', 'Search filters') });
        q.value = filterSearch;
        q.addEventListener('input', () => {
          filterSearch = q.value;
          draw();
        });
        head.append(q);
      }
      if (head.childElementCount) wrap.append(head);
      draw();
      wrap.append(list);
      return wrap;
    };

    const render = () => {
      root.hidden = !visible || !def;
      root.classList.toggle('agr-side-left', def?.position === 'left');
      grid.eSideHost.style.order = def?.position === 'left' ? '-1' : '';
      grid.eRoot.classList.toggle('agr-has-side-bar', visible && !!def);
      strip.hidden = !!def?.hideButtons;
      strip.replaceChildren(
        ...panels.map((p) => {
          const b = h('button', {
            type: 'button', role: 'tab', class: 'agr-side-tab', 'aria-selected': String(open === p.id), 'aria-controls': `${grid.gridId}-panel`,
            title: label(p), 'data-panel': p.id,
          }, [icon(p.iconKey ?? (kindOf(p) === 'columns' ? 'columns' : kindOf(p) === 'filters' ? 'filter' : 'table'), 15), h('span', { class: 'agr-side-tab-label', text: label(p) })]);
          b.addEventListener('click', () => {
            const was = open;
            open = open === p.id ? null : p.id;
            outside = null;
            render();
            notify(was, 'toolPanelUi');
          });
          return b;
        }),
      );
      body.id = `${grid.gridId}-panel`;
      const current = panelById(open);
      body.hidden = !current;
      if (!current) return;
      body.style.width = `${widthOf(current)}px`;
      const target = outside ?? current.parent ?? null;
      if (target) {
        if (body.parentElement !== target) target.append(body);
      } else if (body.parentElement !== root) root.prepend(body);
      const kind = kindOf(current);
      const params = (current.toolPanelParams ?? {}) as ColumnsToolPanelParams & FiltersToolPanelParams;
      if (kind === 'columns') content.replaceChildren(h('div', { class: 'agr-side-title', text: label(current) }), columnsPanel(params));
      else if (kind === 'filters') content.replaceChildren(h('div', { class: 'agr-side-title', text: label(current) }), filtersPanel(params));
      else {
        // your panel is created once and kept, so its state survives closing and opening
        let comp = customs.get(current.id);
        const cp = { ...current.toolPanelParams, api: grid as GridApi<any> };
        if (!comp) {
          if (typeof current.toolPanel !== 'function' && typeof current.toolPanel !== 'object') {
            console.warn(`Aurum Grid: tool panel '${current.id}': toolPanel must be a component`);
            content.replaceChildren();
            return;
          }
          comp = createComponent(current.toolPanel as GridComponent<ToolPanelParams>, cp, 'tool panel');
          customs.set(current.id, comp);
        }
        content.replaceChildren(h('div', { class: 'agr-side-title', text: label(current) }), comp.element);
      }
    };
    const notify = (was: string | null, source: 'api' | 'toolPanelUi' | 'sideBarInitializing') => {
      if (was === open) return;
      if (was) grid.dispatch('toolPanelVisibleChanged' as never, { key: was, visible: false, source, switchingToolPanel: !!open } as never);
      if (open) grid.dispatch('toolPanelVisibleChanged' as never, { key: open, visible: true, source, switchingToolPanel: !!was } as never);
    };

    /* ---- resizing: drag the panel's inner edge ---- */
    handle.addEventListener('pointerdown', (e) => {
      const current = panelById(open);
      if (!current || e.button !== 0) return;
      e.preventDefault();
      const startX = e.clientX;
      const startW = widthOf(current);
      const left = def?.position === 'left';
      let last = startW;
      const fire = (started: boolean, ended: boolean) => grid.dispatch('toolPanelSizeChanged' as never, { started, ended, width: last } as never);
      fire(true, false);
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        widths.set(current.id, startW + (left ? dx : -dx));
        last = widthOf(current);
        body.style.width = `${last}px`;
        fire(false, false);
      };
      const up = () => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        fire(false, true);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    /* ---- allowDragFromColumnsToolPanel: drop a panel column onto the header ---- */
    const onDragOver = (e: DragEvent) => {
      if (!grid.options.allowDragFromColumnsToolPanel || !e.dataTransfer?.types.includes('application/x-agr-panel-col')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    };
    const onDrop = (e: DragEvent) => {
      const colId = e.dataTransfer?.getData('application/x-agr-panel-col');
      if (!grid.options.allowDragFromColumnsToolPanel || !colId) return;
      e.preventDefault();
      const cells = Array.from(grid.eHeader.querySelectorAll<HTMLElement>('.agr-header-cell[data-col-id]')).filter((c) => !c.closest('.agr-header-group-row'));
      const cols = grid.getColumns();
      let to = cols.length - 1;
      for (const cell of cells) {
        const r = cell.getBoundingClientRect();
        if (e.clientX < r.left + r.width / 2) {
          const i = cols.findIndex((c) => c.colId === cell.dataset.colId);
          if (i >= 0) {
            to = i;
            break;
          }
        }
      }
      const from = cols.findIndex((c) => c.colId === colId);
      if (from >= 0 && from < to) to--;
      grid.setColumnsVisible([colId], true);
      if (from !== to) grid.moveColumns([colId], to);
    };
    grid.eHeader.addEventListener('dragover', onDragOver);
    grid.eHeader.addEventListener('drop', onDrop);

    const api = {
      getToolPanelInstance: (id: string) => customs.get(id)?.instance ?? null,
      openToolPanel(id: ToolPanelId | string, parent?: HTMLElement) {
        if (!panelById(id)) {
          console.warn(`Aurum Grid: openToolPanel: no tool panel '${id}'`);
          return;
        }
        const was = open;
        open = id;
        outside = parent ?? null;
        render();
        notify(was, 'api');
      },
      closeToolPanel() {
        const was = open;
        open = null;
        outside = null;
        render();
        notify(was, 'api');
      },
      getOpenedToolPanel: () => open,
      isToolPanelShowing: () => !!open && visible && !!def,
      refreshToolPanel() {
        for (const c of customs.values()) {
          const p = panels.find((x) => customs.get(x.id) === c);
          (c.instance as { refresh?: (p: unknown) => unknown } | null)?.refresh?.({ ...p?.toolPanelParams, api: grid });
        }
        render();
      },
      setSideBarVisible(v: boolean) {
        visible = v;
        render();
      },
      isSideBarVisible: () => visible && !!def,
      setSideBarPosition(position: 'left' | 'right') {
        if (!def) return;
        def = { ...def, position };
        render();
      },
      getSideBar: () => (def ? { ...def, toolPanels: panels.map((p) => ({ ...p })) } : undefined),
    };
    Object.assign(grid, api);
    grid.eSideHost.append(root);
    render();
    if (open) notify(null, 'sideBarInitializing');
    const onOptions = (patch: Record<string, unknown>) => {
      if (!('sideBar' in patch)) return;
      def = parseSideBar(patch.sideBar);
      panels = (def?.toolPanels as ToolPanelDef[] | undefined) ?? [];
      for (const [id, c] of customs) if (!panelById(id)) {
        c.destroy();
        customs.delete(id);
      }
      const was = open;
      open = def?.defaultToolPanel ?? (open && panelById(open) ? open : null);
      visible = !!def && !def.hiddenByDefault;
      render();
      notify(was, 'api');
    };
    grid.hooks.optionsChanged.add(onOptions);
    const offs = ['displayedColumnsChanged', 'columnRowGroupChanged', 'columnVisible'].map((t) =>
      grid.addEventListener(t as never, () => kindOf(panelById(open) ?? FILTERS_DEF) === 'columns' && !body.contains(document.activeElement) && render()),
    );
    offs.push(grid.addEventListener('filterChanged', () => {
      if (kindOf(panelById(open) ?? COLUMNS_DEF) === 'filters' && !body.contains(document.activeElement)) render();
    }));
    return () => {
      offs.forEach((f) => f());
      grid.hooks.optionsChanged.delete(onOptions);
      grid.eHeader.removeEventListener('dragover', onDragOver);
      grid.eHeader.removeEventListener('drop', onDrop);
      for (const c of customs.values()) c.destroy();
      customs.clear();
      root.remove();
      body.remove();
      grid.eSideHost.style.order = '';
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
