import { aggregate, groupKeyOf, type AggFuncName, type ColDef, type Column, type GridModule, type Grid } from '@aurum-grid/core';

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
        if (vals) totals[i].push(...vals[i]);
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
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    setPivotMode(on: boolean, config?: PivotConfig): void;
    isPivotMode(): boolean;
    getPivotConfig(): PivotConfig | null;
    setPivotConfig(config: PivotConfig): void;
  }
}

export const PivotModule: GridModule = {
  name: 'PivotModule',
  install(grid: Grid<any>) {
    const st: PivotState = { active: false, config: null, saved: null };
    let meta: { headers: Record<string, string>; fields: Record<string, string>; cols: Record<string, Column> } = { headers: {}, fields: {}, cols: {} };
    const apply = () => {
      if (!st.config || !st.saved) return;
      const source = st.saved.rowData as any[];
      const getter: Getter = (row, colId) => row?.[meta.fields[colId] ?? colId];
      // date columns with a groupInterval pivot by year / quarter / month… instead of by exact date
      const keyOf = (colId: string, v: unknown) => {
        const col = meta.cols[colId];
        return col?.colDef.groupInterval ? groupKeyOf(col, v) : v;
      };
      const res = computePivot(source, st.config, getter, (id) => meta.headers[id] ?? id, keyOf);
      grid.setColumnDefs(res.columnDefs as any);
      grid.setRowData(res.rowData);
      grid.eRoot.classList.add('agr-pivot-mode');
    };
    const api = {
      setPivotMode(on: boolean, config?: PivotConfig) {
        // Server-side row model: the server pivots; the grid only sends pivotMode + pivotCols.
        if (grid.isServerSide()) {
          grid.setGridOption('pivotMode', on);
          grid.moduleState.set('pivot', { active: on, config: st.config });
          return;
        }
        if (config) st.config = config;
        if (on && !st.active) {
          if (!st.config) {
            const groups = grid.getRowGroupColumns().map((c) => c.colId);
            const values = grid.getColumns().filter((c) => c.aggFunc && typeof c.aggFunc === 'string').map((c) => ({ colId: c.colId, aggFunc: c.aggFunc as AggFuncName }));
            const pivots = grid.getColumns().filter((c) => c.pivotActive).map((c) => c.colId);
            st.config = { rows: groups, columns: pivots, values };
          }
          meta = { headers: {}, fields: {}, cols: {} };
          for (const c of grid.getColumns()) {
            meta.headers[c.colId] = c.headerName;
            meta.cols[c.colId] = c;
            if (c.colDef.field) meta.fields[c.colId] = c.colDef.field;
          }
          st.saved = { columnDefs: grid.getColumnDefs(), rowData: grid.getRowData(), columnState: grid.getColumnState() };
          st.active = true;
          apply();
        } else if (on && st.active) {
          apply();
        } else if (!on && st.active) {
          st.active = false;
          grid.eRoot.classList.remove('agr-pivot-mode');
          grid.setColumnDefs(st.saved!.columnDefs as any);
          grid.setRowData(st.saved!.rowData as any[]);
          grid.applyColumnState({ state: st.saved!.columnState as any, applyOrder: true });
          st.saved = null;
        }
        grid.moduleState.set('pivot', { active: st.active, config: st.config });
        grid.dispatch('columnRowGroupChanged', { source: 'pivot' });
      },
      isPivotMode: () => (grid.isServerSide() ? !!grid.options.pivotMode : st.active),
      getPivotConfig: () => st.config,
      setPivotConfig(config: PivotConfig) {
        st.config = config;
        if (st.active) apply();
        grid.moduleState.set('pivot', { active: st.active, config: st.config });
      },
    };
    Object.assign(grid, api);
    return () => {
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
