/**
 * Show Values As (AG Grid ShowValuesAsModule): show a number as a share of a total without changing
 * the value itself. Built-in modes, per-column modes and precision through colDef.showValuesAsDef.
 */

export type ShowValuesAsBuiltIn = 'percentOfGrandTotal' | 'percentOfColumnTotal' | 'percentOfRowTotal' | 'percentOfParentRowTotal' | 'percentOfParentColumnTotal';

export interface ShowValuesAsTotals {
  grandTotal(): number | null;
  columnTotal(): number | null;
  parentTotal(): number | null;
  parentColumnTotal(): number | null;
  rowTotal(): number | null;
}

export interface ShowValuesAsModeDef {
  transform?: (params: ShowValuesAsTotals & { rawValue: unknown; aggValue: unknown; node: unknown; column: unknown; params: unknown; api: unknown; context?: unknown }) => unknown;
  defaultAggFunc?: string;
  params?: unknown;
  displayName?: string | (() => string);
  description?: string | (() => string);
  formatter?: (params: { value: unknown; showValuesAsType: string; rawValue: unknown; aggValue: unknown; precision?: number; notApplicable: boolean; node: unknown; column: unknown; colDef: unknown; data: unknown; api: unknown }) => string;
  transformedDataType?: string;
  applicability?: boolean | 'enabled' | 'inapplicable' | 'disabled' | 'hide' | ((params: { column: unknown; rowGroupActive?: boolean; treeData?: boolean; pivotActive?: boolean; api: unknown }) => boolean | 'enabled' | 'inapplicable' | 'disabled' | 'hide');
  ready?: (params: unknown) => boolean;
  menu?: (params: unknown) => unknown;
}

export interface ShowValuesAsDef {
  precision?: number;
  suppressHeaderIndicator?: boolean;
  modes?: Record<string, Partial<ShowValuesAsModeDef> | boolean | null | ((base: ShowValuesAsModeDef | undefined) => Partial<ShowValuesAsModeDef>)>;
}

const share = (total: () => number | null) => (p: { rawValue: unknown } & ShowValuesAsTotals) => {
  const v = typeof p.rawValue === 'bigint' ? Number(p.rawValue) : p.rawValue;
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const t = total.call(p);
  return t ? v / t : null;
};

/** The built-in modes (as AG Grid). Each returns a fraction; the default formatter shows it as a percentage. */
export const BUILT_IN_SVA_MODES: Record<ShowValuesAsBuiltIn, ShowValuesAsModeDef> = {
  percentOfGrandTotal: { displayName: '% of grand total', transform: (p) => share(() => p.grandTotal())(p), transformedDataType: 'number' },
  percentOfColumnTotal: { displayName: '% of column total', transform: (p) => share(() => p.columnTotal())(p), transformedDataType: 'number' },
  percentOfRowTotal: { displayName: '% of row total', transform: (p) => share(() => p.rowTotal())(p), transformedDataType: 'number' },
  percentOfParentRowTotal: { displayName: '% of parent row total', transform: (p) => share(() => p.parentTotal())(p), transformedDataType: 'number' },
  percentOfParentColumnTotal: { displayName: '% of parent column total', transform: (p) => share(() => p.parentColumnTotal())(p), transformedDataType: 'number' },
};

/** Older Aurum Grid names. */
const ALIASES: Record<string, string> = { percentOfParentTotal: 'percentOfParentRowTotal' };

export interface SvaSelection { type: string; params?: unknown; precision?: number }

/** 'name' | { type, params, precision } | null → selection (null for 'value' / nothing). */
export function normaliseShowValuesAs(v: unknown): SvaSelection | null {
  if (v == null || v === '' || v === 'value') return null;
  if (typeof v === 'string') return { type: ALIASES[v] ?? v };
  if (typeof v === 'object' && typeof (v as SvaSelection).type === 'string') {
    const s = v as SvaSelection;
    return s.type === 'value' ? null : { ...s, type: ALIASES[s.type] ?? s.type };
  }
  return null;
}

/** The modes a column offers: built-ins merged with colDef.showValuesAsDef.modes (false / null removes one). */
export function resolveModes(def: ShowValuesAsDef | null | undefined): Record<string, ShowValuesAsModeDef> {
  const out: Record<string, ShowValuesAsModeDef> = { ...BUILT_IN_SVA_MODES };
  for (const [name, m] of Object.entries(def?.modes ?? {})) {
    if (m === false || m === null) delete out[name];
    else if (m === true) out[name] = out[name] ?? {};
    else if (typeof m === 'function') out[name] = { ...out[name], ...m(out[name]) };
    else out[name] = { ...out[name], ...m };
  }
  return out;
}

export function modeLabel(name: string, mode: ShowValuesAsModeDef | undefined): string {
  const d = mode?.displayName;
  return typeof d === 'function' ? d() : d ?? name;
}
