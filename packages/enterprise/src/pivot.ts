import { aggregate, groupKeyOf, AUTO_GROUP_COL_ID, type AggFuncName, type ColDef, type ColGroupDef, type Column, type GridModule, type Grid } from '@aurum-grid/core';

export interface PivotValue {
  colId: string;
  aggFunc: AggFuncName;
  headerName?: string;
}

export interface PivotConfig {
  /** Row dimensions (fields/colIds) */
  rows: string[];
  /** Column dimension (pivot) fields */
  columns: string[];
  values: PivotValue[];
  /** Add a grand-total column per value */
  totals?: boolean;
}

export interface PivotResult {
  columnDefs: ColDef[];
  rowData: Array<Record<string, unknown>>;
  pivotKeys: string[];
}

type Getter = (row: any, colId: string) => unknown;

const SEP = ' | ';

/** Pure pivot computation (unit-tested). */
export function computePivot(
  rows: any[], config: PivotConfig, get: Getter = (r, k) => r?.[k], headerOf: (colId: string) => string = (c) => c,
  /** The bucket of a value (e.g. a date column's groupInterval: '2024-03'); default: the value itself. */
  keyOf?: (colId: string, value: unknown) => unknown,
): PivotResult {
  const pivotKeySet = new Set<string>();
  const buckets = new Map<string, { dims: unknown[]; cells: Map<string, unknown[][]> }>();
  const key = (k: string, row: unknown) => (keyOf ? keyOf(k, get(row, k)) : get(row, k));
  for (const row of rows) {
    const dims = config.rows.map((k) => key(k, row));
    const rk = dims.map((d) => String(d ?? '(Blanks)')).join('\u0001');
    const pk = config.columns.length ? config.columns.map((k) => String(key(k, row) ?? '(Blanks)')).join(SEP) : '';
    pivotKeySet.add(pk);
    let b = buckets.get(rk);
    if (!b) buckets.set(rk, (b = { dims, cells: new Map() }));
    let vals = b.cells.get(pk);
    if (!vals) b.cells.set(pk, (vals = config.values.map(() => [])));
    config.values.forEach((v, i) => vals![i].push(get(row, v.colId)));
  }
  const pivotKeys = [...pivotKeySet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const fieldFor = (pk: string, v: PivotValue) => `pivot_${pk}_${v.colId}_${v.aggFunc}`.replace(/[^A-Za-z0-9_]/g, '_');
  const columnDefs: ColDef[] = config.rows.map((k) => ({ field: k, headerName: headerOf(k), pinned: 'left' }));
  const multiValue = config.values.length > 1;
  for (const pk of pivotKeys) {
    for (const v of config.values) {
      const label = v.headerName ?? `${v.aggFunc}(${headerOf(v.colId)})`;
      columnDefs.push({
        colId: fieldFor(pk, v),
        field: fieldFor(pk, v),
        headerName: config.columns.length ? (multiValue ? `${pk} · ${label}` : pk) : label,
        type: 'numericColumn',
        aggFunc: v.aggFunc === 'avg' ? 'avg' : v.aggFunc === 'count' ? 'sum' : v.aggFunc,
      });
    }
  }
  if (config.totals !== false && config.columns.length) {
    for (const v of config.values) {
      columnDefs.push({ colId: `total_${v.colId}_${v.aggFunc}`, field: `total_${v.colId}_${v.aggFunc}`, headerName: `Total ${v.aggFunc}(${headerOf(v.colId)})`, type: 'numericColumn', cellClass: 'agr-pivot-total', aggFunc: v.aggFunc === 'count' ? 'sum' : v.aggFunc === 'avg' ? 'avg' : v.aggFunc });
    }
  }
  const rowData = [...buckets.values()].map((b) => {
    const out: Record<string, unknown> = {};
    config.rows.forEach((k, i) => (out[k] = b.dims[i]));
    const totals = config.values.map(() => [] as unknown[]);
    for (const pk of pivotKeys) {
      const vals = b.cells.get(pk);
      config.values.forEach((v, i) => {
        out[fieldFor(pk, v)] = vals ? aggregate(v.aggFunc, vals[i]) : null;
        if (vals) for (const v of vals[i]) totals[i].push(v);
      });
    }
    if (config.totals !== false && config.columns.length) {
      config.values.forEach((v, i) => (out[`total_${v.colId}_${v.aggFunc}`] = aggregate(v.aggFunc, totals[i])));
    }
    return out;
  });
  return { columnDefs, rowData, pivotKeys };
}

interface PivotState {
  active: boolean;
  config: PivotConfig | null;
  saved: { columnDefs: unknown; rowData: unknown; columnState: unknown } | null;
  /** setPivotResultColumns: your own result columns instead of generated ones */
  resultDefs: Array<ColDef | ColGroupDef> | null;
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    setPivotMode(on: boolean, config?: PivotConfig): void;
    isPivotMode(): boolean;
    getPivotConfig(): PivotConfig | null;
    setPivotConfig(config: PivotConfig): void;
    getPivotColumns(): Column<T>[];
    setPivotColumns(colKeys: Array<string | Column<T>>): void;
    addPivotColumns(colKeys: Array<string | Column<T>>): void;
    removePivotColumns(colKeys: Array<string | Column<T>>): void;
    getValueColumns(): Column<T>[];
    setValueColumns(colKeys: Array<string | Column<T>>): void;
    addValueColumns(colKeys: Array<string | Column<T>>): void;
    removeValueColumns(colKeys: Array<string | Column<T>>): void;
    getPivotResultColumns(): Column<T>[] | null;
    setPivotResultColumns(colDefs: Array<ColDef<T> | ColGroupDef<T>> | null): void;
    getPivotResultColumn(pivotKeys: string[], valueColKey: string | Column<T>): Column<T> | null;
  }
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '_');

/**
 * Pivot mode as in AG Grid: rows grouped by the row group columns (with group rows and aggregation),
 * one column per pivot key path and value (nested column groups for several pivot columns),
 * optional pivot row totals and column group totals, pivot panel, limits and callbacks.
 */
export const PivotModule: GridModule = {
  name: 'PivotModule',
  install(grid: Grid<any>) {
    const st: PivotState = { active: false, config: null, saved: null, resultDefs: null };
    /** the user's columns while pivoting (the grid shows generated ones) */
    let orig: Column[] = [];
    const o = () => grid.options;
    const colOf = (k: string | Column) => (typeof k === 'string' ? orig.find((c) => c.colId === k) ?? grid.getColumn(k) : k);
    const idOf = (k: string | Column) => (typeof k === 'string' ? k : k.colId);

    /** Source columns (originals while pivoting, else the grid's). */
    const source = () => (st.active ? orig : grid.getColumns());

    const configFromColumns = (): PivotConfig => {
      const cols = source();
      const rows = cols.filter((c) => c.rowGroupActive).sort((a, b) => (a.rowGroupIndex ?? 0) - (b.rowGroupIndex ?? 0)).map((c) => c.colId);
      const pivots = cols.filter((c) => c.pivotActive).sort((a, b) => (a.pivotIndex ?? 0) - (b.pivotIndex ?? 0)).map((c) => c.colId);
      const values = cols.filter((c) => c.aggFunc && (typeof c.aggFunc === 'string')).sort((a, b) => (a.valueIndex ?? 0) - (b.valueIndex ?? 0)).map((c) => ({ colId: c.colId, aggFunc: c.aggFunc as AggFuncName }));
      return { rows, columns: pivots, values, totals: st.config?.totals };
    };

    const apply = () => {
      if (!st.config || !st.saved) return;
      const cfg = st.config;
      const data = st.saved.rowData as any[];
      const byId = new Map(orig.map((c) => [c.colId, c]));
      // colDef.groupHierarchy: a pivot column is replaced by its date parts (generated columns)
      const hierOf = (grid as unknown as { hierarchyColumnsFor?: (c: Column) => Column[] }).hierarchyColumnsFor;
      const pcols: string[] = cfg.columns.flatMap((id) => {
        const c = byId.get(id);
        if (!c || !hierOf) return [id];
        const parts = hierOf.call(grid, c);
        for (const h of parts) byId.set(h.colId, h);
        return parts.map((h) => h.colId);
      });
      const keyLabel = (level: number, key: string) => {
        const c = byId.get(pcols[level]) as (Column & { hierarchyPart?: string | null }) | undefined;
        return c?.hierarchyPart === 'formattedMonth' ? key.replace(/^\d{2} /, '') : key;
      };
      const value = (row: any, colId: string) => {
        const c = byId.get(colId);
        if (!c) return row?.[colId];
        const f = c.colDef.field;
        return c.colDef.valueGetter && typeof c.colDef.valueGetter === 'function'
          ? c.colDef.valueGetter({ data: row, colDef: c.colDef, column: c, api: grid, getValue: (k: string) => row?.[k] } as never)
          : f ? f.split('.').reduce((v: any, p) => v?.[p], row) : row?.[colId];
      };
      const keyOf = (colId: string, row: any) => {
        const c = byId.get(colId);
        const v = value(row, colId);
        return String(c?.colDef.groupInterval ? groupKeyOf(c, v) : c?.colDef.keyCreator ? c.colDef.keyCreator({ value: v } as never) : v ?? '');
      };
      // pivot key tree, sorted per level by pivotComparator / pivotSort (enableStrictPivotColumnOrder keeps it sorted)
      interface KeyNode { key: string; kids: Map<string, KeyNode> }
      const root: KeyNode = { key: '', kids: new Map() };
      const paths: string[][] = [];
      for (const row of data) {
        const path = pcols.map((k) => keyOf(k, row));
        paths.push(path);
        let n = root;
        for (const k of path) {
          let next = n.kids.get(k);
          if (!next) n.kids.set(k, (next = { key: k, kids: new Map() }));
          n = next;
        }
      }
      const sortKeys = (keys: string[], level: number) => {
        const c = byId.get(pcols[level]);
        const cmp = c?.colDef.pivotComparator ?? ((a: string, b: string) => a.localeCompare(b, undefined, { numeric: true }));
        const out = [...keys].sort(cmp);
        return c?.pivotSort === 'desc' ? out.reverse() : out;
      };
      const values = cfg.values;
      const single = values.length === 1 && !!o().removePivotHeaderRowWhenSingleValueColumn;
      const valueName = (v: PivotValue) => v.headerName ?? `${v.aggFunc}(${byId.get(v.colId)?.headerName ?? v.colId})`;
      const leafField = (path: string[], v: PivotValue) => safe(`pivot_${path.join('|')}_${v.colId}`);
      const groupTotalField = (path: string[], v: PivotValue) => safe(`pivotTotal_${path.join('|')}_${v.colId}`);
      const rowTotalField = (v: PivotValue) => safe(`pivotRowTotal_${v.colId}`);
      const procCol = (d: ColDef): ColDef => (o().processPivotResultColDef ? (o().processPivotResultColDef!(d), d) : d);
      const procGroup = (d: ColGroupDef): ColGroupDef => (o().processPivotResultColGroupDef ? (o().processPivotResultColGroupDef!(d), d) : d);
      const groupTotals = o().pivotColumnGroupTotals;
      const expandable = !!groupTotals && !o().suppressExpandablePivotGroups;
      const openLevels = o().pivotDefaultExpanded ?? 0;
      let leafCount = 0;
      const valueLeaf = (path: string[], v: PivotValue, header: string): ColDef => {
        leafCount++;
        const vc = byId.get(v.colId);
        return procCol({
          colId: leafField(path, v), field: leafField(path, v), headerName: header,
          aggFunc: v.aggFunc, type: 'numericColumn',
          valueFormatter: vc?.colDef.valueFormatter, cellDataType: vc?.colDef.cellDataType,
          pivotKeys: path, pivotValueColumn: vc ?? null,
          ...(expandable ? { columnGroupShow: 'open' as const } : {}),
        });
      };
      const build = (n: KeyNode, path: string[], level: number): Array<ColDef | ColGroupDef> => {
        const out: Array<ColDef | ColGroupDef> = [];
        for (const key of sortKeys([...n.kids.keys()], level)) {
          const child = n.kids.get(key)!;
          const p = [...path, key];
          if (level === pcols.length - 1) {
            if (single) out.push({ ...valueLeaf(p, values[0], keyLabel(level, key)), columnGroupShow: undefined });
            else out.push(procGroup({ groupId: safe(`pivotGroup_${p.join('|')}`), headerName: keyLabel(level, key), pivotKeys: p, children: values.map((v) => ({ ...valueLeaf(p, v, valueName(v)), columnGroupShow: undefined })) }));
          } else {
            const kids = build(child, p, level + 1);
            const children: Array<ColDef | ColGroupDef> = [...kids];
            if (groupTotals) {
              const totals = values.map((v): ColDef => {
                leafCount++;
                return procCol({ colId: groupTotalField(p, v), field: groupTotalField(p, v), headerName: `${keyLabel(level, key)} ${values.length > 1 ? valueName(v) : ''}`.trim(), aggFunc: v.aggFunc, type: 'numericColumn', cellClass: 'agr-pivot-total', pivotKeys: p, pivotValueColumn: byId.get(v.colId) ?? null, pivotTotalColumnIds: kids.flatMap(function ids(d: ColDef | ColGroupDef): string[] { return 'children' in d ? d.children.flatMap(ids) : [d.colId!]; }) });
              });
              if (expandable) for (const c of kids) (c as ColDef).columnGroupShow = 'open';
              if (groupTotals === 'before') children.unshift(...totals);
              else children.push(...totals);
            }
            out.push(procGroup({ groupId: safe(`pivotGroup_${p.join('|')}`), headerName: keyLabel(level, key), pivotKeys: p, children, openByDefault: expandable && (openLevels === -1 || level < openLevels) }));
          }
        }
        return out;
      };
      let resultDefs: Array<ColDef | ColGroupDef>;
      if (st.resultDefs) resultDefs = st.resultDefs;
      else if (pcols.length) resultDefs = build(root, [], 0);
      else resultDefs = values.map((v) => {
        leafCount++;
        const vc = byId.get(v.colId)!;
        return procCol({ ...vc.colDef, colId: v.colId, aggFunc: v.aggFunc, hide: false, rowGroup: false, pivot: false });
      });
      // pivotRowTotals: one total per value across every pivot key, 'before' or 'after' the pivot columns
      const rowTotals = o().pivotRowTotals ?? (cfg.totals ? 'after' : undefined);
      if (pcols.length && rowTotals) {
        const totals = values.map((v): ColDef => {
          leafCount++;
          return procCol({ colId: rowTotalField(v), field: rowTotalField(v), headerName: `Total ${valueName(v)}`, aggFunc: v.aggFunc, type: 'numericColumn', cellClass: 'agr-pivot-total', pivotKeys: [], pivotValueColumn: byId.get(v.colId) ?? null });
        });
        if (rowTotals === 'before') resultDefs = [...totals, ...resultDefs];
        else resultDefs = [...resultDefs, ...totals];
      }
      const max = o().pivotMaxGeneratedColumns;
      if (max != null && max >= 0 && leafCount > max) {
        grid.dispatch('pivotMaxColumnsExceeded' as never, { message: `Pivot would make ${leafCount} columns; the limit (pivotMaxGeneratedColumns) is ${max}.` } as never);
        return;
      }
      // row group columns stay (hidden; the auto group column shows them)
      const groupDefs: ColDef[] = cfg.rows.map((id, i) => {
        const c = byId.get(id);
        return { ...(c?.colDef ?? { field: id }), colId: id, rowGroup: true, rowGroupIndex: i, hide: true, pivot: false, aggFunc: undefined };
      });
      // each data row carries its value only under its own pivot keys (other pivot columns stay undefined)
      const rows = data.map((row, i) => {
        const out: Record<string, unknown> = { ...row };
        const path = paths[i];
        for (const v of values) {
          const val = value(row, v.colId);
          if (pcols.length) {
            out[leafField(path, v)] = val;
            if (groupTotals) for (let l = 1; l < path.length; l++) out[groupTotalField(path.slice(0, l), v)] = val;
            out[rowTotalField(v)] = val;
          } else out[v.colId] = val;
        }
        return out;
      });
      grid.options.pivotMode = true;
      grid.setColumnDefs([...groupDefs, ...resultDefs] as never);
      grid.setRowData(rows);
      if (!cfg.rows.length) grid.setGridOption('grandTotalRow' as never, (grid.options.grandTotalRow ?? 'top') as never);
      if (o().pivotSuppressAutoColumn && grid.getColumn(AUTO_GROUP_COL_ID)) grid.setColumnsVisible([AUTO_GROUP_COL_ID], false);
      grid.eRoot.classList.add('agr-pivot-mode');
      renderPanel();
    };

    const notify = (type: 'columnPivotChanged' | 'columnValueChanged' | 'columnRowGroupChanged', cols: Column[]) =>
      grid.dispatch(type as never, { columns: cols, column: cols.length === 1 ? cols[0] : null, source: 'api' } as never);

    const setPivots = (ids: string[]) => {
      for (const c of source()) {
        const i = ids.indexOf(c.colId);
        c.pivotActive = i >= 0;
        c.pivotIndex = i >= 0 ? i : null;
      }
      if (st.config) st.config = { ...st.config, columns: ids };
      if (st.active) apply();
      else if (grid.isServerSide()) grid.refreshModel();
      notify('columnPivotChanged', ids.map(colOf).filter(Boolean) as Column[]);
      renderPanel();
    };
    const setValues = (ids: string[]) => {
      for (const c of source()) {
        const i = ids.indexOf(c.colId);
        if (i >= 0) {
          c.aggFunc = c.aggFunc ?? ((c.colDef.defaultAggFunc as AggFuncName) || 'sum');
          c.valueActive = true;
          c.valueIndex = i;
        } else if (c.valueActive || (c.aggFunc && !c.rowGroupActive)) {
          c.valueActive = false;
          c.aggFunc = null;
          c.valueIndex = null;
        }
      }
      if (st.config) st.config = { ...st.config, values: ids.map((id) => ({ colId: id, aggFunc: (colOf(id)?.aggFunc as AggFuncName) ?? 'sum' })) };
      if (st.active) apply();
      else grid.refreshModel();
      notify('columnValueChanged', ids.map(colOf).filter(Boolean) as Column[]);
    };

    const api = {
      setPivotMode(on: boolean, config?: PivotConfig) {
        const was = st.active || (grid.isServerSide() && !!grid.options.pivotMode);
        // Server-side row model: the server pivots; the grid only sends pivotMode + pivotCols.
        if (grid.isServerSide()) {
          grid.options.pivotMode = on;
          grid.refreshModel();
          grid.moduleState.set('pivot', { active: on, config: st.config });
          if (was !== on) grid.dispatch('columnPivotModeChanged' as never, {} as never);
          return;
        }
        if (config) st.config = config;
        if (on && !st.active) {
          orig = grid.getColumns().slice();
          if (!st.config) st.config = configFromColumns();
          st.saved = { columnDefs: grid.getColumnDefs(), rowData: grid.getRowData(), columnState: grid.getColumnState() };
          st.active = true;
          apply();
        } else if (on && st.active) {
          apply();
        } else if (!on && st.active) {
          st.active = false;
          grid.options.pivotMode = false;
          grid.eRoot.classList.remove('agr-pivot-mode');
          grid.setColumnDefs(st.saved!.columnDefs as any);
          grid.setRowData(st.saved!.rowData as any[]);
          grid.applyColumnState({ state: st.saved!.columnState as any, applyOrder: true });
          st.saved = null;
          orig = [];
          renderPanel();
        }
        grid.moduleState.set('pivot', { active: st.active, config: st.config });
        grid.dispatch('columnRowGroupChanged', { source: 'pivot' });
        if (was !== on) grid.dispatch('columnPivotModeChanged' as never, {} as never);
      },
      isPivotMode: () => (grid.isServerSide() ? !!grid.options.pivotMode : st.active),
      getPivotConfig: () => st.config,
      setPivotConfig(config: PivotConfig) {
        st.config = config;
        if (st.active) apply();
        grid.moduleState.set('pivot', { active: st.active, config: st.config });
      },
      getPivotColumns: () => source().filter((c) => c.pivotActive).sort((a, b) => (a.pivotIndex ?? 0) - (b.pivotIndex ?? 0)),
      setPivotColumns: (keys: Array<string | Column>) => setPivots(keys.map(idOf)),
      addPivotColumns: (keys: Array<string | Column>) => setPivots([...api.getPivotColumns().map((c) => c.colId), ...keys.map(idOf).filter((k) => !api.getPivotColumns().some((c) => c.colId === k))]),
      removePivotColumns: (keys: Array<string | Column>) => setPivots(api.getPivotColumns().map((c) => c.colId).filter((k) => !keys.map(idOf).includes(k))),
      getValueColumns: () => source().filter((c) => c.valueActive || (c.aggFunc && !c.isAutoGroup && !c.rowGroupActive && !c.colDef.pivotKeys)).sort((a, b) => (a.valueIndex ?? 0) - (b.valueIndex ?? 0)),
      setValueColumns: (keys: Array<string | Column>) => setValues(keys.map(idOf)),
      addValueColumns: (keys: Array<string | Column>) => setValues([...api.getValueColumns().map((c) => c.colId), ...keys.map(idOf).filter((k) => !api.getValueColumns().some((c) => c.colId === k))]),
      removeValueColumns: (keys: Array<string | Column>) => setValues(api.getValueColumns().map((c) => c.colId).filter((k) => !keys.map(idOf).includes(k))),
      getPivotResultColumns: () => (st.active ? grid.getColumns().filter((c) => c.colDef.pivotKeys) : null),
      setPivotResultColumns(colDefs: Array<ColDef | ColGroupDef> | null) {
        st.resultDefs = colDefs;
        if (st.active) apply();
      },
      getPivotResultColumn(pivotKeys: string[], valueColKey: string | Column) {
        const vid = idOf(valueColKey);
        return grid.getColumns().find((c) => {
          const k = c.colDef.pivotKeys;
          return !!k && !c.colDef.pivotTotalColumnIds && k.length === pivotKeys.length && k.every((x, i) => x === pivotKeys[i]) && (c.colDef.pivotValueColumn as Column | null)?.colId === vid;
        }) ?? null;
      },
    };
    Object.assign(grid, api);

    // gridOptions.pivotMode / pivot settings changed through setGridOption
    const onOptions = (patch: Record<string, unknown>) => {
      if ('pivotMode' in patch && !!patch.pivotMode !== api.isPivotMode()) api.setPivotMode(!!patch.pivotMode);
      else if (st.active && ['pivotRowTotals', 'pivotColumnGroupTotals', 'pivotDefaultExpanded', 'removePivotHeaderRowWhenSingleValueColumn', 'pivotMaxGeneratedColumns', 'suppressExpandablePivotGroups', 'processPivotResultColDef', 'processPivotResultColGroupDef'].some((k) => k in patch)) apply();
      if ('pivotPanelShow' in patch) renderPanel();
    };
    grid.hooks.optionsChanged.add(onOptions);

    /** The pivot panel (pivotPanelShow): the pivot columns as chips; drop a header on it to pivot by that column. */
    let panel: HTMLElement | null = null;
    const renderPanel = () => {
      const show = o().pivotPanelShow ?? 'never';
      const visible = show === 'always' || (show === 'onlyWhenPivoting' && api.isPivotMode());
      if (!visible) {
        panel?.remove();
        panel = null;
        return;
      }
      if (!panel) {
        panel = document.createElement('div');
        panel.className = 'agr-pivot-panel';
        panel.setAttribute('role', 'toolbar');
        panel.setAttribute('aria-label', grid.t('pivotColumnsPanel', 'Pivot columns'));
        panel.addEventListener('dragover', (e) => e.preventDefault());
        panel.addEventListener('drop', (e) => {
          e.preventDefault();
          const id = e.dataTransfer?.getData('text/x-agr-col') || e.dataTransfer?.getData('text/plain');
          if (id && colOf(id)) api.addPivotColumns([id]);
        });
        const groupPanel = grid.eRoot.querySelector('.agr-group-panel');
        if (groupPanel) groupPanel.after(panel);
        else grid.eMain.before(panel);
      }
      panel.replaceChildren();
      const label = document.createElement('span');
      label.className = 'agr-pivot-panel-label';
      label.textContent = grid.t('pivotColumnsPanel', 'Pivot columns');
      panel.append(label);
      const pivots = api.getPivotColumns();
      if (!pivots.length) {
        const empty = document.createElement('span');
        empty.className = 'agr-muted';
        empty.textContent = grid.t('dragHereToSetColumnLabels', 'Drag here to set column labels');
        panel.append(empty);
      }
      for (const c of pivots) {
        const chip = document.createElement('span');
        chip.className = 'agr-chip';
        chip.textContent = c.headerName;
        // pivotPanelSuppressSort: no sort toggle on the chips
        if (!o().pivotPanelSuppressSort) {
          chip.classList.add('agr-chip-sortable');
          chip.title = grid.t('sortPivotKeys', 'Click to sort the pivot keys');
          chip.addEventListener('click', () => {
            c.pivotSort = c.pivotSort === 'desc' ? 'asc' : 'desc';
            if (st.active) apply();
          });
          const ind = document.createElement('span');
          ind.className = 'agr-chip-sort';
          ind.textContent = c.pivotSort === 'desc' ? ' ↓' : ' ↑';
          chip.append(ind);
        }
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'agr-chip-remove';
        x.setAttribute('aria-label', grid.t('removeFromPivot', 'Remove {0} from pivot', [c.headerName]));
        x.textContent = '×';
        x.addEventListener('click', (e) => {
          e.stopPropagation();
          api.removePivotColumns([c.colId]);
        });
        chip.append(x);
        panel.append(chip);
      }
    };
    renderPanel();
    if (o().pivotMode && !grid.isServerSide()) queueMicrotask(() => {
      if (!grid.isDestroyed() && !st.active) api.setPivotMode(true);
    });
    return () => {
      grid.hooks.optionsChanged.delete(onOptions);
      panel?.remove();
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
