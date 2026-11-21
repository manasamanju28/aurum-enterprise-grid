/*
 * Aurum Grid Enterprise: styled .xlsx writer (excelStyles, merged cells, outlines, freeze panes, tables,
 * page setup, headers / footers, several sheets). Licensed under the Aurum Grid Enterprise licence.
 */
import { zipStore, colLetter } from './excel.js';
import { base64Bytes, imageDimensions } from './pdf-media.js';

/** AG Grid ExcelStyle. */
export interface ExcelStyle {
  id: string;
  alignment?: {
    horizontal?: 'Automatic' | 'Left' | 'Center' | 'Right' | 'Fill' | 'Justify' | 'CenterAcrossSelection' | 'Distributed' | 'JustifyDistributed';
    vertical?: 'Automatic' | 'Top' | 'Bottom' | 'Center' | 'Justify' | 'Distributed' | 'JustifyDistributed';
    indent?: number;
    readingOrder?: 'RightToLeft' | 'LeftToRight' | 'Context';
    rotate?: number;
    shrinkToFit?: boolean;
    verticalText?: boolean;
    wrapText?: boolean;
  };
  borders?: { borderBottom?: ExcelBorder; borderLeft?: ExcelBorder; borderRight?: ExcelBorder; borderTop?: ExcelBorder };
  font?: {
    bold?: boolean; color?: string; family?: string; fontName?: string; italic?: boolean; outline?: boolean; shadow?: boolean;
    size?: number; strikeThrough?: boolean; underline?: 'Single' | 'Double'; verticalAlign?: 'Superscript' | 'Subscript'; charSet?: number;
  };
  interior?: { color?: string; pattern?: string; patternColor?: string };
  numberFormat?: { format: string };
  protection?: { protected?: boolean; hideFormula?: boolean };
  dataType?: 'string' | 'number' | 'boolean' | 'dateTime' | 'error';
  quotePrefix?: boolean;
}

export interface ExcelBorder {
  color?: string;
  lineStyle?: 'None' | 'Continuous' | 'Dash' | 'Dot' | 'DashDot' | 'DashDotDot' | 'SlantDashDot' | 'Double';
  weight?: 0 | 1 | 2 | 3;
}

export type ExcelDataType = 'String' | 'Formula' | 'Number' | 'Boolean' | 'DateTime' | 'Error';

/** A written cell. */
export interface XCell {
  type: ExcelDataType;
  value: unknown;
  style?: ExcelStyle | null;
  mergeAcross?: number;
}

export interface XRow {
  cells: Array<XCell | null>;
  /** Row height in points. */
  height?: number;
  outlineLevel?: number;
  hidden?: boolean;
  collapsed?: boolean;
}

/** An image anchored on a sheet (AG Grid ExcelImage); row / col are 0-based. */
export interface XImage {
  id: string;
  base64: string;
  imageType: 'jpg' | 'png' | 'gif';
  altText?: string;
  row: number;
  col: number;
  rowSpan?: number;
  colSpan?: number;
  offsetX?: number;
  offsetY?: number;
  width?: number;
  height?: number;
  fitCell?: boolean;
  transparency?: number;
  rotation?: number;
  recolor?: 'Grayscale' | 'Sepia' | 'Washout';
}
export interface XHeaderFooterImage {
  id: string;
  base64: string;
  imageType: 'jpg' | 'png' | 'gif';
  altText?: string;
  width: number;
  height: number;
  recolor?: 'Grayscale' | 'Black & White' | 'Washout';
  brightness?: number;
  contrast?: number;
}
export interface XHeaderFooterPart {
  image?: XHeaderFooterImage;
  value: string;
  position?: 'Left' | 'Center' | 'Right';
  font?: { bold?: boolean; italic?: boolean; underline?: 'Single' | 'Double'; strikeThrough?: boolean; fontName?: string; size?: number; color?: string };
}
export interface XHeaderFooter {
  header?: XHeaderFooterPart[];
  footer?: XHeaderFooterPart[];
}

export interface XSheet {
  name: string;
  rows: XRow[];
  /** Column widths in Excel character units. */
  widths: number[];
  /** Frozen rows / columns from the top-left. */
  freezeRows?: number;
  freezeColumns?: number;
  /** Write the data as an Excel table (header row = tableHeaderRow, 0-based). */
  table?: { name: string; headerRow: number; firstRow: number; lastRow: number; columns: string[]; showFilterButton?: boolean; showRowStripes?: boolean; showColumnStripes?: boolean; highlightFirstColumn?: boolean; highlightLastColumn?: boolean };
  /** Whole-column outline levels (column groups). */
  columnOutline?: number[];
  margins?: { top?: number; right?: number; bottom?: number; left?: number; header?: number; footer?: number };
  pageSetup?: { orientation?: 'Portrait' | 'Landscape'; pageSize?: string };
  headerFooter?: { all?: XHeaderFooter; first?: XHeaderFooter; even?: XHeaderFooter };
  /** Default font size for the sheet (points). */
  fontSize?: number;
  rightToLeft?: boolean;
  images?: XImage[];
}

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');

/** '#FF0000' / '#f00' / 'red'-less hex → 'FFFF0000'. */
function argb(color: string | undefined): string | null {
  if (!color) return null;
  let c = color.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(c)) c = c.split('').map((x) => x + x).join('');
  if (/^[0-9a-f]{6}$/i.test(c)) return `FF${c.toUpperCase()}`;
  if (/^[0-9a-f]{8}$/i.test(c)) return c.toUpperCase();
  return null;
}

/** ISO date / date-time text → Excel serial (1900 system), or null. */
export function isoToExcelSerial(v: unknown): number | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : (v.getTime() - v.getTimezoneOffset() * 60_000) / 86_400_000 + 25569;
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?/.exec(v.trim());
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  return ms / 86_400_000 + 25569;
}

const BORDER_STYLE: Record<string, (w: number) => string> = {
  Continuous: (w) => (w >= 3 ? 'thick' : w === 2 ? 'medium' : 'thin'),
  Dash: (w) => (w >= 2 ? 'mediumDashed' : 'dashed'),
  Dot: () => 'dotted',
  DashDot: (w) => (w >= 2 ? 'mediumDashDot' : 'dashDot'),
  DashDotDot: (w) => (w >= 2 ? 'mediumDashDotDot' : 'dashDotDot'),
  SlantDashDot: () => 'slantDashDot',
  Double: () => 'double',
};

const PAPER: Record<string, number> = {
  Letter: 1, 'Letter Small': 2, Tabloid: 3, Ledger: 4, Legal: 5, Statement: 6, Executive: 7, A3: 8, A4: 9, 'A4 Small': 10, A5: 11, B4: 12, B5: 13,
  Folio: 14, Envelope: 20, 'Envelope DL': 27, 'Envelope C5': 28, 'Envelope B5': 34, 'Envelope Monarch': 37,
};

/** Builds styles.xml from the distinct styles the sheets use. */
class StyleSheet {
  private fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  private fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private numFmts: string[] = [];
  private xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private byKey = new Map<string, number>();
  private add(list: string[], xml: string, offset = 0): number {
    const i = list.indexOf(xml);
    if (i >= 0) return i;
    list.push(xml);
    return list.length - 1 + offset;
  }
  constructor(private baseFontSize = 11) {
    this.fonts[0] = `<font><sz val="${baseFontSize}"/><name val="Calibri"/></font>`;
  }
  /** The cellXfs index for a style (0 = none). `date` adds a date format when the style has none. */
  index(style: ExcelStyle | null | undefined, date = false): number {
    if (!style && !date) return 0;
    const key = JSON.stringify(style ?? {}) + (date ? '|d' : '');
    const known = this.byKey.get(key);
    if (known != null) return known;
    const s = style ?? ({ id: '' } as ExcelStyle);
    // font
    let fontId = 0;
    if (s.font) {
      const f = s.font;
      const parts: string[] = [];
      if (f.bold) parts.push('<b/>');
      if (f.italic) parts.push('<i/>');
      if (f.strikeThrough) parts.push('<strike/>');
      if (f.outline) parts.push('<outline/>');
      if (f.shadow) parts.push('<shadow/>');
      if (f.underline) parts.push(`<u${f.underline === 'Double' ? ' val="double"' : ''}/>`);
      if (f.verticalAlign) parts.push(`<vertAlign val="${f.verticalAlign === 'Superscript' ? 'superscript' : 'subscript'}"/>`);
      parts.push(`<sz val="${f.size ?? this.baseFontSize}"/>`);
      const col = argb(f.color);
      if (col) parts.push(`<color rgb="${col}"/>`);
      parts.push(`<name val="${esc(f.fontName ?? 'Calibri')}"/>`);
      if (f.family) parts.push(`<family val="${({ Roman: 1, Swiss: 2, Modern: 3, Script: 4, Decorative: 5 } as Record<string, number>)[f.family] ?? 2}"/>`);
      if (f.charSet != null) parts.push(`<charset val="${f.charSet}"/>`);
      fontId = this.add(this.fonts, `<font>${parts.join('')}</font>`);
    }
    // fill
    let fillId = 0;
    if (s.interior) {
      const col = argb(s.interior.color);
      const pat = (s.interior.pattern ?? 'Solid').replace(/^./, (c) => c.toLowerCase());
      const pc = argb(s.interior.patternColor);
      const fg = col ? `<fgColor rgb="${col}"/>` : '';
      const bg = pc ? `<bgColor rgb="${pc}"/>` : '';
      fillId = this.add(this.fills, `<fill><patternFill patternType="${pat === 'none' ? 'none' : pat}">${fg}${bg}</patternFill></fill>`);
    }
    // border
    let borderId = 0;
    if (s.borders) {
      const side = (tag: string, b?: ExcelBorder) => {
        if (!b || b.lineStyle === 'None') return `<${tag}/>`;
        const style = (BORDER_STYLE[b.lineStyle ?? 'Continuous'] ?? BORDER_STYLE.Continuous)(b.weight ?? 1);
        const col = argb(b.color) ?? 'FF000000';
        return `<${tag} style="${style}"><color rgb="${col}"/></${tag}>`;
      };
      const b = s.borders;
      borderId = this.add(this.borders, `<border>${side('left', b.borderLeft)}${side('right', b.borderRight)}${side('top', b.borderTop)}${side('bottom', b.borderBottom)}<diagonal/></border>`);
    }
    // number format
    let numFmtId = 0;
    const fmt = s.numberFormat?.format ?? (date ? 'yyyy-mm-dd' : undefined);
    if (fmt) {
      const builtIn: Record<string, number> = { General: 0, '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10, '0.00E+00': 11, 'mm-dd-yy': 14, '@': 49 };
      if (fmt in builtIn) numFmtId = builtIn[fmt];
      else {
        const xml = `<numFmt numFmtId="${164 + this.numFmts.length}" formatCode="${esc(fmt)}"/>`;
        const at = this.numFmts.findIndex((x) => x.endsWith(`formatCode="${esc(fmt)}"/>`));
        numFmtId = at >= 0 ? 164 + at : 164 + this.numFmts.push(xml) - 1;
      }
    }
    // alignment / protection
    let alignment = '';
    if (s.alignment) {
      const a = s.alignment;
      const attrs: string[] = [];
      const h = a.horizontal && a.horizontal !== 'Automatic' ? a.horizontal.replace(/^./, (c) => c.toLowerCase()) : null;
      if (h) attrs.push(`horizontal="${h}"`);
      const v = a.vertical && a.vertical !== 'Automatic' ? (a.vertical === 'Center' ? 'center' : a.vertical.replace(/^./, (c) => c.toLowerCase())) : null;
      if (v) attrs.push(`vertical="${v}"`);
      if (a.indent) attrs.push(`indent="${a.indent}"`);
      if (a.rotate) attrs.push(`textRotation="${a.rotate}"`);
      if (a.verticalText) attrs.push('textRotation="255"');
      if (a.wrapText) attrs.push('wrapText="1"');
      if (a.shrinkToFit) attrs.push('shrinkToFit="1"');
      if (a.readingOrder) attrs.push(`readingOrder="${a.readingOrder === 'RightToLeft' ? 2 : a.readingOrder === 'LeftToRight' ? 1 : 0}"`);
      alignment = `<alignment ${attrs.join(' ')}/>`;
    }
    const protection = s.protection ? `<protection locked="${s.protection.protected === false ? 0 : 1}" hidden="${s.protection.hideFormula ? 1 : 0}"/>` : '';
    const applies = [
      numFmtId ? ' applyNumberFormat="1"' : '', fontId ? ' applyFont="1"' : '', fillId ? ' applyFill="1"' : '', borderId ? ' applyBorder="1"' : '',
      alignment ? ' applyAlignment="1"' : '', protection ? ' applyProtection="1"' : '', s.quotePrefix ? ' quotePrefix="1"' : '',
    ].join('');
    const xf = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${applies}>${alignment}${protection}</xf>`;
    const idx = this.add(this.xfs, xf);
    this.byKey.set(key, idx);
    return idx;
  }
  xml(): string {
    const nf = this.numFmts.length ? `<numFmts count="${this.numFmts.length}">${this.numFmts.join('')}</numFmts>` : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${nf}<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts><fills count="${this.fills.length}">${this.fills.join('')}</fills><borders count="${this.borders.length}">${this.borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

/** Header / footer text: AG Grid placeholders → Excel codes, positions and font codes. */
function headerFooterText(parts: XHeaderFooterPart[] | undefined): string {
  if (!parts?.length) return '';
  const pos = ['Left', 'Center', 'Right'] as const;
  return parts.map((p, i) => {
    const where = p.position ?? pos[i] ?? 'Left';
    let font = '';
    if (p.font) {
      const f = p.font;
      if (f.fontName || f.bold || f.italic) font += `&"${f.fontName ?? '-'},${f.bold && f.italic ? 'Bold Italic' : f.bold ? 'Bold' : f.italic ? 'Italic' : 'Regular'}"`;
      if (f.size) font += `&${f.size}`;
      if (f.underline) font += f.underline === 'Double' ? '&E' : '&U';
      if (f.strikeThrough) font += '&S';
      const col = argb(f.color);
      if (col) font += `&K${col.slice(2)}`;
    }
    const text = p.value.replace(/&\[Page\]/g, '&P').replace(/&\[Pages\]/g, '&N').replace(/&\[Date\]/g, '&D').replace(/&\[Time\]/g, '&T')
      .replace(/&\[Tab\]/g, '&A').replace(/&\[Path\]/g, '&Z').replace(/&\[File\]/g, '&F').replace(/&\[Picture\]/g, '&G');
    return `&${where[0]}${font}${text}`;
  }).join('');
}

function sheetXml(s: XSheet, styles: StyleSheet, tableRelId: string | null, drawingRelId: string | null = null, vmlRelId: string | null = null): string {
  const lines: string[] = [];
  const merges: string[] = [];
  let maxCol = 0;
  let maxOutline = 0;
  s.rows.forEach((row, ri) => {
    const r = ri + 1;
    const cells: string[] = [];
    let ci = 0;
    for (const cell of row.cells) {
      if (cell) {
        const ref = `${colLetter(ci)}${r}`;
        let type = cell.type;
        let value = cell.value;
        // a style's dataType decides the written type
        const dt = cell.style?.dataType;
        if (dt === 'dateTime') type = 'DateTime';
        else if (dt === 'number') type = 'Number';
        else if (dt === 'boolean') type = 'Boolean';
        else if (dt === 'string') type = 'String';
        else if (dt === 'error') type = 'Error';
        let serial: number | null = null;
        if (type === 'DateTime') {
          serial = isoToExcelSerial(value);
          if (serial == null) type = 'String';
        }
        if (type === 'Number') {
          const n = typeof value === 'number' ? value : Number(String(value ?? '').trim());
          if (value === '' || value == null || !Number.isFinite(n)) type = 'String';
          else value = n;
        }
        const st = styles.index(cell.style, type === 'DateTime' && !cell.style?.numberFormat);
        const sAttr = st ? ` s="${st}"` : '';
        if (value == null || value === '') cells.push(`<c r="${ref}"${sAttr}/>`);
        else if (type === 'Number') cells.push(`<c r="${ref}"${sAttr}><v>${value}</v></c>`);
        else if (type === 'DateTime') cells.push(`<c r="${ref}"${sAttr}><v>${serial}</v></c>`);
        else if (type === 'Boolean') cells.push(`<c r="${ref}" t="b"${sAttr}><v>${value === true || value === 'true' || value === 1 || value === '1' ? 1 : 0}</v></c>`);
        else if (type === 'Formula') cells.push(`<c r="${ref}"${sAttr}><f>${esc(String(value).replace(/^=/, ''))}</f></c>`);
        else if (type === 'Error') cells.push(`<c r="${ref}" t="e"${sAttr}><v>${esc(String(value))}</v></c>`);
        else cells.push(`<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${esc(String(value))}</t></is></c>`);
        if (cell.mergeAcross && cell.mergeAcross > 0) merges.push(`<mergeCell ref="${ref}:${colLetter(ci + cell.mergeAcross)}${r}"/>`);
      }
      ci++;
    }
    maxCol = Math.max(maxCol, ci);
    const attrs: string[] = [`r="${r}"`];
    if (row.height) attrs.push(`ht="${row.height}" customHeight="1"`);
    if (row.outlineLevel) {
      attrs.push(`outlineLevel="${Math.min(7, row.outlineLevel)}"`);
      maxOutline = Math.max(maxOutline, Math.min(7, row.outlineLevel));
    }
    if (row.hidden) attrs.push('hidden="1"');
    if (row.collapsed) attrs.push('collapsed="1"');
    lines.push(`<row ${attrs.join(' ')}>${cells.join('')}</row>`);
  });
  maxCol = Math.max(maxCol, s.widths.length, 1);
  const lastRef = `${colLetter(maxCol - 1)}${Math.max(1, s.rows.length)}`;
  const cols = s.widths.map((w, i) => {
    const ol = s.columnOutline?.[i] ? ` outlineLevel="${s.columnOutline[i]}"` : '';
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.max(1, Math.round(w * 100) / 100)}" customWidth="1"${ol}/>`;
  }).join('');
  let pane = '';
  const fr = s.freezeRows ?? 0;
  const fc = s.freezeColumns ?? 0;
  if (fr > 0 || fc > 0) {
    const top = `${colLetter(fc)}${fr + 1}`;
    const active = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight';
    pane = `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${top}" activePane="${active}" state="frozen"/>`;
  }
  const view = `<sheetViews><sheetView workbookViewId="0"${s.rightToLeft ? ' rightToLeft="1"' : ''}>${pane}</sheetView></sheetViews>`;
  const maxColOutline = Math.max(0, ...(s.columnOutline ?? []));
  const fmtPr = `<sheetFormatPr defaultRowHeight="15"${maxOutline ? ` outlineLevelRow="${maxOutline}"` : ''}${maxColOutline ? ` outlineLevelCol="${maxColOutline}"` : ''}/>`;
  const outlinePr = maxOutline || s.columnOutline?.some(Boolean) ? '<sheetPr><outlinePr summaryBelow="0"/></sheetPr>' : '';
  const m = s.margins ?? {};
  const margins = `<pageMargins left="${m.left ?? 0.7}" right="${m.right ?? 0.7}" top="${m.top ?? 0.75}" bottom="${m.bottom ?? 0.75}" header="${m.header ?? 0.3}" footer="${m.footer ?? 0.3}"/>`;
  const ps = s.pageSetup;
  const pageSetup = ps ? `<pageSetup${ps.pageSize && PAPER[ps.pageSize] ? ` paperSize="${PAPER[ps.pageSize]}"` : ''}${ps.orientation ? ` orientation="${ps.orientation.toLowerCase()}"` : ''}/>` : '';
  let hf = '';
  const hfc = s.headerFooter;
  if (hfc) {
    const parts: string[] = [];
    const diffFirst = !!hfc.first;
    const diffEven = !!hfc.even;
    if (hfc.all?.header?.length) parts.push(`<oddHeader>${esc(headerFooterText(hfc.all.header))}</oddHeader>`);
    if (hfc.all?.footer?.length) parts.push(`<oddFooter>${esc(headerFooterText(hfc.all.footer))}</oddFooter>`);
    if (hfc.even?.header?.length) parts.push(`<evenHeader>${esc(headerFooterText(hfc.even.header))}</evenHeader>`);
    if (hfc.even?.footer?.length) parts.push(`<evenFooter>${esc(headerFooterText(hfc.even.footer))}</evenFooter>`);
    if (hfc.first?.header?.length) parts.push(`<firstHeader>${esc(headerFooterText(hfc.first.header))}</firstHeader>`);
    if (hfc.first?.footer?.length) parts.push(`<firstFooter>${esc(headerFooterText(hfc.first.footer))}</firstFooter>`);
    if (parts.length) hf = `<headerFooter${diffFirst ? ' differentFirst="1"' : ''}${diffEven ? ' differentOddEven="1"' : ''}>${parts.join('')}</headerFooter>`;
  }
  const mergeXml = merges.length ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '';
  const drawing = (drawingRelId ? `<drawing r:id="${drawingRelId}"/>` : '') + (vmlRelId ? `<legacyDrawingHF r:id="${vmlRelId}"/>` : '');
  const tableParts = tableRelId ? `<tableParts count="1"><tablePart r:id="${tableRelId}"/></tableParts>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${outlinePr}<dimension ref="A1:${lastRef}"/>${view}${fmtPr}${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${lines.join('')}</sheetData>${mergeXml}${margins}${pageSetup}${hf}${drawing}${tableParts}</worksheet>`;
}

function tableXml(t: NonNullable<XSheet['table']>, id: number): string {
  const ref = `A${t.headerRow + 1}:${colLetter(Math.max(0, t.columns.length - 1))}${Math.max(t.lastRow + 1, t.headerRow + 2)}`;
  const name = t.name.replace(/[^A-Za-z0-9_.]/g, '_').replace(/^([^A-Za-z_])/, '_$1') || `Table${id}`;
  const seen = new Map<string, number>();
  const cols = t.columns.map((c, i) => {
    let n = c || `Column${i + 1}`;
    const k = n.toLowerCase();
    const count = seen.get(k) ?? 0;
    seen.set(k, count + 1);
    if (count) n = `${n}${count + 1}`;
    return `<tableColumn id="${i + 1}" name="${esc(n)}"/>`;
  }).join('');
  const filter = t.showFilterButton === false ? '' : `<autoFilter ref="${ref}"/>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${esc(name)}" displayName="${esc(name)}" ref="${ref}"${t.showFilterButton === false ? '' : ''} totalsRowShown="0">${filter}<tableColumns count="${t.columns.length}">${cols}</tableColumns><tableStyleInfo name="TableStyleLight9" showFirstColumn="${t.highlightFirstColumn ? 1 : 0}" showLastColumn="${t.highlightLastColumn ? 1 : 0}" showRowStripes="${t.showRowStripes === false ? 0 : 1}" showColumnStripes="${t.showColumnStripes ? 1 : 0}"/></table>`;
}

const EMU = 9525; // per pixel
const blipEffects = (im: XImage) =>
  (im.transparency ? `<a:alphaModFix amt="${Math.round((100 - Math.min(100, Math.max(0, im.transparency))) * 1000)}"/>` : '')
  + (im.recolor === 'Grayscale' ? '<a:grayscl/>' : im.recolor === 'Sepia' ? '<a:duotone><a:prstClr val="black"/><a:srgbClr val="D9C3A5"><a:tint val="50000"/><a:satMod val="180000"/></a:srgbClr></a:duotone>' : im.recolor === 'Washout' ? '<a:lum bright="70000" contrast="-70000"/>' : '');

function drawingXml(images: Array<{ im: XImage; rel: string; w: number; h: number }>): string {
  const anchors = images.map(({ im, rel, w, h }, i) => {
    const id = i + 2;
    const from = `<xdr:from><xdr:col>${im.col}</xdr:col><xdr:colOff>${Math.round((im.offsetX ?? 0) * EMU)}</xdr:colOff><xdr:row>${im.row}</xdr:row><xdr:rowOff>${Math.round((im.offsetY ?? 0) * EMU)}</xdr:rowOff></xdr:from>`;
    const cx = Math.round((im.width ?? w) * EMU);
    const cy = Math.round((im.height ?? h) * EMU);
    const rot = im.rotation ? ` rot="${Math.round((im.rotation % 360) * 60000)}"` : '';
    const pic = `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Picture ${id - 1}"${im.altText ? ` descr="${esc(im.altText)}"` : ''}/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rel}">${blipEffects(im)}</a:blip><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm${rot}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/>`;
    if (im.fitCell) {
      const to = `<xdr:to><xdr:col>${im.col + (im.colSpan ?? 1)}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${im.row + (im.rowSpan ?? 1)}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>`;
      return `<xdr:twoCellAnchor editAs="oneCell">${from}${to}${pic}</xdr:twoCellAnchor>`;
    }
    return `<xdr:oneCellAnchor>${from}<xdr:ext cx="${cx}" cy="${cy}"/>${pic}</xdr:oneCellAnchor>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${anchors.join('')}</xdr:wsDr>`;
}

/** Header / footer pictures (&G) as a VML drawing. */
function headerFooterVml(shapes: Array<{ code: string; rel: string; img: XHeaderFooterImage }>): string {
  const f = ['if lineDrawn pixelLineWidth 0', 'sum @0 1 0', 'sum 0 0 @1', 'prod @2 1 2', 'prod @3 21600 pixelWidth', 'prod @3 21600 pixelHeight', 'sum @0 0 1', 'prod @6 1 2', 'prod @7 21600 pixelWidth', 'sum @8 21600 0', 'prod @7 21600 pixelHeight', 'sum @10 21600 0'];
  const shapeXml = shapes.map(({ code, rel, img }, i) => {
    const extra = img.recolor === 'Grayscale' ? ' grayscale="t"' : img.recolor === 'Black & White' ? ' bilevel="t"' : img.recolor === 'Washout' ? ' gain="19661f" blacklevel="22938f"' : '';
    const bc = (img.brightness != null ? ` blacklevel="${Math.round((img.brightness - 50) * 655.36)}f"` : '') + (img.contrast != null ? ` gain="${Math.round(img.contrast * 1310.72)}f"` : '');
    return `<v:shape id="${code}" o:spid="_x0000_s${1025 + i}" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:${num2(img.width * 0.75)}pt;height:${num2(img.height * 0.75)}pt;z-index:${i + 1}"><v:imagedata o:relid="${rel}" o:title="${esc(img.altText ?? img.id)}"${img.recolor === 'Washout' ? extra : extra + bc}/><o:lock v:ext="edit" rotation="t"/></v:shape>`;
  });
  return `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout><v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas>${f.map((e) => `<v:f eqn="${e}"/>`).join('')}</v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>${shapeXml.join('')}</xml>`;
}
const num2 = (n: number) => (Math.round(n * 100) / 100).toString();

/** A workbook with one or more styled sheets. */
export function buildStyledXlsx(sheets: XSheet[], opts: { author?: string; fontSize?: number } = {}): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const styles = new StyleSheet(opts.fontSize ?? sheets[0]?.fontSize ?? 11);
  const safeName = (n: string, i: number, used: Set<string>) => {
    let name = (n.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || `Sheet${i + 1}`).trim() || `Sheet${i + 1}`;
    let k = 2;
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 28)} ${k++}`;
    used.add(name.toLowerCase());
    return name;
  };
  const used = new Set<string>();
  const names = sheets.map((s, i) => safeName(s.name, i, used));
  const tables: Array<{ sheet: number; id: number }> = [];
  // images: one media file per image id across the workbook
  const media = new Map<string, { path: string; ext: string; bytes: Uint8Array; w: number; h: number }>();
  const mediaFor = (im: { id: string; base64: string }) => {
    let m = media.get(im.id);
    if (!m) {
      try {
        const bytes = base64Bytes(im.base64);
        const d = imageDimensions(bytes);
        m = { path: `media/image${media.size + 1}.${d.ext}`, ext: d.ext, bytes, w: d.width, h: d.height };
      } catch (err) {
        console.warn('Aurum Grid Excel export: image skipped', im.id, (err as Error).message);
        return null;
      }
      media.set(im.id, m);
    }
    return m;
  };
  const binFiles: Array<{ name: string; data: Uint8Array }> = [];
  const extraFiles: Array<{ name: string; data: string }> = [];
  const overrides: string[] = [];
  let drawingNo = 0;
  let vmlNo = 0;
  const sheetFiles = sheets.map((s, i) => {
    const rels: string[] = [];
    let tableRel: string | null = null;
    if (s.table) {
      const id = tables.length + 1;
      tables.push({ sheet: i, id });
      tableRel = `rId${rels.length + 1}`;
      rels.push(`<Relationship Id="${tableRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table${id}.xml"/>`);
    }
    let drawingRel: string | null = null;
    const placed = (s.images ?? []).flatMap((im) => {
      const m = mediaFor(im);
      return m ? [{ im, m }] : [];
    });
    if (placed.length) {
      const n = ++drawingNo;
      const dRels: string[] = [];
      const relOf = new Map<string, string>();
      const items = placed.map(({ im, m }) => {
        let r = relOf.get(m.path);
        if (!r) {
          r = `rId${relOf.size + 1}`;
          relOf.set(m.path, r);
          dRels.push(`<Relationship Id="${r}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../${m.path}"/>`);
        }
        return { im, rel: r, w: m.w, h: m.h };
      });
      extraFiles.push({ name: `xl/drawings/drawing${n}.xml`, data: drawingXml(items) });
      extraFiles.push({ name: `xl/drawings/_rels/drawing${n}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${dRels.join('')}</Relationships>` });
      overrides.push(`<Override PartName="/xl/drawings/drawing${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`);
      drawingRel = `rId${rels.length + 1}`;
      rels.push(`<Relationship Id="${drawingRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${n}.xml"/>`);
    }
    // header / footer pictures
    let vmlRel: string | null = null;
    const hfShapes: Array<{ code: string; img: XHeaderFooterImage; m: NonNullable<ReturnType<typeof mediaFor>> }> = [];
    const pos = ['L', 'C', 'R'];
    for (const [key, suffix] of [['all', ''], ['first', 'FIRST'], ['even', 'EVEN']] as const) {
      const cfg = s.headerFooter?.[key];
      for (const [side, letter] of [['header', 'H'], ['footer', 'F']] as const) {
        (cfg?.[side] ?? []).forEach((part, k) => {
          if (!part.image) return;
          const m = mediaFor(part.image);
          if (!m) return;
          const where = part.position ? part.position[0] : pos[k] ?? 'L';
          hfShapes.push({ code: `${where}${letter}${suffix}`, img: part.image, m });
        });
      }
    }
    if (hfShapes.length) {
      const n = ++vmlNo;
      const relOf = new Map<string, string>();
      const vRels: string[] = [];
      const shapes = hfShapes.map(({ code, img, m }) => {
        let r = relOf.get(m.path);
        if (!r) {
          r = `rId${relOf.size + 1}`;
          relOf.set(m.path, r);
          vRels.push(`<Relationship Id="${r}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../${m.path}"/>`);
        }
        return { code, rel: r, img };
      });
      extraFiles.push({ name: `xl/drawings/vmlDrawingHF${n}.vml`, data: headerFooterVml(shapes) });
      extraFiles.push({ name: `xl/drawings/_rels/vmlDrawingHF${n}.vml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${vRels.join('')}</Relationships>` });
      vmlRel = `rId${rels.length + 1}`;
      rels.push(`<Relationship Id="${vmlRel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawingHF${n}.vml"/>`);
    }
    if (rels.length) extraFiles.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>` });
    return { name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, styles, tableRel, drawingRel, vmlRel) };
  });
  for (const m of media.values()) binFiles.push({ name: `xl/${m.path}`, data: m.bytes });
  const exts = new Set([...media.values()].map((m) => m.ext));
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const files: Array<{ name: string; data: string }> = [
    {
      name: '[Content_Types].xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[...exts].map((e) => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('')}${vmlNo ? '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' : ''}<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}${tables.map((t) => `<Override PartName="/xl/tables/table${t.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`).join('')}${overrides.join('')}</Types>`,
    },
    {
      name: '_rels/.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    },
    {
      name: 'docProps/core.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>${esc(opts.author ?? 'Aurum Grid')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`,
    },
    {
      name: 'xl/workbook.xml',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    ...sheetFiles,
    ...tables.map((t) => ({ name: `xl/tables/table${t.id}.xml`, data: tableXml(sheets[t.sheet].table!, t.id) })),
    ...extraFiles,
  ];
  // styles.xml last: the sheets above registered the styles they use
  files.splice(5, 0, { name: 'xl/styles.xml', data: styles.xml() });
  return zipStore([...files.map((f) => ({ name: f.name, data: enc.encode(f.data) })), ...binFiles]);
}
