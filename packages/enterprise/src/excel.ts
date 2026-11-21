import { downloadBlob, localIsoDate, type Grid, type GridModule, type BaseExportParams, type Column, type RowNode, type ExportCustomCell } from '@aurum-grid/core';
import { buildStyledXlsx, type ExcelStyle, type ExcelDataType, type XCell, type XRow, type XSheet } from './excel-writer.js';

/* ---------------- minimal ZIP (store) writer & reader ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(files: Array<{ name: string; data: Uint8Array }>): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, f.data.length, true);
    local.setUint32(22, f.data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, f.data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, f.data.length, true);
    cd.setUint32(24, f.data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + f.data.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const endRec = new DataView(new ArrayBuffer(22));
  endRec.setUint32(0, 0x06054b50, true);
  endRec.setUint16(8, files.length, true);
  endRec.setUint16(10, files.length, true);
  endRec.setUint32(12, cdSize, true);
  endRec.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(endRec.buffer)];
  const out = new Uint8Array(new ArrayBuffer(all.reduce((s, c) => s + c.length, 0)));
  let p = 0;
  for (const c of all) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

/** Refuse archives that would expand beyond this many bytes (zip-bomb guard). */
export const MAX_UNZIPPED_BYTES = 200 * 1024 * 1024;

/**
 * Decompress one entry, counting bytes as they arrive and stopping as soon as `limit` is passed.
 * The declared size in a ZIP header can lie; this never trusts it.
 */
async function inflateLimited(raw: Uint8Array, limit: number): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(raw.slice());
      c.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      throw new Error('This file expands to more data than it declares. It may be corrupt or malicious.');
    }
    chunks.push(value);
  }
  const outBytes = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    outBytes.set(c, o);
    o += c.length;
  }
  return outBytes;
}

export async function unzip(buf: Uint8Array, maxTotal = MAX_UNZIPPED_BYTES): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a ZIP/XLSX file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt ZIP central directory');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const usize = dv.getUint32(p + 24, true);
    total += usize;
    if (total > maxTotal) throw new Error('This file expands to more data than allowed. It may be corrupt or malicious.');
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen));
    const lnlen = dv.getUint16(lho + 26, true);
    const lelen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lelen;
    const raw = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot read compressed XLSX files');
      out.set(name, await inflateLimited(raw, Math.min(usize + 1024, maxTotal - (total - usize))));
    } else throw new Error(`Unsupported ZIP compression method ${method}`);
    p += 46 + nlen + elen + clen;
  }
  return out;
}

/* ---------------- XLSX writer ---------------- */

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // strip characters that are illegal in XML 1.0
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

export function colLetter(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export interface XlsxSheet {
  name: string;
  header: string[];
  rows: unknown[][];
  widths?: number[];
}

export function buildXlsx(sheets: XlsxSheet[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const sheetXml = (s: XlsxSheet) => {
    const lines: string[] = [];
    const cols = s.header.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(8, s.widths?.[i] ?? 14))}" customWidth="1"/>`).join('');
    const cell = (v: unknown, r: number, c: number, style = 0) => {
      const ref = `${colLetter(c)}${r}`;
      const st = style ? ` s="${style}"` : '';
      if (v == null || v === '') return `<c r="${ref}"${st}/>`;
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${st || ' s="2"'}><v>${v}</v></c>`;
      if (typeof v === 'boolean') return `<c r="${ref}" t="b"${st}><v>${v ? 1 : 0}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(v instanceof Date ? localIsoDate(v) : String(v))}</t></is></c>`;
    };
    lines.push(`<row r="1">${s.header.map((h, c) => cell(h, 1, c, 1)).join('')}</row>`);
    s.rows.forEach((row, ri) => lines.push(`<row r="${ri + 2}">${row.map((v, c) => cell(v, ri + 2, c)).join('')}</row>`));
    const lastRef = `${colLetter(Math.max(0, s.header.length - 1))}${s.rows.length + 1}`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<dimension ref="A1:${lastRef}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${cols}</cols><sheetData>${lines.join('')}</sheetData><autoFilter ref="A1:${lastRef}"/></worksheet>`;
  };
  const safeName = (n: string, i: number) => (n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`);
  const files = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(safeName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: 'xl/styles.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF1A1710"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE8C766"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) })),
  ];
  return zipStore(files.map((f) => ({ name: f.name, data: enc.encode(f.data) })));
}

/* ---------------- XLSX reader (first sheet) ---------------- */

export type XlsxCell = string | number | boolean | null;

export interface WorkbookSheet {
  name: string;
  header: string[];
  rows: XlsxCell[][];
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** Excel serial date (1900 system) → ISO date or date-time string. */
export function excelSerialToIso(serial: number): string {
  const ms = Math.round((serial - 25569) * 86_400_000);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial); // out of the date range: keep the number
  const iso = d.toISOString();
  return serial % 1 === 0 ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

/**
 * Read every worksheet in an .xlsx workbook (names in workbook order).
 * Handles shared strings, inline strings, booleans and date-formatted numbers.
 */
export async function readWorkbook(input: ArrayBuffer | Uint8Array, opts: { maxRows?: number } = {}): Promise<WorkbookSheet[]> {
  const files = await unzip(input instanceof Uint8Array ? input : new Uint8Array(input));
  const dec = new TextDecoder();
  const parse = (name: string) => {
    const f = files.get(name);
    if (!f) return null;
    const text = dec.decode(f);
    // Real workbooks never contain a DTD; refusing one blocks entity-expansion ("billion laughs") attacks.
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error(`The workbook part ${name} contains a DTD, which is not allowed`);
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error(`The workbook part ${name} is not valid XML`);
    return doc;
  };
  const byTag = (root: Document | Element, tag: string) => [...root.getElementsByTagName(tag)];
  const shared: string[] = [];
  const ss = parse('xl/sharedStrings.xml');
  if (ss) for (const si of byTag(ss, 'si')) shared.push(byTag(si, 't').filter((t) => t.parentElement?.tagName !== 'rPh').map((t) => t.textContent ?? '').join(''));
  // date styles
  const dateStyles = new Set<number>();
  const styles = parse('xl/styles.xml');
  if (styles) {
    const custom = new Map<number, string>();
    for (const nf of byTag(styles, 'numFmt')) custom.set(Number(nf.getAttribute('numFmtId')), nf.getAttribute('formatCode') ?? '');
    const xfs = byTag(styles, 'cellXfs')[0];
    if (xfs) byTag(xfs, 'xf').forEach((xf, i) => {
      const id = Number(xf.getAttribute('numFmtId') ?? 0);
      const code = custom.get(id) ?? '';
      if (BUILTIN_DATE_FORMATS.has(id) || (/[dmyh]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, '')) && !/^[#0.,%]+$/.test(code))) dateStyles.add(i);
    });
  }
  // sheet names → paths
  const wb = parse('xl/workbook.xml');
  const rels = parse('xl/_rels/workbook.xml.rels');
  const relTarget = new Map<string, string>();
  if (rels) for (const r of byTag(rels, 'Relationship')) relTarget.set(r.getAttribute('Id') ?? '', r.getAttribute('Target') ?? '');
  let entries: Array<{ name: string; path: string }> = [];
  if (wb) {
    entries = byTag(wb, 'sheet').map((s, i) => {
      const rid = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? '';
      let target = relTarget.get(rid) ?? `worksheets/sheet${i + 1}.xml`;
      target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
      return { name: s.getAttribute('name') ?? `Sheet${i + 1}`, path: `xl/${target}` };
    });
  }
  if (!entries.length) {
    entries = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort().map((path, i) => ({ name: `Sheet${i + 1}`, path }));
  }
  if (!entries.length) throw new Error('No worksheets found in this workbook.');
  const colIdx = (ref: string) => {
    const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };
  const maxRows = opts.maxRows ?? 1_000_000;
  return entries.map(({ name, path }) => {
    const sheet = parse(path);
    if (!sheet) return { name, header: [], rows: [] };
    const grid: XlsxCell[][] = [];
    let width = 0;
    let rowIndex = 0;
    for (const rowEl of byTag(sheet, 'row')) {
      const r = rowEl.getAttribute('r') ? Number(rowEl.getAttribute('r')) - 1 : rowIndex;
      rowIndex = r + 1;
      if (r > maxRows) break;
      const row: XlsxCell[] = [];
      let ci = 0;
      for (const c of byTag(rowEl, 'c')) {
        ci = c.getAttribute('r') ? colIdx(c.getAttribute('r')!) : ci;
        const t = c.getAttribute('t');
        const v = byTag(c, 'v')[0]?.textContent ?? null;
        let val: XlsxCell = null;
        if (t === 's') val = v != null ? shared[Number(v)] ?? '' : '';
        else if (t === 'inlineStr') val = byTag(c, 't').map((x) => x.textContent ?? '').join('');
        else if (t === 'b') val = v === '1';
        else if (t === 'str' || t === 'e') val = v ?? '';
        else if (v != null) {
          const n = Number(v);
          val = dateStyles.has(Number(c.getAttribute('s') ?? -1)) && Number.isFinite(n) ? excelSerialToIso(n) : n;
        }
        row[ci] = val;
        width = Math.max(width, ci + 1);
        ci++;
      }
      grid[r] = row;
    }
    const dense: XlsxCell[][] = [];
    for (let i = 0; i < grid.length; i++) dense.push(Array.from({ length: width }, (_, j) => grid[i]?.[j] ?? null));
    // drop trailing empty rows
    while (dense.length && dense[dense.length - 1].every((v) => v == null || v === '')) dense.pop();
    const [header = [], ...rows] = dense;
    return { name, header: header.map((h) => (h == null ? '' : String(h))), rows };
  });
}

/** First worksheet only (kept for compatibility). */
export async function readXlsx(input: ArrayBuffer | Uint8Array): Promise<{ header: string[]; rows: XlsxCell[][] }> {
  const [first] = await readWorkbook(input);
  return { header: first.header, rows: first.rows };
}

declare module '@aurum-grid/core' {
  interface Grid<T> {
    /** The workbook as a Blob (AG Grid getDataAsExcel). */
    getDataAsExcel(params?: ExcelExportParams): Blob;
    exportDataAsExcel(params?: ExcelExportParams): Uint8Array;
    /** One sheet's data, to combine with others in getMultipleSheetsAsExcel / exportMultipleSheetsAsExcel. */
    getSheetDataForExcel(params?: ExcelExportParams): string;
    getMultipleSheetsAsExcel(params: ExcelExportMultipleSheetParams): Blob;
    exportMultipleSheetsAsExcel(params: ExcelExportMultipleSheetParams): void;
    importExcel(file: Blob | ArrayBuffer, params?: { mode?: 'replace' | 'append' }): Promise<number>;
  }
}

/** A row of custom content (AG Grid ExcelRow). */
export interface ExcelRow {
  cells: Array<{ data?: { type?: ExcelDataType; value: string | null }; styleId?: string | string[]; mergeAcross?: number }>;
  height?: number;
  outlineLevel?: number;
  collapsed?: boolean;
  hidden?: boolean;
}

export interface ExcelHeaderFooterContent {
  value: string;
  /** The picture for &[Picture] in value. Sizes are pixels. */
  image?: { id: string; base64: string; imageType: 'jpg' | 'png' | 'gif'; altText?: string; width: number; height: number; recolor?: 'Grayscale' | 'Black & White' | 'Washout'; brightness?: number; contrast?: number };
  position?: 'Left' | 'Center' | 'Right';
  font?: { bold?: boolean; italic?: boolean; underline?: 'Single' | 'Double'; strikeThrough?: boolean; fontName?: string; size?: number; color?: string };
}

/** AG Grid ExcelImage. position.row / column are 1-based and default to the cell. Sizes are pixels. */
export interface ExcelImage {
  id: string;
  base64: string;
  imageType: 'jpg' | 'png' | 'gif';
  altText?: string;
  fitCell?: boolean;
  transparency?: number;
  rotation?: number;
  recolor?: 'Grayscale' | 'Sepia' | 'Washout';
  width?: number;
  height?: number;
  position?: { row?: number; rowSpan?: number; column?: number; colSpan?: number; offsetX?: number; offsetY?: number };
}

/** AG Grid ExcelExportParams. */
export interface ExcelExportParams extends BaseExportParams {
  author?: string;
  sheetName?: string | ((params: { api: unknown; context: unknown }) => string);
  /** Pixels, or a function of { column, index }. Default: the column's width in the grid. */
  columnWidth?: number | ((params: { column: Column | null; index: number }) => number);
  /** Pixels, or a function of { rowIndex }. */
  rowHeight?: number | ((params: { rowIndex: number }) => number | undefined);
  headerRowHeight?: number | ((params: { rowIndex: number }) => number | undefined);
  /** Write the rows as an Excel table. */
  exportAsExcelTable?: boolean | { name?: string; showFilterButton?: boolean; showRowStripes?: boolean; showColumnStripes?: boolean; highlightFirstColumn?: boolean; highlightLastColumn?: boolean };
  /** 'headers', a count, or a function of { node } (rows stay frozen while it returns true). */
  freezeRows?: 'headers' | number | ((params: { node: RowNode }) => boolean);
  /** 'pinned', a count, or a function of { column }. */
  freezeColumns?: 'pinned' | number | ((params: { column: Column }) => boolean);
  /** Default font size (points). */
  fontSize?: number;
  margins?: { top?: number; right?: number; bottom?: number; left?: number; header?: number; footer?: number };
  pageSetup?: { orientation?: 'Portrait' | 'Landscape'; pageSize?: string };
  headerFooterConfig?: { all?: { header?: ExcelHeaderFooterContent[]; footer?: ExcelHeaderFooterContent[] }; first?: { header?: ExcelHeaderFooterContent[]; footer?: ExcelHeaderFooterContent[] }; even?: { header?: ExcelHeaderFooterContent[]; footer?: ExcelHeaderFooterContent[] } };
  /** An image for a body cell (AG Grid addImageToCell); rowIndex is the 1-based sheet row. */
  addImageToCell?: (rowIndex: number, column: Column, value: string) => { image: ExcelImage; value?: string } | undefined;
  /** Don't group rows into an outline (row groups). */
  suppressRowOutline?: boolean;
  /** Don't outline the columns shown only when their group is open. */
  suppressColumnOutline?: boolean;
  /** 'expanded' (default), 'collapsed', or 'match' the grid. */
  rowGroupExpandState?: 'expanded' | 'collapsed' | 'match';
  /** Cells whose text starts with '=' become formulas. */
  autoConvertFormulas?: boolean;
  /** Kept for AG Grid compatibility (text is always written safely). */
  suppressTextAsCDATA?: boolean;
  mimeType?: string;
  prependContent?: ExcelRow[];
  appendContent?: ExcelRow[];
  getCustomContentBelowRow?: (params: { node: RowNode; api: unknown; context: unknown }) => ExcelRow[] | undefined;
}

export interface ExcelExportMultipleSheetParams {
  /** Sheets from getSheetDataForExcel. */
  data: string[];
  fileName?: string;
  author?: string;
  fontSize?: number;
  mimeType?: string;
}

const SHEET_MARK = 'aurum-xlsx-sheet:';

/** A Blob's bytes (Blob.arrayBuffer, or FileReader where it is missing). */
export function blobBytes(b: Blob): Promise<ArrayBuffer> {
  if (typeof b.arrayBuffer === 'function') return b.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(b);
  });
}
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Deep merge of excel styles (later wins). */
function mergeStyles(list: ExcelStyle[]): ExcelStyle | null {
  if (!list.length) return null;
  const out: Record<string, unknown> = {};
  for (const st of list) {
    for (const [k, v] of Object.entries(st)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const prev = (out[k] as Record<string, unknown> | undefined) ?? {};
        out[k] = k === 'borders' ? { ...prev, ...(v as object) } : { ...prev, ...(v as object) };
      } else out[k] = v;
    }
  }
  return out as unknown as ExcelStyle;
}

const classList = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(classList) : typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : []);

export const ExcelExportModule: GridModule = {
  name: 'ExcelExportModule',
  install(grid: Grid<any>) {
    const params = (p: ExcelExportParams = {}): ExcelExportParams => ({ ...(grid.options.defaultExcelExportParams as ExcelExportParams | undefined), ...p });
    /** One sheet: the grid's export rows, styled with excelStyles. */
    const sheetFor = (p: ExcelExportParams): XSheet => {
      const ctx = { api: grid, context: grid.options.context };
      const styles = (grid.options.excelStyles ?? []) as ExcelStyle[];
      const styleFor = (ids: string[]) => mergeStyles(styles.filter((st) => ids.includes(st.id)));
      const sheet = grid.buildExport(p as never, 'excel');
      const cols = sheet.columns;
      const rows: XRow[] = [];
      const px = (v: number | undefined) => (v == null ? undefined : Math.round(v * 0.75 * 100) / 100);
      const customRows = (content: unknown) => {
        if (typeof content === 'string') {
          rows.push({ cells: [{ type: 'String', value: content, style: null }] });
          return;
        }
        if (!Array.isArray(content)) return;
        for (const r of content as Array<ExcelRow | ExportCustomCell[]>) {
          const er: ExcelRow = Array.isArray(r) ? { cells: r as ExcelRow['cells'] } : r;
          const cells: Array<XCell | null> = [];
          for (const c of er.cells ?? []) {
            const ids = classList(c.styleId);
            cells.push({ type: (c.data?.type as ExcelDataType) ?? 'String', value: c.data?.value ?? '', style: styleFor(ids), mergeAcross: c.mergeAcross });
            for (let k = 0; k < (c.mergeAcross ?? 0); k++) cells.push(null);
          }
          rows.push({ cells, height: er.height, outlineLevel: er.outlineLevel, collapsed: er.collapsed, hidden: er.hidden });
        }
      };
      const images: NonNullable<XSheet['images']> = [];
      let headerRows = 0;
      let bodyStart = -1;
      let headerRowIndex = -1;
      let lastBody = -1;
      const expand = p.rowGroupExpandState ?? 'expanded';
      const hiddenByGrid = (n: RowNode) => {
        for (let q = n.footer ? n.sibling?.parent ?? null : n.parent; q; q = q.parent) if (!q.expanded) return true;
        return false;
      };
      for (const row of sheet.rows) {
        if (row.kind === 'custom') {
          customRows(row.custom);
          continue;
        }
        if (row.kind === 'groupHeader' || row.kind === 'header') {
          const idx = rows.length;
          const cells: Array<XCell | null> = row.cells.map((c) => {
            if (c.covered) return null;
            const ids = row.kind === 'header'
              ? ['header', ...classList(typeof c.column?.colDef.headerClass === 'function' ? (c.column.colDef.headerClass as (p: unknown) => unknown)({ colDef: c.column.colDef, column: c.column, ...ctx }) : c.column?.colDef.headerClass)]
              : ['headerGroup', ...classList(c.headerClass)];
            return { type: 'String', value: c.text, style: styleFor(ids), mergeAcross: c.mergeAcross };
          });
          const hh = typeof p.headerRowHeight === 'function' ? p.headerRowHeight({ rowIndex: idx }) : p.headerRowHeight;
          rows.push({ cells, height: px(hh) });
          headerRows = rows.length;
          if (row.kind === 'header') headerRowIndex = idx;
          continue;
        }
        // body row
        const node = row.node!;
        if (bodyStart < 0) bodyStart = rows.length;
        const rowIndex = rows.length;
        const cells: XCell[] = row.cells.map((c, ci) => {
          const col = c.column!;
          if (p.addImageToCell) {
            const res = p.addImageToCell(rowIndex + 1, col, c.text);
            if (res?.image) {
              const im = res.image;
              const pos = im.position ?? {};
              images.push({ id: im.id, base64: im.base64, imageType: im.imageType, altText: im.altText, fitCell: im.fitCell, transparency: im.transparency, rotation: im.rotation, recolor: im.recolor, width: im.width, height: im.height,
                row: (pos.row ?? rowIndex + 1) - 1, col: (pos.column ?? ci + 1) - 1, rowSpan: pos.rowSpan, colSpan: pos.colSpan, offsetX: pos.offsetX, offsetY: pos.offsetY });
              return { type: 'String', value: res.value ?? '', style: styleFor(['cell']) };
            }
          }
          const cp = { value: c.value, data: node.data, node, colDef: col.colDef, column: col, rowIndex: node.rowIndex ?? rowIndex, ...ctx };
          const ids = ['cell', ...classList(typeof col.colDef.cellClass === 'function' ? (col.colDef.cellClass as (p: unknown) => unknown)(cp) : col.colDef.cellClass)];
          for (const [name, fn] of Object.entries(col.colDef.cellClassRules ?? {})) {
            try {
              if ((fn as (p: unknown) => boolean)(cp)) ids.push(name);
            } catch {
              /* a failing rule adds nothing */
            }
          }
          const style = styleFor(ids);
          const raw = c.value;
          const formatted = c.text;
          if (p.autoConvertFormulas && typeof formatted === 'string' && formatted.startsWith('=')) return { type: 'Formula', value: formatted, style };
          if (style?.dataType === 'dateTime') return { type: 'DateTime', value: raw instanceof Date ? raw : formatted || raw, style };
          // a value with its own text (valueFormatter, a group cell, processCellCallback, masked) is written as text
          const isGroupCell = node.group && node.data === undefined && (col.isAutoGroup || col.colId === node.field);
          const usesText = c.processed || col.masked || isGroupCell || node.footer && col.isAutoGroup
            || (!!col.colDef.valueFormatter && col.colDef.useValueFormatterForExport !== false);
          if (!usesText && typeof raw === 'number' && Number.isFinite(raw)) return { type: 'Number', value: raw, style };
          if (!usesText && typeof raw === 'boolean') return { type: 'Boolean', value: raw, style };
          if (!usesText && typeof raw === 'bigint') return { type: 'Number', value: Number(raw), style };
          if (style?.dataType === 'number') return { type: 'Number', value: raw ?? formatted, style };
          return { type: 'String', value: formatted, style };
        });
        const outline = p.suppressRowOutline ? 0 : row.outlineLevel ?? 0;
        const hidden = outline > 0 && (expand === 'collapsed' || (expand === 'match' && hiddenByGrid(node)));
        const rh = typeof p.rowHeight === 'function' ? p.rowHeight({ rowIndex }) : p.rowHeight;
        rows.push({ cells, outlineLevel: outline || undefined, hidden, height: px(rh) });
        lastBody = rows.length - 1;
      }
      // column widths (pixels → Excel character units)
      const widths = cols.map((column, index) => {
        const w = typeof p.columnWidth === 'function' ? p.columnWidth({ column, index }) : p.columnWidth ?? column.actualWidth;
        return Math.max(1, (w ?? 100) / 7);
      });
      // freeze panes
      let freezeRows = 0;
      if (p.freezeRows === 'headers') freezeRows = headerRows;
      else if (typeof p.freezeRows === 'number') freezeRows = p.freezeRows;
      else if (typeof p.freezeRows === 'function') {
        freezeRows = headerRows;
        for (const row of sheet.rows) {
          if (row.kind !== 'body') continue;
          if (!p.freezeRows({ node: row.node! })) break;
          freezeRows++;
        }
      }
      let freezeColumns = 0;
      if (p.freezeColumns === 'pinned') freezeColumns = cols.filter((c) => c.pinned === 'left').length;
      else if (typeof p.freezeColumns === 'number') freezeColumns = p.freezeColumns;
      else if (typeof p.freezeColumns === 'function') {
        for (const c of cols) {
          if (!p.freezeColumns({ column: c })) break;
          freezeColumns++;
        }
      }
      const name = typeof p.sheetName === 'function' ? p.sheetName(ctx) : p.sheetName ?? 'ag-grid';
      const tbl = p.exportAsExcelTable;
      const table = tbl && headerRowIndex >= 0
        ? {
            name: (typeof tbl === 'object' && tbl.name) || 'Table1', headerRow: headerRowIndex, firstRow: headerRowIndex + 1, lastRow: Math.max(lastBody, headerRowIndex + 1),
            columns: rows[headerRowIndex].cells.map((c) => String(c?.value ?? '')),
            ...(typeof tbl === 'object' ? tbl : {}),
          }
        : undefined;
      // Columns shown only while their group is open are outlined; nested groups nest the outline.
      const columnOutline = p.suppressColumnOutline ? undefined : cols.map((c) => {
        let level = c.colDef.columnGroupShow === 'open' ? 1 : 0;
        for (let g = (c as { getParent?: () => { getColGroupDef(): { columnGroupShow?: string }; getParent(): unknown } | null }).getParent?.() ?? null; g; g = g.getParent() as typeof g) {
          if (g.getColGroupDef().columnGroupShow === 'open') level++;
        }
        return Math.min(7, level);
      });
      return {
        name, rows, widths, freezeRows, freezeColumns, table, columnOutline, fontSize: p.fontSize,
        margins: p.margins, pageSetup: p.pageSetup, headerFooter: p.headerFooterConfig as XSheet['headerFooter'], rightToLeft: !!grid.options.enableRtl, images: images.length ? images : undefined,
      };
    };
    const build = (p: ExcelExportParams) => buildStyledXlsx([sheetFor(p)], { author: p.author, fontSize: p.fontSize });
    const fromSheets = (m: ExcelExportMultipleSheetParams) => {
      const sheets = (m.data ?? []).map((d) => {
        if (typeof d !== 'string' || !d.startsWith(SHEET_MARK)) throw new Error('Aurum Grid: getMultipleSheetsAsExcel takes the strings getSheetDataForExcel returns.');
        return JSON.parse(d.slice(SHEET_MARK.length)) as XSheet;
      });
      return buildStyledXlsx(sheets, { author: m.author, fontSize: m.fontSize });
    };
    const api = {
      getDataAsExcel: (p?: ExcelExportParams) => {
        const q = params(p);
        return new Blob([build(q)], { type: q.mimeType ?? XLSX_MIME });
      },
      exportDataAsExcel(p: ExcelExportParams = {}) {
        const q = params(p);
        const bytes = grid.withExportingOverlay(() => build(q));
        downloadBlob(grid.exportFileName(q.fileName, 'aurum-grid-export.xlsx'), new Blob([bytes], { type: q.mimeType ?? XLSX_MIME }));
        grid.announce(grid.t('excelExportReady', 'Excel export ready'));
        return bytes;
      },
      getSheetDataForExcel: (p?: ExcelExportParams) => SHEET_MARK + JSON.stringify(sheetFor(params(p))),
      getMultipleSheetsAsExcel: (m: ExcelExportMultipleSheetParams) => new Blob([fromSheets(m)], { type: m.mimeType ?? XLSX_MIME }),
      exportMultipleSheetsAsExcel(m: ExcelExportMultipleSheetParams) {
        const bytes = grid.withExportingOverlay(() => fromSheets(m));
        downloadBlob(m.fileName ?? 'aurum-grid-export.xlsx', new Blob([bytes], { type: m.mimeType ?? XLSX_MIME }));
      },
      async importExcel(file: Blob | ArrayBuffer, p: { mode?: 'replace' | 'append' } = {}) {
        const buf = file instanceof Blob ? await blobBytes(file) : file;
        const { header, rows } = await readXlsx(buf);
        const cols = grid.getColumns();
        const map = header.map((h) => cols.find((c) => c.headerName === h || c.colDef.field === h || c.colId === h));
        const data = rows.map((r) => {
          const o: Record<string, unknown> = {};
          map.forEach((c, i) => {
            if (c?.colDef.field) o[c.colDef.field] = r[i];
            else if (!c) o[header[i]] = r[i];
          });
          return o;
        });
        if (p.mode === 'append') grid.applyTransaction({ add: data });
        else grid.setRowData(data);
        return data.length;
      },
    };
    Object.assign(grid, api);
    return () => {
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
