import { h, icon, buildFilterPanel, filterKindFor, type Grid, type GridModule, type AggFuncName } from '@aurum-grid/core';

export type ToolPanelId = 'columns' | 'filters';

export interface SideBarDef {
  toolPanels?: ToolPanelId[];
  defaultToolPanel?: ToolPanelId | null;
  position?: 'right' | 'left';
}

declare module '@aurum-grid/core' {
  interface GridOptions<T> {
    sideBar?: boolean | SideBarDef;
  }
  interface Grid<T> {
    openToolPanel(id: ToolPanelId): void;
    closeToolPanel(): void;
    getOpenedToolPanel(): ToolPanelId | null;
    setSideBarVisible(visible: boolean): void;
  }
}

const LABELS: Record<ToolPanelId, string> = { columns: 'Columns', filters: 'Filters' };
const AGGS: AggFuncName[] = ['sum', 'avg', 'min', 'max', 'count'];

/** Tool panels for columns (visibility, grouping, values, pivot) and filters. */
export const SideBarModule: GridModule = {
  name: 'SideBarModule',
  install(grid: Grid<any>) {
    const opt = grid.options.sideBar;
    const def: SideBarDef = opt === true ? {} : opt || {};
    const panels = def.toolPanels ?? ['columns', 'filters'];
    let open: ToolPanelId | null = def.defaultToolPanel ?? null;
    let visible = !!opt;
    const strip = h('div', { class: 'agr-side-tabs', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Tool panels' });
    const body = h('div', { class: 'agr-side-panel', role: 'tabpanel' });
    const root = h('div', { class: `agr-side-bar ${def.position === 'left' ? 'agr-side-left' : ''}` }, [body, strip]);
    let search = '';

    const columnsPanel = () => {
      const wrap = h('div', { class: 'agr-tool-columns' });
      const pivotAvailable = typeof (grid as any).setPivotMode === 'function';
      if (pivotAvailable) {
        const on = (grid as any).isPivotMode() as boolean;
        const sw = h('input', { type: 'checkbox', role: 'switch', checked: on, 'aria-label': 'Pivot mode' });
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
        wrap.append(h('label', { class: 'agr-switch-row' }, [sw, h('span', { text: 'Pivot mode' })]));
        if (on) {
          const cfg = (grid as any).getPivotConfig();
          wrap.append(h('p', { class: 'agr-muted agr-tool-note', text: `Rows: ${cfg.rows.join(', ') || '—'} · Columns: ${cfg.columns.join(', ') || '—'} · Values: ${cfg.values.map((v: { aggFunc: string; colId: string }) => `${v.aggFunc}(${v.colId})`).join(', ')}` }));
          return wrap;
        }
      }
      const q = h('input', { class: 'agr-input', type: 'search', placeholder: 'Search columns…', 'aria-label': 'Search columns' });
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
          const cb = h('input', { type: 'checkbox', checked: c.visible, 'aria-label': `Show ${c.headerName}` });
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
            const sel = h('select', { class: 'agr-input agr-tool-agg', 'aria-label': `Aggregation for ${c.headerName}` });
            sel.append(h('option', { value: '', text: 'No agg' }));
            for (const a of AGGS) sel.append(h('option', { value: a, text: a, selected: c.aggFunc === a }));
            sel.addEventListener('change', () => grid.applyColumnState({ state: [{ colId: c.colId, aggFunc: (sel.value || null) as AggFuncName | null }] }));
            items.push(sel);
          }
          list.append(h('div', { class: 'agr-tool-item', role: 'listitem' }, items));
        }
        if (!cols.length) list.append(h('p', { class: 'agr-muted', text: 'No columns match' }));
      };
      renderList();
      const groupCols = grid.getRowGroupColumns();
      wrap.append(q, list, h('div', { class: 'agr-tool-section', text: 'Row groups' }),
        groupCols.length ? h('div', { class: 'agr-tool-chips' }, groupCols.map((c) => {
          const x = h('button', { type: 'button', class: 'agr-chip-remove', 'aria-label': `Remove ${c.headerName} grouping` }, [icon('close', 11)]);
          x.addEventListener('click', () => grid.removeRowGroupColumn(c.colId));
          return h('span', { class: 'agr-chip' }, [h('span', { text: c.headerName }), x]);
        })) : h('p', { class: 'agr-muted agr-tool-note', text: 'Use the group button next to a column.' }));
      return wrap;
    };

    const filtersPanel = () => {
      const wrap = h('div', { class: 'agr-tool-filters' });
      for (const c of grid.getColumns().filter((c) => filterKindFor(c) && c.visible)) {
        const active = !!grid.getFilterModel()[c.colId];
        const det = h('details', { class: 'agr-tool-filter' });
        const sum = h('summary', {}, [h('span', { text: c.headerName }), active ? h('span', { class: 'agr-filter-ind', 'aria-label': 'Filtered' }, [icon('filter', 12)]) : '']);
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
      strip.replaceChildren(
        ...panels.map((id) => {
          const b = h('button', {
            type: 'button', role: 'tab', class: 'agr-side-tab', 'aria-selected': String(open === id), 'aria-controls': `${grid.gridId}-panel`,
            title: LABELS[id],
          }, [icon(id === 'columns' ? 'columns' : 'filter', 15), h('span', { class: 'agr-side-tab-label', text: LABELS[id] })]);
          b.addEventListener('click', () => {
            open = open === id ? null : id;
            render();
          });
          return b;
        }),
      );
      body.id = `${grid.gridId}-panel`;
      body.hidden = !open;
      if (open) {
        body.replaceChildren(h('div', { class: 'agr-side-title', text: LABELS[open] }), open === 'columns' ? columnsPanel() : filtersPanel());
      }
    };
    const api = {
      openToolPanel(id: ToolPanelId) {
        open = id;
        visible = true;
        render();
      },
      closeToolPanel() {
        open = null;
        render();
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
      root.remove();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
