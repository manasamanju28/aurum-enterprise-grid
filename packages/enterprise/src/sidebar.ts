import { h, icon, buildFilterPanel, filterKindFor, createComponent, type ComponentHandle, type Grid, type GridApi, type GridComponent, type GridModule, type AggFuncName } from '@aurum-grid/core';

export type ToolPanelId = 'columns' | 'filters';

/** Your own tool panel (AG Grid style: a component with getGui()). */
export interface ToolPanelDef {
  id: string;
  labelDefault: string;
  /** A built-in icon name, e.g. 'chart', 'history', 'sparkle'. */
  iconKey?: string;
  toolPanel: GridComponent<ToolPanelParams>;
  toolPanelParams?: Record<string, unknown>;
}

export interface ToolPanelParams {
  api: GridApi<any>;
  [key: string]: unknown;
}

export interface SideBarDef {
  toolPanels?: Array<ToolPanelId | ToolPanelDef>;
  defaultToolPanel?: string | null;
  position?: 'right' | 'left';
}

declare module '@aurum-grid/core' {
  interface GridOptions<T> {
    sideBar?: boolean | SideBarDef;
  }
  interface Grid<T> {
    openToolPanel(id: ToolPanelId | string): void;
    closeToolPanel(): void;
    getOpenedToolPanel(): string | null;
    /** Your tool panel's component instance (e.g. to call its methods), once it has been opened. */
    getToolPanelInstance(id: string): unknown;
    setSideBarVisible(visible: boolean): void;
  }
}

const AGGS: AggFuncName[] = ['sum', 'avg', 'min', 'max', 'count'];

/** Tool panels for columns (visibility, grouping, values, pivot) and filters. */
export const SideBarModule: GridModule = {
  name: 'SideBarModule',
  install(grid: Grid<any>) {
    const opt = grid.options.sideBar;
    const def: SideBarDef = opt === true ? {} : opt || {};
    const panels = def.toolPanels ?? ['columns', 'filters'];
    const idOf = (p: ToolPanelId | ToolPanelDef) => (typeof p === 'string' ? p : p.id);
    const customs = new Map<string, ComponentHandle>();
    let open: string | null = def.defaultToolPanel ?? null;
    let visible = !!opt;
    const strip = h('div', { class: 'agr-side-tabs', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': grid.t('toolPanels', 'Tool panels') });
    const body = h('div', { class: 'agr-side-panel', role: 'tabpanel' });
    const root = h('div', { class: `agr-side-bar ${def.position === 'left' ? 'agr-side-left' : ''}` }, [body, strip]);
    let search = '';

    const columnsPanel = () => {
      const wrap = h('div', { class: 'agr-tool-columns' });
      const pivotAvailable = typeof (grid as any).setPivotMode === 'function';
      if (pivotAvailable) {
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
      const q = h('input', { class: 'agr-input', type: 'search', placeholder: grid.t('searchColumnsEllipsis', 'Search columns…'), 'aria-label': grid.t('searchColumns', 'Search columns') });
      q.value = search;
      q.addEventListener('input', () => {
        search = q.value;
        renderList();
      });
      const list = h('div', { class: 'agr-tool-list', role: 'list' });
      const renderList = () => {
        list.replaceChildren();
        const cols = grid.getColumns().filter((c) => c.headerName.toLowerCase().includes(search.toLowerCase()));
        for (const c of cols) {
          const cb = h('input', { type: 'checkbox', checked: c.visible, 'aria-label': grid.t('showColumn', 'Show {0}', [c.headerName]) });
          cb.addEventListener('change', () => grid.setColumnsVisible([c.colId], cb.checked));
          const grouped = c.rowGroupActive;
          const groupBtn = h('button', {
            type: 'button', class: `agr-icon-btn ${grouped ? 'agr-active' : ''}`, 'aria-pressed': String(grouped),
            'aria-label': `${grouped ? 'Ungroup' : 'Group'} by ${c.headerName}`, title: grouped ? 'Remove row group' : 'Group rows by this column',
            disabled: c.colDef.enableRowGroup === false || !!grid.options.treeData,
          }, [icon('group', 14)]);
          groupBtn.addEventListener('click', () => (grouped ? grid.removeRowGroupColumn(c.colId) : grid.addRowGroupColumn(c.colId)));
          const items: Node[] = [cb, h('span', { class: 'agr-tool-name', text: c.headerName }), groupBtn];
          if (filterKindFor(c) === 'number') {
            const sel = h('select', { class: 'agr-input agr-tool-agg', 'aria-label': grid.t('aggregationFor', 'Aggregation for {0}', [c.headerName]) });
            sel.append(h('option', { value: '', text: grid.t('noAgg', 'No agg') }));
            for (const a of AGGS) sel.append(h('option', { value: a, text: a, selected: c.aggFunc === a }));
            sel.addEventListener('change', () => grid.applyColumnState({ state: [{ colId: c.colId, aggFunc: (sel.value || null) as AggFuncName | null }] }));
            items.push(sel);
          }
          list.append(h('div', { class: 'agr-tool-item', role: 'listitem' }, items));
        }
        if (!cols.length) list.append(h('p', { class: 'agr-muted', text: grid.t('noColumnsMatch', 'No columns match') }));
      };
      renderList();
      const groupCols = grid.getRowGroupColumns();
      wrap.append(q, list, h('div', { class: 'agr-tool-section', text: grid.t('rowGroups', 'Row groups') }),
        groupCols.length ? h('div', { class: 'agr-tool-chips' }, groupCols.map((c) => {
          const x = h('button', { type: 'button', class: 'agr-chip-remove', 'aria-label': grid.t('removeGrouping', 'Remove {0} grouping', [c.headerName]) }, [icon('close', 11)]);
          x.addEventListener('click', () => grid.removeRowGroupColumn(c.colId));
          return h('span', { class: 'agr-chip' }, [h('span', { text: c.headerName }), x]);
        })) : h('p', { class: 'agr-muted agr-tool-note', text: grid.t('useGroupButton', 'Use the group button next to a column.') }));
      return wrap;
    };

    const filtersPanel = () => {
      const wrap = h('div', { class: 'agr-tool-filters' });
      for (const c of grid.getColumns().filter((c) => filterKindFor(c) && c.visible)) {
        const active = !!grid.getFilterModel()[c.colId];
        const det = h('details', { class: 'agr-tool-filter' });
        const sum = h('summary', {}, [h('span', { text: c.headerName }), active ? h('span', { class: 'agr-filter-ind', 'aria-label': grid.t('filtered', 'Filtered') }, [icon('filter', 12)]) : '']);
        det.append(sum);
        det.addEventListener('toggle', () => {
          if (det.open && det.childElementCount === 1) det.append(buildFilterPanel(grid, c));
        });
        wrap.append(det);
      }
      return wrap;
    };

    const render = () => {
      root.hidden = !visible;
      grid.eRoot.classList.toggle('agr-has-side-bar', visible);
      const label = (p: ToolPanelId | ToolPanelDef) => (typeof p === 'string' ? (p === 'columns' ? grid.t('columnsPanel', 'Columns') : grid.t('filtersPanel', 'Filters')) : p.labelDefault);
      strip.replaceChildren(
        ...panels.map((p) => {
          const id = idOf(p);
          const iconName = typeof p === 'string' ? (p === 'columns' ? 'columns' : 'filter') : p.iconKey ?? 'table';
          const b = h('button', {
            type: 'button', role: 'tab', class: 'agr-side-tab', 'aria-selected': String(open === id), 'aria-controls': `${grid.gridId}-panel`,
            title: label(p), 'data-panel': id,
          }, [icon(iconName, 15), h('span', { class: 'agr-side-tab-label', text: label(p) })]);
          b.addEventListener('click', () => {
            open = open === id ? null : id;
            render();
          });
          return b;
        }),
      );
      body.id = `${grid.gridId}-panel`;
      body.hidden = !open;
      const current = panels.find((p) => idOf(p) === open);
      if (open && current) {
        if (typeof current === 'string') {
          body.replaceChildren(h('div', { class: 'agr-side-title', text: label(current) }), current === 'columns' ? columnsPanel() : filtersPanel());
        } else {
          // your panel is created once and kept, so its state survives closing and opening
          let comp = customs.get(current.id);
          const params = { ...current.toolPanelParams, api: grid as GridApi<any> };
          if (!comp) {
            comp = createComponent(current.toolPanel, params, 'tool panel');
            customs.set(current.id, comp);
          } else comp.refresh(params);
          body.replaceChildren(h('div', { class: 'agr-side-title', text: current.labelDefault }), comp.element);
        }
      }
    };
    const api = {
      getToolPanelInstance: (id: string) => customs.get(id)?.instance ?? null,
      openToolPanel(id: ToolPanelId | string) {
        const was = open;
        open = id;
        visible = true;
        render();
        if (was !== id) {
          if (was) grid.dispatch('toolPanelVisibleChanged' as never, { key: was, visible: false, source: 'api' } as never);
          grid.dispatch('toolPanelVisibleChanged' as never, { key: id, visible: true, source: 'api', switchingToolPanel: !!was } as never);
        }
      },
      closeToolPanel() {
        const was = open;
        open = null;
        render();
        if (was) grid.dispatch('toolPanelVisibleChanged' as never, { key: was, visible: false, source: 'api' } as never);
      },
      getOpenedToolPanel: () => open,
      setSideBarVisible(v: boolean) {
        visible = v;
        render();
      },
    };
    Object.assign(grid, api);
    grid.eSideHost.append(root);
    render();
    const offs = ['displayedColumnsChanged', 'columnRowGroupChanged', 'columnVisible'].map((t) =>
      grid.addEventListener(t as never, () => open === 'columns' && render()),
    );
    offs.push(grid.addEventListener('filterChanged', () => {
      if (open === 'filters' && !body.contains(document.activeElement)) render();
    }));
    return () => {
      offs.forEach((f) => f());
      for (const c of customs.values()) c.destroy();
      customs.clear();
      root.remove();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
