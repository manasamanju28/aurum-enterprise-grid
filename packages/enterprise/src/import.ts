import type { ColDef } from '@aurum-grid/core';
import { readWorkbook, type WorkbookSheet, type XlsxCell } from './excel.js';

/* ------------------------------------------------------------------ *
 * Turning an uploaded CSV / XLSX file into a typed, editable grid and a
 * backend-ready JSON payload.
 * ------------------------------------------------------------------ */

export const IMPORT_LIMITS = {
  maxBytes: 10 * 1024 * 1024,
  maxRows: 50_000,
  maxColumns: 200,
};

export type ImportedType = 'number' | 'text' | 'date' | 'boolean';
export type ImportFileType = 'csv' | 'xlsx';

export interface ImportedColumn {
  field: string;
  headerName: string;
  sourceHeader: string;
  type: ImportedType;
}

export interface GridPayload {
  schemaVersion: 1;
  gridName: string;
  source: { fileName: string; fileType: ImportFileType; sheet: string | null; uploadedAt: string };
  rowCount: number;
  columnCount: number;
  columns: ImportedColumn[];
  rows: Array<Record<string, string | number | boolean | null>>;
}

export interface ImportedGrid {
  payload: GridPayload;
  columnDefs: ColDef[];
  rowData: Array<Record<string, string | number | boolean | null>>;
  warnings: string[];
}

export class ImportError extends Error {}

const RESERVED = new Set(['__proto__', 'prototype', 'constructor', 'hasownproperty', 'tostring', 'valueof', 'isprototypeof', 'propertyisenumerable', 'tolocalestring', '__definegetter__', '__definesetter__', '__lookupgetter__', '__lookupsetter__']);

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\uFEFF]/g;

/**
 * Turn arbitrary header cells into unique, safe field names while keeping readable labels.
 * "Unit price ($)" → unitPrice, "" → column3, "2024" → c2024, "__proto__" → proto_, duplicates → name_2.
 */
export function sanitizeHeaders(headers: unknown[]): Array<{ field: string; headerName: string; sourceHeader: string }> {
  const usedFields = new Set<string>();
  const usedLabels = new Map<string, number>();
  return headers.map((raw, i) => {
    const source = raw == null ? '' : String(raw);
    let label = source.replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!label) label = `Column ${i + 1}`;
    const seenLabel = usedLabels.get(label.toLowerCase()) ?? 0;
    usedLabels.set(label.toLowerCase(), seenLabel + 1);
    const headerName = seenLabel ? `${label} (${seenLabel + 1})` : label;
    const words = label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
    let field = words.map((w, k) => (k ? w[0].toUpperCase() + w.slice(1) : w[0].toLowerCase() + w.slice(1))).join('').slice(0, 64);
    if (!field) field = `column${i + 1}`;
    if (/^\d/.test(field)) field = `c${field}`;
    if (RESERVED.has(field.toLowerCase()) || RESERVED.has(label.toLowerCase())) field = `${field.replace(/^_+|_+$/g, '') || 'field'}_`;
    let unique = field;
    let n = 2;
    while (usedFields.has(unique.toLowerCase())) unique = `${field}_${n++}`;
    usedFields.add(unique.toLowerCase());
    return { field: unique, headerName, sourceHeader: source };
  });
}

const BOOL_TRUE = new Set(['true', 'yes', 'y']);
const BOOL_FALSE = new Set(['false', 'no', 'n']);
const NUM_RE = /^[-+]?[$£€¥]?\s*-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$|^[-+]?\.\d+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/;
const DMY = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

export function parseNumberLike(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.trim().replace(/\s/g, '');
  if (!s || !NUM_RE.test(s)) return null;
  const neg = s.startsWith('-') || /^[$£€¥]-/.test(s);
  const n = Number(s.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(n)) return null;
  return (neg ? -n : n) / (s.endsWith('%') ? 100 : 1);
}

function parseDateLike(v: unknown, dayFirst: boolean): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (ISO_DATE.test(s)) return s;
  const m = DMY.exec(s);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const day = dayFirst ? a : b;
    const month = dayFirst ? b : a;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${m[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return null;
}

/** Infer a column type from its values (blank values are ignored). */
export function inferColumnType(values: unknown[]): { type: ImportedType; dayFirst: boolean } {
  const present = values.filter((v) => v != null && String(v).trim() !== '');
  if (!present.length) return { type: 'text', dayFirst: true };
  const ratio = (fn: (v: unknown) => boolean) => present.filter(fn).length / present.length;
  if (present.every((v) => typeof v === 'boolean' || BOOL_TRUE.has(String(v).trim().toLowerCase()) || BOOL_FALSE.has(String(v).trim().toLowerCase()))
    && present.some((v) => typeof v === 'boolean' || /^(true|false|yes|no)$/i.test(String(v).trim()))) return { type: 'boolean', dayFirst: true };
  if (ratio((v) => parseNumberLike(v) != null) >= 0.95) return { type: 'number', dayFirst: true };
  // dd/mm vs mm/dd: if any first part > 12 it's day-first; if any second part > 12 it's month-first; default day-first (UK/EU)
  let dayFirst = true;
  for (const v of present) {
    const m = typeof v === 'string' ? DMY.exec(v.trim()) : null;
    if (m && Number(m[2]) > 12) dayFirst = false;
    if (m && Number(m[1]) > 12) {
      dayFirst = true;
      break;
    }
  }
  if (ratio((v) => parseDateLike(v, dayFirst) != null) >= 0.95) return { type: 'date', dayFirst };
  return { type: 'text', dayFirst };
}

function coerce(v: unknown, type: ImportedType, dayFirst: boolean): string | number | boolean | null {
  if (v == null || (typeof v === 'string' && v.trim() === '')) return null;
  switch (type) {
    case 'number':
      return parseNumberLike(v);
    case 'boolean':
      return typeof v === 'boolean' ? v : BOOL_TRUE.has(String(v).trim().toLowerCase());
    case 'date':
      return parseDateLike(String(v), dayFirst) ?? String(v);
    default: {
      const s = typeof v === 'string' ? v : String(v);
      return s.replace(CONTROL, '').slice(0, 10_000);
    }
  }
}

/** RFC 4180 CSV/TSV parser with delimiter detection (comma, semicolon, tab, pipe). */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const d = delimiter ?? detectDelimiter(src);
  const rows: string[][] = [];
  let field = '';
  let row: string[] = [];
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') q = false;
      else field += c;
    } else if (c === '"' && field === '') q = true;
    else if (c === d) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 10).join('\n');
  let best = ',';
  let bestScore = -1;
  for (const d of [',', ';', '\t', '|']) {
    const counts = sample.split('\n').filter(Boolean).map((l) => l.split(d).length - 1);
    if (!counts.length || counts[0] === 0) continue;
    const consistent = counts.filter((c) => c === counts[0]).length / counts.length;
    const score = counts[0] * consistent;
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** Blob → ArrayBuffer/text that also works where Blob#arrayBuffer is missing (older browsers, jsdom). */
export function blobToArrayBuffer(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error ?? new Error('Could not read the file'));
    r.readAsArrayBuffer(b);
  });
}

export async function blobToText(b: Blob): Promise<string> {
  if (typeof b.text === 'function') return b.text();
  return new TextDecoder().decode(await blobToArrayBuffer(b));
}

/** Decide the file type from its name and first bytes; rejects anything else. */
export async function detectFileType(file: Blob & { name?: string }): Promise<ImportFileType> {
  const name = (file.name ?? '').toLowerCase();
  const head = new Uint8Array(await blobToArrayBuffer(file.slice(0, 4)));
  const isZip = head[0] === 0x50 && head[1] === 0x4b;
  if (name.endsWith('.xlsx') || name.endsWith('.xlsm')) {
    if (!isZip) throw new ImportError('This .xlsx file is not a valid Excel workbook.');
    return 'xlsx';
  }
  if (name.endsWith('.xls')) throw new ImportError('Legacy .xls files are not supported. Save the file as .xlsx or .csv and try again.');
  if (name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.txt')) {
    if (isZip) throw new ImportError('This file looks like a workbook, not CSV. Rename it to .xlsx.');
    return 'csv';
  }
  throw new ImportError('Choose a .csv or .xlsx file.');
}

export interface InspectedFile {
  fileName: string;
  fileType: ImportFileType;
  sheets: WorkbookSheet[];
}

/** Read a CSV or XLSX upload. CSV is returned as a single sheet named after the file. */
export async function inspectFile(file: Blob & { name?: string }, limits = IMPORT_LIMITS): Promise<InspectedFile> {
  const fileName = (file.name ?? 'upload').replace(CONTROL, '').slice(0, 200);
  if (file.size === 0) throw new ImportError('The file is empty.');
  if (file.size > limits.maxBytes) throw new ImportError(`The file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${(limits.maxBytes / 1048576).toFixed(0)} MB.`);
  const fileType = await detectFileType(file);
  if (fileType === 'xlsx') {
    const sheets = await readWorkbook(await blobToArrayBuffer(file), { maxRows: limits.maxRows + 1 });
    if (!sheets.some((s) => s.header.length)) throw new ImportError('The workbook has no data.');
    return { fileName, fileType, sheets };
  }
  const text = await blobToText(file);
  if (text.includes('\u0000')) throw new ImportError('This file contains binary data and is not valid CSV.');
  const table = parseDelimited(text);
  if (!table.length) throw new ImportError('The CSV has no rows.');
  const [header, ...rows] = table;
  return { fileName, fileType, sheets: [{ name: fileName.replace(/\.(csv|tsv|txt)$/i, ''), header, rows }] };
}

export interface BuildOptions {
  fileName: string;
  fileType: ImportFileType;
  sheet?: string | null;
  gridName?: string;
  limits?: typeof IMPORT_LIMITS;
  now?: Date;
}

/** Build column definitions, typed rows and the backend payload from a header row + data rows. */
export function buildImportedGrid(header: unknown[], rows: XlsxCell[][] | string[][], o: BuildOptions): ImportedGrid {
  const limits = o.limits ?? IMPORT_LIMITS;
  const warnings: string[] = [];
  if (!header.length || header.every((h) => h == null || String(h).trim() === '')) throw new ImportError('The first row must contain column headers.');
  let width = header.length;
  if (width > limits.maxColumns) {
    warnings.push(`Only the first ${limits.maxColumns} of ${width} columns were imported.`);
    width = limits.maxColumns;
  }
  let data = rows.filter((r) => r.some((v) => v != null && String(v).trim() !== ''));
  if (data.length > limits.maxRows) {
    warnings.push(`Only the first ${limits.maxRows.toLocaleString()} of ${data.length.toLocaleString()} rows were imported.`);
    data = data.slice(0, limits.maxRows);
  }
  const ragged = data.filter((r) => r.length > header.length).length;
  if (ragged) warnings.push(`${ragged} row${ragged === 1 ? ' has' : 's have'} more cells than there are headers; extra cells were ignored.`);
  const heads = sanitizeHeaders(header.slice(0, width));
  const renamed = heads.filter((h) => h.headerName !== h.sourceHeader.trim()).length;
  if (renamed) warnings.push(`${renamed} blank, duplicate or unusual header${renamed === 1 ? ' was' : 's were'} renamed.`);
  const columns: ImportedColumn[] = [];
  const types = heads.map((h, i) => {
    const t = inferColumnType(data.map((r) => r[i]));
    columns.push({ ...h, type: t.type });
    return t;
  });
  let unparsed = 0;
  const rowData = data.map((r) => {
    const o2: Record<string, string | number | boolean | null> = Object.create(null);
    heads.forEach((h, i) => {
      const v = coerce(r[i], types[i].type, types[i].dayFirst);
      if (v == null && r[i] != null && String(r[i]).trim() !== '') unparsed++;
      o2[h.field] = v;
    });
    return { ...o2 };
  });
  if (unparsed) warnings.push(`${unparsed} value${unparsed === 1 ? '' : 's'} didn't match the column type and were left blank.`);
  const columnDefs: ColDef[] = columns.map((c) => {
    const distinct = new Set(rowData.map((r) => r[c.field])).size;
    const def: ColDef = { field: c.field, headerName: c.headerName, editable: true, sortable: true, resizable: true, floatingFilter: true, minWidth: 90 };
    if (c.type === 'number') Object.assign(def, { type: 'numericColumn', filter: 'number', cellEditor: 'number' });
    else if (c.type === 'date') Object.assign(def, { filter: 'date', cellEditor: 'date', type: 'dateColumn' });
    else if (c.type === 'boolean') Object.assign(def, { filter: 'boolean', cellEditor: 'checkbox', valueFormatter: (p: { value: unknown }) => (p.value == null ? '' : p.value ? 'Yes' : 'No') });
    else Object.assign(def, { filter: distinct <= 25 && rowData.length > 25 ? 'set' : 'text' });
    return def;
  });
  const gridName = (o.gridName ?? o.fileName.replace(/\.[^.]+$/, '')).replace(CONTROL, '').trim().slice(0, 120) || 'Imported grid';
  const payload: GridPayload = {
    schemaVersion: 1,
    gridName,
    source: { fileName: o.fileName, fileType: o.fileType, sheet: o.fileType === 'xlsx' ? o.sheet ?? null : null, uploadedAt: (o.now ?? new Date()).toISOString() },
    rowCount: rowData.length,
    columnCount: columns.length,
    columns,
    rows: rowData,
  };
  return { payload, columnDefs, rowData, warnings };
}

/** Refresh the payload rows (after edits) without changing schema metadata. */
export function withRows(payload: GridPayload, rows: Array<Record<string, unknown>>): GridPayload {
  const fields = payload.columns.map((c) => c.field);
  const clean = rows.map((r) => {
    const o: Record<string, string | number | boolean | null> = {};
    for (const f of fields) {
      const v = r[f];
      o[f] = v == null ? null : typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
    }
    return o;
  });
  return { ...payload, rows: clean, rowCount: clean.length };
}
