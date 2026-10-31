/**
 * AI toolkit for the grid: let an LLM change grid state safely.
 *
 *  1. getStructuredSchema(grid)  → a JSON Schema built from what THIS grid allows
 *     (only sortable columns can be sorted, only groupable ones grouped…).
 *  2. Send it to any LLM with "structured output" / JSON mode, plus the user's request.
 *  3. applyAiGridState(grid, json) validates the reply against the schema and applies it.
 *     Anything outside the schema is rejected — the model cannot invent columns or actions.
 *
 * Masked (PII) columns are never offered with their values, so set-filter values are not leaked.
 * No dependencies: includes a small JSON-Schema validator for the subset we generate.
 */

export type JsonSchema = {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null' | Array<'string' | 'number' | 'null'>;
  description?: string;
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  anyOf?: JsonSchema[];
};

/** The structural subset of the grid API the toolkit uses (any Aurum Grid instance fits). */
export interface ToolkitGrid {
  getColumns(): Array<{
    colId: string; headerName: string; isNumeric?: boolean; masked?: boolean; sortable?: boolean;
    colDef: { filter?: unknown; enableRowGroup?: boolean; enableValue?: boolean; resizable?: boolean; hide?: boolean; lockVisible?: boolean; cellDataType?: string; type?: string | string[] };
  }>;
  getColumnState(): Array<{ colId: string; sort?: 'asc' | 'desc' | null; hide?: boolean; width?: number; rowGroup?: boolean; rowGroupIndex?: number | null; aggFunc?: unknown }>;
  applyColumnState(p: { state: Array<Record<string, unknown>>; defaultState?: Record<string, unknown> }): void;
  getFilterModel(): Record<string, unknown>;
  setFilterModel(m: Record<string, unknown> | null): void;
  getDistinctValues?(col: unknown): Array<{ value: unknown; label: string }>;
}

export type AiFeature = 'sort' | 'filter' | 'rowGroup' | 'aggregation' | 'columnVisibility' | 'columnSizing';

export interface StructuredSchemaOptions {
  exclude?: AiFeature[];
  /** Per-column extras: a description for the model, and whether to list set-filter values. */
  columns?: Record<string, { description?: string; includeSetValues?: boolean }>;
  /** Cap on listed values per column (large lists can overflow the model's context). Default 50. */
  maxSetValues?: number;
}

/** What the model may return. Every key is optional — only the parts it wants to change. */
export interface AiGridState {
  sort?: Array<{ colId: string; sort: 'asc' | 'desc' }>;
  filter?: Record<string, { type: 'set'; values: string[] } | { type: 'text'; operator: 'contains' | 'notContains' | 'equals' | 'startsWith' | 'endsWith'; value: string } | { type: 'number'; operator: 'equals' | 'notEqual' | 'greaterThan' | 'greaterThanOrEqual' | 'lessThan' | 'lessThanOrEqual' | 'inRange'; value: number; valueTo?: number }>;
  rowGroup?: string[];
  aggregation?: Array<{ colId: string; aggFunc: 'sum' | 'avg' | 'min' | 'max' | 'count' }>;
  hiddenColumns?: string[];
  columnWidths?: Array<{ colId: string; width: number }>;
}

const isFilterable = (c: ReturnType<ToolkitGrid['getColumns']>[number]) => c.colDef.filter !== false && c.colDef.filter != null;
const filterKind = (c: ReturnType<ToolkitGrid['getColumns']>[number]): 'set' | 'number' | 'text' =>
  c.colDef.filter === 'set' ? 'set' : c.isNumeric || c.colDef.filter === 'number' ? 'number' : 'text';

/** JSON Schema of the state changes this grid accepts right now. */
export function getStructuredSchema(grid: ToolkitGrid, opts: StructuredSchemaOptions = {}): JsonSchema {
  const ex = new Set(opts.exclude ?? []);
  const cols = grid.getColumns().filter((c) => !c.colId.startsWith('ag-Grid-') && c.colId !== 'agr-auto-group');
  const describe = (c: (typeof cols)[number]) => `${c.headerName}${opts.columns?.[c.colId]?.description ? ` — ${opts.columns[c.colId].description}` : ''}`;
  const ids = (list: typeof cols) => ({ type: 'string' as const, enum: list.map((c) => c.colId) });
  const props: Record<string, JsonSchema> = {};

  const sortable = cols.filter((c) => c.sortable !== false);
  if (!ex.has('sort') && sortable.length) {
    props.sort = {
      type: 'array', maxItems: 4, description: 'Sort order, first entry sorts first. Empty array clears sorting.',
      items: { type: 'object', additionalProperties: false, required: ['colId', 'sort'], properties: { colId: ids(sortable), sort: { type: 'string', enum: ['asc', 'desc'] } } },
    };
  }

  const filterable = cols.filter(isFilterable);
  if (!ex.has('filter') && filterable.length) {
    const fp: Record<string, JsonSchema> = {};
    for (const c of filterable) {
      const kind = filterKind(c);
      if (kind === 'set') {
        const wantValues = opts.columns?.[c.colId]?.includeSetValues !== false && !c.masked;
        const values = wantValues && grid.getDistinctValues ? grid.getDistinctValues(c).map((v) => String(v.value ?? '')).slice(0, opts.maxSetValues ?? 50) : undefined;
        fp[c.colId] = {
          type: 'object', additionalProperties: false, required: ['type', 'values'], description: describe(c),
          properties: { type: { const: 'set' }, values: { type: 'array', maxItems: 200, items: values?.length ? { type: 'string', enum: values } : { type: 'string', maxLength: 200 } } },
        };
      } else if (kind === 'number') {
        fp[c.colId] = {
          type: 'object', additionalProperties: false, required: ['type', 'operator', 'value'], description: describe(c),
          properties: {
            type: { const: 'number' },
            operator: { type: 'string', enum: ['equals', 'notEqual', 'greaterThan', 'greaterThanOrEqual', 'lessThan', 'lessThanOrEqual', 'inRange'] },
            value: { type: 'number' }, valueTo: { type: 'number' },
          },
        };
      } else if (!c.masked) {
        fp[c.colId] = {
          type: 'object', additionalProperties: false, required: ['type', 'operator', 'value'], description: describe(c),
          properties: { type: { const: 'text' }, operator: { type: 'string', enum: ['contains', 'notContains', 'equals', 'startsWith', 'endsWith'] }, value: { type: 'string', maxLength: 200 } },
        };
      }
    }
    props.filter = { type: 'object', additionalProperties: false, description: 'Column filters. An empty object clears all filters.', properties: fp };
  }

  const groupable = cols.filter((c) => c.colDef.enableRowGroup);
  if (!ex.has('rowGroup') && groupable.length) {
    props.rowGroup = { type: 'array', maxItems: 3, description: 'Columns to group rows by, outermost first. Empty array removes grouping.', items: ids(groupable) };
  }
  const values = cols.filter((c) => c.colDef.enableValue || c.isNumeric);
  if (!ex.has('aggregation') && values.length) {
    props.aggregation = {
      type: 'array', maxItems: 8, description: 'How numeric columns are totalled in groups.',
      items: { type: 'object', additionalProperties: false, required: ['colId', 'aggFunc'], properties: { colId: ids(values), aggFunc: { type: 'string', enum: ['sum', 'avg', 'min', 'max', 'count'] } } },
    };
  }
  const hideable = cols.filter((c) => !c.colDef.lockVisible);
  if (!ex.has('columnVisibility') && hideable.length) {
    props.hiddenColumns = { type: 'array', description: 'Columns to hide; every other column is shown.', items: ids(hideable) };
  }
  const sizable = cols.filter((c) => c.colDef.resizable !== false);
  if (!ex.has('columnSizing') && sizable.length) {
    props.columnWidths = {
      type: 'array', maxItems: 40,
      items: { type: 'object', additionalProperties: false, required: ['colId', 'width'], properties: { colId: ids(sizable), width: { type: 'integer', minimum: 40, maximum: 1200 } } },
    };
  }
  return {
    type: 'object', additionalProperties: false, properties: props,
    description: `Grid state changes. Columns: ${cols.map((c) => `${c.colId} (${c.headerName})`).join(', ')}. Include only the parts you want to change.`,
  };
}

/** Validates `value` against the JSON-Schema subset produced above. Returns a list of problems (empty = valid). */
export function validateJson(value: unknown, schema: JsonSchema, path = '$'): string[] {
  const errs: string[] = [];
  const t = schema.type;
  const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
  if (schema.const !== undefined && value !== schema.const) return [`${path} must be ${JSON.stringify(schema.const)}`];
  if (schema.anyOf) return schema.anyOf.some((s) => !validateJson(value, s, path).length) ? [] : [`${path} does not match any allowed shape`];
  if (t) {
    const actual = typeOf(value);
    const allowed = Array.isArray(t) ? t : [t];
    const ok = allowed.some((x) => x === actual || (x === 'number' && actual === 'integer'));
    if (!ok) return [`${path} must be ${allowed.join(' or ')}`];
  }
  if (schema.enum && !schema.enum.some((e) => e === value)) errs.push(`${path} must be one of ${schema.enum.slice(0, 12).map((e) => JSON.stringify(e)).join(', ')}${schema.enum.length > 12 ? '…' : ''}`);
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return [`${path} must be a finite number`];
    if (schema.minimum != null && value < schema.minimum) errs.push(`${path} must be ≥ ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errs.push(`${path} must be ≤ ${schema.maximum}`);
  }
  if (typeof value === 'string' && schema.maxLength != null && value.length > schema.maxLength) errs.push(`${path} is too long`);
  if (Array.isArray(value)) {
    if (schema.maxItems != null && value.length > schema.maxItems) errs.push(`${path} has more than ${schema.maxItems} items`);
    if (schema.items) value.forEach((v, i) => errs.push(...validateJson(v, schema.items!, `${path}[${i}]`)));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const o = value as Record<string, unknown>;
    const own = (obj: object | undefined, k: string) => !!obj && Object.prototype.hasOwnProperty.call(obj, k);
    for (const r of schema.required ?? []) if (!own(o, r)) errs.push(`${path}.${r} is required`);
    for (const [k, v] of Object.entries(o)) {
      const ps = own(schema.properties, k) ? schema.properties![k] : undefined;
      if (!ps) {
        if (schema.additionalProperties === false) errs.push(`${path}.${k} is not allowed`);
        continue;
      }
      errs.push(...validateJson(v, ps, `${path}.${k}`));
    }
  }
  return errs;
}

export interface ApplyResult { ok: boolean; errors: string[]; applied: string[] }

/** Validate an AI reply (object or JSON text) against the grid's schema and apply it. */
export function applyAiGridState(grid: ToolkitGrid, reply: AiGridState | string, opts: StructuredSchemaOptions = {}): ApplyResult {
  let state: unknown = reply;
  if (typeof reply === 'string') {
    try {
      state = JSON.parse(reply);
    } catch {
      return { ok: false, errors: ['The reply is not valid JSON'], applied: [] };
    }
  }
  const schema = getStructuredSchema(grid, opts);
  const errors = validateJson(state, schema);
  if (errors.length) return { ok: false, errors, applied: [] };
  const s = state as AiGridState;
  const applied: string[] = [];
  const colState: Record<string, Record<string, unknown>> = {};
  const touch = (id: string) => (colState[id] ??= { colId: id });
  const defaults: Record<string, unknown> = {};

  if (s.sort) {
    defaults.sort = null;
    s.sort.forEach((x, i) => Object.assign(touch(x.colId), { sort: x.sort, sortIndex: i }));
    applied.push(s.sort.length ? `sorted by ${s.sort.map((x) => `${x.colId} ${x.sort}`).join(', ')}` : 'cleared sorting');
  }
  if (s.rowGroup) {
    defaults.rowGroup = false;
    s.rowGroup.forEach((id, i) => Object.assign(touch(id), { rowGroup: true, rowGroupIndex: i }));
    applied.push(s.rowGroup.length ? `grouped by ${s.rowGroup.join(', ')}` : 'removed grouping');
  }
  if (s.aggregation) {
    for (const a of s.aggregation) touch(a.colId).aggFunc = a.aggFunc;
    if (s.aggregation.length) applied.push(`totals: ${s.aggregation.map((a) => `${a.aggFunc} of ${a.colId}`).join(', ')}`);
  }
  if (s.hiddenColumns) {
    const hide = new Set(s.hiddenColumns);
    for (const c of grid.getColumns()) if (!c.colDef.lockVisible) touch(c.colId).hide = hide.has(c.colId);
    applied.push(hide.size ? `hid ${[...hide].join(', ')}` : 'showed all columns');
  }
  if (s.columnWidths) {
    for (const w of s.columnWidths) touch(w.colId).width = w.width;
    if (s.columnWidths.length) applied.push('resized columns');
  }
  if (Object.keys(colState).length || Object.keys(defaults).length) {
    grid.applyColumnState({ state: Object.values(colState), defaultState: defaults });
  }
  if (s.filter) {
    const model: Record<string, unknown> = {};
    for (const [colId, f] of Object.entries(s.filter)) {
      if (f.type === 'set') model[colId] = { filterType: 'set', values: f.values };
      else if (f.type === 'text') model[colId] = { filterType: 'text', type: f.operator, filter: f.value };
      else model[colId] = { filterType: 'number', type: f.operator, filter: f.value, ...(f.valueTo != null ? { filterTo: f.valueTo } : {}) };
    }
    grid.setFilterModel(model);
    applied.push(Object.keys(model).length ? `filtered ${Object.keys(model).join(', ')}` : 'cleared filters');
  }
  return { ok: true, errors: [], applied };
}

/** The current state in the same shape (send it to the model so it can make relative changes). */
export function getAiGridState(grid: ToolkitGrid): AiGridState {
  const cs = grid.getColumnState();
  const out: AiGridState = {};
  const sorted = cs.filter((c) => c.sort).sort((a, b) => ((a as { sortIndex?: number }).sortIndex ?? 0) - ((b as { sortIndex?: number }).sortIndex ?? 0));
  if (sorted.length) out.sort = sorted.map((c) => ({ colId: c.colId, sort: c.sort as 'asc' | 'desc' }));
  const grouped = cs.filter((c) => c.rowGroup).sort((a, b) => (a.rowGroupIndex ?? 0) - (b.rowGroupIndex ?? 0));
  if (grouped.length) out.rowGroup = grouped.map((c) => c.colId);
  const hidden = cs.filter((c) => c.hide).map((c) => c.colId);
  if (hidden.length) out.hiddenColumns = hidden;
  const fm = grid.getFilterModel() as Record<string, { filterType?: string; values?: unknown[]; type?: string; filter?: unknown; filterTo?: number }>;
  const filter: NonNullable<AiGridState['filter']> = {};
  for (const [k, f] of Object.entries(fm)) {
    if (f.filterType === 'set') filter[k] = { type: 'set', values: (f.values ?? []).map(String) };
    else if (f.filterType === 'number') filter[k] = { type: 'number', operator: (f.type ?? 'equals') as never, value: Number(f.filter), ...(f.filterTo != null ? { valueTo: f.filterTo } : {}) };
    else if (f.filterType === 'text') filter[k] = { type: 'text', operator: (f.type ?? 'contains') as never, value: String(f.filter ?? '') };
  }
  if (Object.keys(filter).length) out.filter = filter;
  return out;
}
