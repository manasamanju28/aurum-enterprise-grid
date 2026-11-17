/**
 * Cell data types (AG Grid): pre-defined types, inference from the row data, and dataTypeDefinitions.
 * A column's type decides its default filter, editor, formatting and parsing.
 */

export type BaseCellDataType = 'text' | 'number' | 'bigint' | 'boolean' | 'date' | 'dateString' | 'dateTime' | 'dateTimeString' | 'object';
export const BASE_DATA_TYPES: readonly BaseCellDataType[] = ['text', 'number', 'bigint', 'boolean', 'date', 'dateString', 'dateTime', 'dateTimeString', 'object'];

export interface ValueParserLiteParams { value: unknown; newValue: unknown; oldValue?: unknown; column?: unknown; colDef?: unknown; api?: unknown; context?: unknown }
export interface ValueFormatterLiteParams { value: unknown; column?: unknown; colDef?: unknown; node?: unknown; data?: unknown; api?: unknown; context?: unknown }

/** One entry of gridOptions.dataTypeDefinitions. */
export interface DataTypeDefinition {
  /** The pre-defined type underneath ('text', 'number', …). */
  baseDataType: BaseCellDataType;
  /** A pre-defined type, or another of your types. */
  extendsDataType: string;
  /** Used as colDef.valueParser unless the column has its own. */
  valueParser?: (params: ValueParserLiteParams) => unknown;
  /** Used as colDef.valueFormatter unless the column has its own. */
  valueFormatter?: (params: ValueFormatterLiteParams) => string;
  /** True when a value is of this type: used for inference, and to refuse values of another type. */
  dataTypeMatcher?: (value: unknown) => boolean;
  /** Column types (gridOptions.columnTypes keys) applied to columns of this type. */
  columnTypes?: string | string[];
  /** Add columnTypes to those of the type this extends (instead of replacing them). */
  appendColumnTypes?: boolean;
  /** Don't set the type's default filter / editor / formatting. */
  suppressDefaultProperties?: boolean;
  /** dateString / dateTimeString: string → Date and back. */
  dateParser?: (value: string | undefined) => Date | undefined;
  dateFormatter?: (value: Date | undefined) => string | undefined;
}
/** Overrides for a pre-defined type (no extendsDataType). */
export type CoreDataTypeDefinition = Omit<DataTypeDefinition, 'extendsDataType'>;
export type DataTypeDefinitions = Record<string, DataTypeDefinition | CoreDataTypeDefinition>;

/** A column's type, worked out. */
export interface ResolvedDataType {
  name: string;
  base: BaseCellDataType;
  valueParser?: DataTypeDefinition['valueParser'];
  valueFormatter?: DataTypeDefinition['valueFormatter'];
  dataTypeMatcher?: DataTypeDefinition['dataTypeMatcher'];
  columnTypes: string[];
  suppressDefaultProperties: boolean;
  dateParser: (value: string | undefined) => Date | undefined;
  dateFormatter: (value: Date | undefined) => string | undefined;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function formatDateTime(d: Date): string {
  return `${formatDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function parseDateString(v: string | undefined): Date | undefined {
  if (!v) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v.trim());
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0), Number(m[6] ?? 0));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const isValidDate = (v: unknown): v is Date => v instanceof Date && !Number.isNaN(v.getTime());

/** The pre-defined types' matchers (used for inference, in this order). */
const BUILT_IN_MATCHERS: Array<[BaseCellDataType, (v: unknown) => boolean]> = [
  ['number', (v) => typeof v === 'number'],
  ['bigint', (v) => typeof v === 'bigint'],
  ['boolean', (v) => typeof v === 'boolean'],
  ['dateTime', (v) => isValidDate(v) && (v.getHours() !== 0 || v.getMinutes() !== 0 || v.getSeconds() !== 0)],
  ['date', (v) => isValidDate(v)],
  ['dateString', (v) => typeof v === 'string' && ISO_DATE.test(v) && !!parseDateString(v)],
  ['dateTimeString', (v) => typeof v === 'string' && ISO_DATE_TIME.test(v) && !!parseDateString(v)],
  ['text', (v) => typeof v === 'string'],
  ['object', (v) => v != null && typeof v === 'object'],
];

/**
 * Infer a type from a sample value: your types' dataTypeMatcher first, then the pre-defined ones.
 * A value that matches nothing is 'object' (AG Grid).
 */
export function inferDataType(value: unknown, defs: DataTypeDefinitions | undefined): string | null {
  if (value == null) return null;
  for (const [name, def] of Object.entries(defs ?? {})) {
    if ((BASE_DATA_TYPES as readonly string[]).includes(name)) continue;
    try {
      if (def.dataTypeMatcher?.(value)) return name;
    } catch {
      /* a matcher that throws doesn't match */
    }
  }
  for (const [name, m] of BUILT_IN_MATCHERS) {
    const own = defs?.[name]?.dataTypeMatcher;
    if (own ? own(value) : m(value)) return name;
  }
  return 'object';
}

/** Follow extendsDataType down to a pre-defined type, layering the definitions (yours win). */
export function resolveDataType(name: string, defs: DataTypeDefinitions | undefined, warn: (msg: string) => void = () => undefined): ResolvedDataType | null {
  const chain: Array<DataTypeDefinition | CoreDataTypeDefinition> = [];
  let cur: string | undefined = name;
  const seen = new Set<string>();
  let base: BaseCellDataType | null = null;
  while (cur) {
    if (seen.has(cur)) {
      warn(`cellDataType '${name}': extendsDataType loops`);
      return null;
    }
    seen.add(cur);
    const d: DataTypeDefinition | CoreDataTypeDefinition | undefined = defs?.[cur];
    if ((BASE_DATA_TYPES as readonly string[]).includes(cur)) {
      if (d) chain.unshift(d);
      base = cur as BaseCellDataType;
      break;
    }
    if (!d) {
      warn(`cellDataType '${name}' is not in dataTypeDefinitions`);
      return null;
    }
    chain.unshift(d);
    cur = (d as DataTypeDefinition).extendsDataType;
  }
  if (!base) return null;
  const out: ResolvedDataType = {
    name, base, columnTypes: [], suppressDefaultProperties: false,
    dateParser: parseDateString,
    dateFormatter: (d) => (d ? (base === 'dateTimeString' ? formatDateTime(d) : formatDate(d)) : undefined),
  };
  for (const d of chain) {
    if (d.valueParser) out.valueParser = d.valueParser;
    if (d.valueFormatter) out.valueFormatter = d.valueFormatter;
    if (d.dataTypeMatcher) out.dataTypeMatcher = d.dataTypeMatcher;
    if (d.dateParser) out.dateParser = d.dateParser;
    if (d.dateFormatter) out.dateFormatter = d.dateFormatter;
    if (d.suppressDefaultProperties != null) out.suppressDefaultProperties = d.suppressDefaultProperties;
    if (d.columnTypes != null) {
      const ts = Array.isArray(d.columnTypes) ? d.columnTypes : d.columnTypes.split(',').map((s) => s.trim()).filter(Boolean);
      out.columnTypes = d.appendColumnTypes ? [...out.columnTypes, ...ts] : ts;
    }
  }
  return out;
}

/** The default display text for a value of a pre-defined type (null: use the grid's usual formatting). */
export function defaultTypeFormat(t: ResolvedDataType, value: unknown): string | null {
  if (value == null) return '';
  switch (t.base) {
    case 'date':
      return isValidDate(value) ? formatDate(value) : null;
    case 'dateTime':
      return isValidDate(value) ? formatDateTime(value) : null;
    case 'dateString':
    case 'dateTimeString': {
      if (typeof value !== 'string') return null;
      const d = t.dateParser(value);
      return d ? t.dateFormatter(d) ?? value : value;
    }
    default:
      return null;
  }
}
