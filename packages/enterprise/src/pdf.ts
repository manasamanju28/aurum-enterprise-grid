/*
 * Aurum Grid Enterprise: PDF export (AG Grid getDataAsPdf / exportDataAsPdf). Writes a PDF file directly: the PDF
 * standard fonts (Helvetica, Times, Courier) or your own TrueType fonts (full Unicode, Arabic shaping, right-to-left),
 * and JPEG / PNG images in cells, headers and footers. Licensed under the Aurum Grid Enterprise licence.
 */
import { decodeImage, firstStrongRtl, parseTrueType, shapeArabic, subsetTrueType, visualOrder, type DecodedImage, type TrueTypeFont } from './pdf-media.js';
import { getPdfShaper, type ShapedGlyph } from './pdf-shaping.js';
import { downloadBlob, isSafeUrl, type BaseExportParams, type Column, type Grid, type GridModule, type RowNode } from '@aurum-grid/core';


/** Math.max over a list of any length (spreading a long list overflows the call stack). */
function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x > m) m = x;
  }
  return m;
}

export type PdfFontFamily = 'Helvetica' | 'Helvetica-Bold' | 'Times-Roman' | 'Times-Bold' | 'Courier' | 'Courier-Bold' | (string & {});
export interface PdfMargin { top?: number; right?: number; bottom?: number; left?: number }
export interface PdfTextStyle {
  fontSize?: number;
  fontFamily?: PdfFontFamily;
  fontWeight?: 'normal' | 'bold' | number;
  fontStyle?: 'normal' | 'italic' | 'oblique';
  direction?: 'ltr' | 'rtl' | 'auto';
  language?: string;
  color?: string;
  lineHeight?: number;
}
export interface PdfCellStyle extends PdfTextStyle {
  backgroundColor?: string;
  borderColor?: string;
  borderWidth?: number;
  padding?: number | PdfMargin;
  alignment?: 'left' | 'center' | 'right';
  wrapText?: boolean;
  preserveLineBreaks?: boolean;
  preserveSpaces?: boolean;
  maxLines?: number;
  overflow?: 'clip' | 'ellipsis';
}
export type PdfFontWeight = 'normal' | 'bold' | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900;
export interface PdfFontFace { data: ArrayBuffer | Uint8Array; weight?: PdfFontWeight; style?: 'normal' | 'italic' | 'oblique' }
export interface PdfFontFamilyDefinition { family: string; faces: PdfFontFace[] }
/** AG Grid PdfImage: base64 JPEG or PNG, sized in points (intrinsic size at 96 DPI when omitted). */
export interface PdfImage {
  id: string;
  base64: string;
  imageType: 'jpg' | 'jpeg' | 'png';
  altText?: string;
  width?: number;
  height?: number;
  alignment?: 'start' | 'end';
  gap?: number;
}
export interface PdfCell { data: { value: string | null; hyperlink?: string; image?: PdfImage }; mergeAcross?: number; style?: PdfCellStyle }
export interface PdfHeaderFooterContent { value?: string; position?: 'Left' | 'Center' | 'Right'; style?: PdfTextStyle; image?: PdfImage }
export interface PdfCellImageCallbackParams { value: string; accumulatedRowIndex: number; node: RowNode; column: Column; api: unknown; context: unknown }
export interface PdfCellImageResult { image: PdfImage; value?: string | null }
export interface PdfHeaderFooter { header?: PdfHeaderFooterContent[]; footer?: PdfHeaderFooterContent[] }
export interface PdfColors {
  backgroundColor?: string; dataBackgroundColor?: string; oddRowBackgroundColor?: string; foregroundColor?: string;
  headerBackgroundColor?: string; headerTextColor?: string; borderColor?: string;
}

/** AG Grid PdfExportParams. */
export interface PdfExportParams extends BaseExportParams {
  mimeType?: string;
  /** Your own TrueType font families, usable by name in any fontFamily. Text a standard font can't show falls back to the first one. */
  fonts?: PdfFontFamilyDefinition[];
  /** An image for an exported cell; return value to keep text beside it. */
  addImageToCell?: (params: PdfCellImageCallbackParams) => PdfCellImageResult | null | undefined;
  language?: string;
  direction?: 'ltr' | 'rtl' | 'auto';
  documentTitle?: string;
  documentTitleStyle?: PdfCellStyle & { margin?: number | PdfMargin };
  documentSubtitle?: string;
  documentSubtitleStyle?: PdfCellStyle & { margin?: number | PdfMargin };
  coverPage?: boolean;
  headerFooterConfig?: { all?: PdfHeaderFooter; first?: PdfHeaderFooter; even?: PdfHeaderFooter };
  watermark?: { text: string; opacity?: number; rotation?: number; pages?: 'all' | 'first' | 'odd' | 'even'; style?: PdfTextStyle };
  colors?: PdfColors;
  skipGridStyles?: boolean;
  processStyleCallback?: (params: { type: 'row' | 'cell' | 'rowgroup' | 'header' | 'groupheader'; value: unknown; accumulatedRowIndex: number; node?: RowNode | null; column?: unknown; api: unknown; context: unknown }) => PdfCellStyle | undefined;
  processCellHyperlinkCallback?: (params: { value: string; accumulatedRowIndex: number; node: RowNode; column: Column; api: unknown; context: unknown }) => string | null | undefined;
  page?: { size?: 'A4' | 'Letter' | { width: number; height: number }; orientation?: 'portrait' | 'landscape'; margin?: number | PdfMargin };
  defaultCellStyle?: PdfCellStyle;
  defaultHeaderStyle?: PdfCellStyle;
  columnWidth?: number | 'auto' | 'grid' | ((params: { column: Column | null; index: number }) => number | 'auto' | 'grid' | null | undefined);
  rowGroupIndentSize?: number;
  rowHeight?: number;
  headerRowHeight?: number;
  repeatHeader?: boolean;
  drawCellBorders?: boolean;
  prependContent?: PdfCell[][] | string;
  appendContent?: PdfCell[][] | string;
}

/* ---------------- fonts: standard 14 widths (1/1000 em), WinAnsi codes 32–255 (Adobe AFM metrics) ---------------- */

const HELV = [278,  278,  355,  556,  556,  889,  667,  191,  333,  333,  389,  584,  278,  333,  278,  278,  556,  556,  556,  556,  556,  556,  556,  556,  556,  556,  278,  278,  584,  584,  584,  556,  1015,  667,  667,  722,  722,  667,  611,  778,  722,  278,  500,  667,  556,  833,  722,  778,  667,  778,  722,  667,  611,  722,  667,  944,  667,  667,  611,  278,  278,  278,  469,  556,  333,  556,  556,  500,  556,  556,  278,  556,  556,  222,  222,  500,  222,  833,  556,  556,  556,  556,  333,  500,  278,  556,  500,  722,  500,  500,  500,  334,  260,  334,  584,  761,  556,  0,  222,  556,  333,  1000,  556,  556,  333,  1000,  667,  333,  1000,  0,  611,  0,  0,  222,  222,  333,  333,  350,  556,  1000,  333,  1000,  500,  333,  944,  0,  500,  667,  278,  333,  556,  556,  556,  556,  260,  556,  333,  737,  370,  556,  584,  333,  737,  333,  400,  584,  333,  333,  333,  556,  537,  278,  333,  333,  365,  556,  834,  834,  834,  611,  667,  667,  667,  667,  667,  667,  1000,  722,  667,  667,  667,  667,  278,  278,  278,  278,  722,  722,  778,  778,  778,  778,  778,  584,  778,  722,  722,  722,  722,  667,  667,  611,  556,  556,  556,  556,  556,  556,  889,  500,  556,  556,  556,  556,  278,  278,  278,  278,  556,  556,  556,  556,  556,  556,  556,  584,  611,  556,  556,  556,  556,  500,  556,  500];
const HELV_B = [278,  333,  474,  556,  556,  889,  722,  238,  333,  333,  389,  584,  278,  333,  278,  278,  556,  556,  556,  556,  556,  556,  556,  556,  556,  556,  333,  333,  584,  584,  584,  611,  975,  722,  722,  722,  722,  667,  611,  778,  722,  278,  556,  722,  611,  833,  722,  778,  667,  778,  722,  667,  611,  722,  667,  944,  667,  667,  611,  333,  278,  333,  584,  556,  333,  556,  611,  556,  611,  556,  333,  611,  611,  278,  278,  556,  278,  889,  611,  611,  611,  611,  389,  556,  333,  611,  556,  778,  556,  556,  500,  389,  280,  389,  584,  761,  556,  0,  278,  556,  500,  1000,  556,  556,  333,  1000,  667,  333,  1000,  0,  611,  0,  0,  278,  278,  500,  500,  350,  556,  1000,  333,  1000,  556,  333,  944,  0,  500,  667,  278,  333,  556,  556,  556,  556,  280,  556,  333,  737,  370,  556,  584,  333,  737,  333,  400,  584,  333,  333,  333,  611,  556,  278,  333,  333,  365,  556,  834,  834,  834,  611,  722,  722,  722,  722,  722,  722,  1000,  722,  667,  667,  667,  667,  278,  278,  278,  278,  722,  722,  778,  778,  778,  778,  778,  584,  778,  722,  722,  722,  722,  667,  667,  611,  556,  556,  556,  556,  556,  556,  889,  556,  556,  556,  556,  556,  278,  278,  278,  278,  611,  611,  611,  611,  611,  611,  611,  584,  611,  611,  611,  611,  611,  556,  611,  556];

type BaseFont = 'Helvetica' | 'Helvetica-Bold' | 'Helvetica-Oblique' | 'Helvetica-BoldOblique' | 'Times-Roman' | 'Times-Bold' | 'Times-Italic' | 'Times-BoldItalic' | 'Courier' | 'Courier-Bold' | 'Courier-Oblique' | 'Courier-BoldOblique';

/** The standard font for a family, weight and style. */
function baseFont(family: string | undefined, bold: boolean, italic: boolean): BaseFont {
  const f = (family ?? 'Helvetica').toLowerCase();
  const isBold = bold || /bold/.test(f);
  if (f.startsWith('times')) return isBold ? (italic ? 'Times-BoldItalic' : 'Times-Bold') : italic ? 'Times-Italic' : 'Times-Roman';
  if (f.startsWith('courier')) return isBold ? (italic ? 'Courier-BoldOblique' : 'Courier-Bold') : italic ? 'Courier-Oblique' : 'Courier';
  return isBold ? (italic ? 'Helvetica-BoldOblique' : 'Helvetica-Bold') : italic ? 'Helvetica-Oblique' : 'Helvetica';
}

const TIMES = [250,  333,  408,  500,  500,  833,  778,  180,  333,  333,  500,  564,  250,  333,  250,  278,  500,  500,  500,  500,  500,  500,  500,  500,  500,  500,  278,  278,  564,  564,  564,  444,  921,  722,  667,  667,  722,  611,  556,  722,  722,  333,  389,  722,  611,  889,  722,  722,  556,  722,  667,  556,  611,  722,  722,  944,  722,  722,  611,  333,  278,  333,  469,  500,  333,  444,  500,  444,  500,  444,  333,  500,  500,  278,  278,  500,  278,  778,  500,  500,  500,  500,  333,  389,  278,  500,  500,  722,  500,  500,  444,  480,  200,  480,  541,  761,  500,  0,  333,  500,  444,  1000,  500,  500,  333,  1000,  556,  333,  889,  0,  611,  0,  0,  333,  333,  444,  444,  350,  500,  1000,  333,  980,  389,  333,  722,  0,  444,  722,  250,  333,  500,  500,  500,  500,  200,  500,  333,  760,  276,  500,  564,  333,  760,  333,  400,  564,  300,  300,  333,  500,  453,  250,  333,  300,  310,  500,  750,  750,  750,  444,  722,  722,  722,  722,  722,  722,  889,  667,  611,  611,  611,  611,  333,  333,  333,  333,  722,  722,  722,  722,  722,  722,  722,  564,  722,  722,  722,  722,  722,  722,  556,  500,  444,  444,  444,  444,  444,  444,  667,  444,  444,  444,  444,  444,  278,  278,  278,  278,  500,  500,  500,  500,  500,  500,  500,  564,  500,  500,  500,  500,  500,  500,  500,  500];
const TIMES_B = [250,  333,  555,  500,  500,  1000,  833,  278,  333,  333,  500,  570,  250,  333,  250,  278,  500,  500,  500,  500,  500,  500,  500,  500,  500,  500,  333,  333,  570,  570,  570,  500,  930,  722,  667,  722,  722,  667,  611,  778,  778,  389,  500,  778,  667,  944,  722,  778,  611,  778,  722,  556,  667,  722,  722,  1000,  722,  722,  667,  333,  278,  333,  581,  500,  333,  500,  556,  444,  556,  444,  333,  500,  556,  278,  333,  556,  278,  833,  556,  500,  556,  556,  444,  389,  333,  556,  500,  722,  500,  500,  444,  394,  220,  394,  520,  761,  500,  0,  333,  500,  500,  1000,  500,  500,  333,  1000,  556,  333,  1000,  0,  667,  0,  0,  333,  333,  500,  500,  350,  500,  1000,  333,  1000,  389,  333,  722,  0,  444,  722,  250,  333,  500,  500,  500,  500,  220,  500,  333,  747,  300,  500,  570,  333,  747,  333,  400,  570,  300,  300,  333,  556,  540,  250,  333,  300,  330,  500,  750,  750,  750,  500,  722,  722,  722,  722,  722,  722,  1000,  722,  667,  667,  667,  667,  389,  389,  389,  389,  722,  722,  778,  778,  778,  778,  778,  570,  778,  722,  722,  722,  722,  722,  611,  556,  500,  500,  500,  500,  500,  500,  722,  444,  444,  444,  444,  444,  278,  278,  278,  278,  500,  556,  500,  500,  500,  500,  500,  570,  500,  556,  556,  556,  556,  500,  556,  500];
const TIMES_I = [250,  333,  420,  500,  500,  833,  778,  214,  333,  333,  500,  675,  250,  333,  250,  278,  500,  500,  500,  500,  500,  500,  500,  500,  500,  500,  333,  333,  675,  675,  675,  500,  920,  611,  611,  667,  722,  611,  611,  722,  722,  333,  444,  667,  556,  833,  667,  722,  611,  722,  611,  500,  556,  722,  611,  833,  611,  556,  556,  389,  278,  389,  422,  500,  333,  500,  500,  444,  500,  444,  278,  500,  500,  278,  278,  444,  278,  722,  500,  500,  500,  500,  389,  389,  278,  500,  444,  667,  444,  444,  389,  400,  275,  400,  541,  761,  500,  0,  333,  500,  556,  889,  500,  500,  333,  1000,  500,  333,  944,  0,  556,  0,  0,  333,  333,  556,  556,  350,  500,  889,  333,  980,  389,  333,  667,  0,  389,  556,  250,  389,  500,  500,  500,  500,  275,  500,  333,  760,  276,  500,  675,  333,  760,  333,  400,  675,  300,  300,  333,  500,  523,  250,  333,  300,  310,  500,  750,  750,  750,  500,  611,  611,  611,  611,  611,  611,  889,  667,  611,  611,  611,  611,  333,  333,  333,  333,  722,  667,  722,  722,  722,  722,  722,  675,  722,  722,  722,  722,  722,  556,  611,  500,  500,  500,  500,  500,  500,  500,  667,  444,  444,  444,  444,  444,  278,  278,  278,  278,  500,  500,  500,  500,  500,  500,  500,  675,  500,  500,  500,  500,  500,  444,  500,  444];
const TIMES_BI = [250,  389,  555,  500,  500,  833,  778,  278,  333,  333,  500,  570,  250,  333,  250,  278,  500,  500,  500,  500,  500,  500,  500,  500,  500,  500,  333,  333,  570,  570,  570,  500,  832,  667,  667,  667,  722,  667,  667,  722,  778,  389,  500,  667,  611,  889,  722,  722,  611,  722,  667,  556,  611,  722,  667,  889,  667,  611,  611,  333,  278,  333,  570,  500,  333,  500,  500,  444,  500,  444,  333,  500,  556,  278,  278,  500,  278,  778,  556,  500,  500,  500,  389,  389,  278,  556,  444,  667,  500,  444,  389,  348,  220,  348,  570,  761,  500,  0,  333,  500,  500,  1000,  500,  500,  333,  1000,  556,  333,  944,  0,  611,  0,  0,  333,  333,  500,  500,  350,  500,  1000,  333,  1000,  389,  333,  722,  0,  389,  611,  250,  389,  500,  500,  500,  500,  220,  500,  333,  747,  266,  500,  606,  333,  747,  333,  400,  570,  300,  300,  333,  576,  500,  250,  333,  300,  300,  500,  750,  750,  750,  500,  667,  667,  667,  667,  667,  667,  944,  667,  667,  667,  667,  667,  389,  389,  389,  389,  722,  722,  722,  722,  722,  722,  722,  570,  722,  722,  722,  722,  722,  611,  611,  500,  500,  500,  500,  500,  500,  500,  722,  444,  444,  444,  444,  444,  278,  278,  278,  278,  500,  556,  500,  500,  500,  500,  500,  570,  500,  556,  556,  556,  556,  444,  500,  444];

function charWidth(font: BaseFont, code: number): number {
  if (font.startsWith('Courier')) return 600;
  const bold = font.includes('Bold');
  const italic = font.includes('Italic');
  const table = font.startsWith('Times') ? (bold ? (italic ? TIMES_BI : TIMES_B) : italic ? TIMES_I : TIMES) : bold ? HELV_B : HELV;
  return code >= 32 && code <= 255 && table[code - 32] ? table[code - 32] : font.startsWith('Times') ? 500 : 556;
}

/* ---------------- custom TrueType faces ---------------- */

interface CustomFace {
  kind: 'ttf';
  font: TrueTypeFont;
  weight: number;
  italic: boolean;
  /** Glyphs drawn, with the text each stands for (for copy and search). */
  used: Map<number, string>;
  /** Shaped runs, cached for the export (layout measures the same text many times). */
  runs: Map<string, ShapedGlyph[]>;
}
type FontKey = BaseFont | CustomFace;
const isCustom = (f: FontKey): f is CustomFace => typeof f !== 'string';
/** Set while an export runs: the face used for text the standard fonts can't show. */
let FALLBACK: CustomFace[] = [];

function pickFace(faces: CustomFace[], bold: boolean, italic: boolean, weight?: number): CustomFace {
  const want = weight ?? (bold ? 700 : 400);
  return [...faces].sort((a, b) => (a.italic === italic ? 0 : 1000) + Math.abs(a.weight - want) - ((b.italic === italic ? 0 : 1000) + Math.abs(b.weight - want)))[0];
}
const canWinAnsi = (text: string) => {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (!((c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WIN_ANSI_EXTRA[ch] != null || c === 9 || c === 10 || c === 13)) return false;
  }
  return true;
};
/** How many of the letters in a text a face has glyphs for (spaces and punctuation don't count). */
function coverage(text: string, f: CustomFace): number {
  let n = 0;
  for (const ch of text) if (/\p{L}|\p{M}|\p{N}/u.test(ch) && f.font.glyph(ch.codePointAt(0)!) !== 0) n++;
  return n;
}
const letters = (text: string) => [...text].filter((ch) => /\p{L}|\p{M}|\p{N}/u.test(ch)).length;

/**
 * The face that will actually draw this text: the chosen font when it has every letter; otherwise the
 * registered font family that covers the most of it (so Tamil text picks your Tamil font, Thai your Thai font).
 */
function faceFor(text: string, font: FontKey): FontKey {
  if (!isCustom(font) && (!FALLBACK.length || canWinAnsi(text))) return font;
  const need = letters(text);
  if (isCustom(font) && coverage(text, font) >= need) return font;
  const bold = isCustom(font) ? font.weight >= 600 : font.includes('Bold');
  const italic = isCustom(font) ? font.italic : /Italic|Oblique/.test(font);
  let best: FontKey = font;
  let bestN = isCustom(font) ? coverage(text, font) : -1;
  for (const faces of CUSTOM.values()) {
    const f = pickFace(faces, bold, italic);
    const n = coverage(text, f);
    if (n > bestN) [best, bestN] = [f, n];
  }
  return best;
}
const shaped = (text: string, f: CustomFace) => shapeArabic(text, (cp) => f.font.glyph(cp) !== 0);

/** WinAnsi bytes for a string (characters outside it become '?'). */
const WIN_ANSI_EXTRA: Record<string, number> = { '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
function winAnsi(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out.push(c);
    else if (WIN_ANSI_EXTRA[ch] != null) out.push(WIN_ANSI_EXTRA[ch]);
    else if (c === 9) out.push(32);
    else out.push(63);
  }
  return out;
}

/** Mixed right-to-left and left-to-right text (e.g. Arabic with digits) keeps the built-in bidi path. */
const STRONG_RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const COMPLEX = /[\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff]/;
const INDIC_THAI = '\\p{sc=Deva}\\p{sc=Beng}\\p{sc=Guru}\\p{sc=Gujr}\\p{sc=Orya}\\p{sc=Taml}\\p{sc=Telu}\\p{sc=Knda}\\p{sc=Mlym}\\p{sc=Sinh}\\p{sc=Thai}\\p{sc=Laoo}';
const STRONG_LTR_OR_DIGIT = new RegExp(`[A-Za-z0-9\\u00c0-\\u024f${INDIC_THAI}]`, 'u');

/** The glyphs that draw a piece of text with a TrueType / OpenType face, in drawing order. */
function glyphRun(text: string, f: CustomFace, rtl: boolean): ShapedGlyph[] {
  const key = `${rtl ? 'r' : 'l'}${text}`;
  const hit = f.runs.get(key);
  if (hit) return hit;
  const shaper = getPdfShaper();
  let run: ShapedGlyph[];
  if (shaper && !(STRONG_RTL.test(text) && STRONG_LTR_OR_DIGIT.test(text))) {
    run = shaper.shape(f.font.data, text, STRONG_RTL.test(text) ? true : false);
  } else {
    run = [];
    for (const ch of visualOrder(shaped(text, f), rtl)) {
      const gid = f.font.glyph(ch.codePointAt(0)!);
      run.push({ gid, advance: f.font.advance(gid), dx: 0, dy: 0, text: ch });
    }
  }
  if (f.runs.size > 5000) f.runs.clear();
  f.runs.set(key, run);
  return run;
}

/**
 * Text that mixes scripts no single font covers (e.g. Hindi and Kannada in one title) is split into runs,
 * each drawn with a font that has its letters. Spaces and punctuation stay with the run they sit in.
 * Right-to-left text and text one font covers stay as one run.
 */
function fontRuns(text: string, font: FontKey): Array<{ text: string; face: FontKey }> {
  const whole = faceFor(text, font);
  if (!CUSTOM.size || STRONG_RTL.test(text)) return [{ text, face: whole }];
  const need = letters(text);
  if (isCustom(whole) ? coverage(text, whole) >= need : canWinAnsi(text)) return [{ text, face: whole }];
  const faces = [...(isCustom(font) ? [font] : []), ...[...CUSTOM.values()].map((f) => pickFace(f, isCustom(font) ? font.weight >= 600 : font.includes('Bold'), isCustom(font) ? font.italic : /Italic|Oblique/.test(font)))];
  const faceOfChar = (ch: string): FontKey | null => {
    if (!/\p{L}|\p{M}|\p{N}/u.test(ch)) return null; // neutral: joins the current run
    if (!isCustom(font) && canWinAnsi(ch)) return font;
    const cp = ch.codePointAt(0)!;
    return faces.find((f) => isCustom(f) && f.font.glyph(cp) !== 0) ?? whole;
  };
  const canDraw = (f: FontKey, ch: string) => (isCustom(f) ? f.font.glyph(ch.codePointAt(0)!) !== 0 : canWinAnsi(ch));
  const runs: Array<{ text: string; face: FontKey }> = [];
  for (const ch of text) {
    let f = faceOfChar(ch);
    const last = runs[runs.length - 1];
    // a space or punctuation mark the current font lacks (e.g. · in a Devanagari font) goes to one that has it
    if (f === null && last && !canDraw(last.face, ch)) f = [font, ...faces].find((x) => canDraw(x, ch)) ?? last.face;
    if (last && (f === null || f === last.face)) last.text += ch;
    else if (!last && f === null) runs.push({ text: ch, face: whole });
    else runs.push({ text: ch, face: f ?? whole });
  }
  // a leading neutral run joins the first real run
  if (runs.length > 1 && !letters(runs[0].text)) {
    runs[1].text = runs[0].text + runs[1].text;
    runs.shift();
  }
  return runs;
}

function textWidth(text: string, font: FontKey, size: number): number {
  const runs = fontRuns(text, font);
  if (runs.length > 1) return runs.reduce((w, r) => w + runWidth(r.text, r.face, size), 0);
  return runWidth(text, runs[0].face, size);
}

function runWidth(text: string, f: FontKey, size: number): number {
  let w = 0;
  if (isCustom(f)) {
    for (const g of glyphRun(text, f, false)) w += g.advance;
    return (w * size) / f.font.unitsPerEm;
  }
  for (const c of winAnsi(text)) w += charWidth(f, c);
  return (w * size) / 1000;
}

/**
 * The operators that show text: `(…) Tj` for the standard fonts; for TrueType / OpenType faces, glyph ids
 * in a TJ array whose numbers carry the shaped advances and mark offsets (and Ts for raised or lowered marks).
 */
function showText(text: string, f: FontKey, rtl: boolean, size: number): string {
  if (!isCustom(f)) return `${pdfString(winAnsi(rtl || /[\u0590-\u08ff]/.test(text) ? visualOrder(text, rtl) : text))} Tj`;
  const k = 1000 / f.font.unitsPerEm;
  const ops: string[] = [];
  let parts: string[] = [];
  let pending = 0; // a TJ adjustment waiting to be written (thousandths of the font size, positive moves left)
  let rise = 0;
  const flush = () => {
    if (pending) parts.push(num(pending));
    pending = 0;
    if (parts.length) ops.push(`[${parts.join(' ')}] TJ`);
    parts = [];
  };
  for (const g of glyphRun(text, f, rtl)) {
    if (g.dy !== rise) {
      flush();
      rise = g.dy;
      ops.push(`${num((rise * size) / f.font.unitsPerEm)} Ts`);
    }
    if (!f.used.has(g.gid) || (!f.used.get(g.gid) && g.text)) f.used.set(g.gid, g.text);
    pending -= g.dx * k;
    if (Math.abs(pending) > 0.001) parts.push(num(pending));
    pending = 0;
    const hex = g.gid.toString(16).padStart(4, '0');
    const last = parts.length - 1;
    // glyphs with no adjustment between them share one string
    if (last >= 0 && parts[last].endsWith('>')) parts[last] = `${parts[last].slice(0, -1)}${hex}>`;
    else parts.push(`<${hex}>`);
    // the font's own width for this glyph is what the viewer advances; correct it to the shaped advance
    pending = (f.font.advance(g.gid) - g.advance + g.dx) * k;
  }
  pending = Math.abs(pending) > 0.001 ? pending : 0;
  flush();
  if (rise) ops.push('0 Ts');
  // Shaped scripts re-order and merge letters; ActualText gives copy, search and screen readers the
  // text in reading order.
  if (COMPLEX.test(text)) return `/Span << /ActualText ${pdfText(text)} >> BDC ${ops.join(' ')} EMC`;
  return ops.join(' ');
}

/** A PDF text string: a literal when WinAnsi can hold it, else UTF-16BE (for titles and other metadata). */
function pdfText(text: string): string {
  if (canWinAnsi(text)) return pdfString(winAnsi(text));
  let h = '<FEFF';
  for (let i = 0; i < text.length; i++) h += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `${h}>`;
}

/** A PDF string literal for WinAnsi bytes. */
function pdfString(bytes: number[]): string {
  let s = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) s += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) s += `\\${b.toString(8).padStart(3, '0')}`;
    else s += String.fromCharCode(b);
  }
  return `${s})`;
}

/** '#rgb', '#rrggbb', 'rgb()', 'rgba()' → [r, g, b] in 0..1, or null. */
export function pdfColor(c: string | undefined | null): [number, number, number] | null {
  if (!c) return null;
  const t = c.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(t);
  if (m) return m[1].split('').map((x) => parseInt(x + x, 16) / 255) as [number, number, number];
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(t);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16) / 255) as [number, number, number];
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(t);
  if (m) return [m[1], m[2], m[3]].map((x) => Math.min(255, Number(x)) / 255) as [number, number, number];
  const named: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080', transparent: '' };
  return named[t.toLowerCase()] ? pdfColor(named[t.toLowerCase()]) : null;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const pad4 = (p: number | PdfMargin | undefined, fallback: number): Required<PdfMargin> => {
  if (typeof p === 'number') return { top: p, right: p, bottom: p, left: p };
  return { top: p?.top ?? fallback, right: p?.right ?? fallback, bottom: p?.bottom ?? fallback, left: p?.left ?? fallback };
};

/* ---------------- document writer ---------------- */

interface PageOut { ops: string[]; links: Array<{ rect: [number, number, number, number]; uri: string }> }

class PdfDoc {
  /** 1.6 once a font with CFF outlines is embedded (FontFile3 /OpenType); 1.4 otherwise. */
  version = '1.4';
  fonts = new Map<FontKey, string>();
  images = new Map<string, { ref: string; img: DecodedImage }>();
  pages: PageOut[] = [];
  opacityStates = new Map<number, string>();
  constructor(readonly width: number, readonly height: number) {}
  /** An image XObject name (embedded once per image id); null when the image can't be decoded. */
  imageRef(image: PdfImage): { ref: string; img: DecodedImage } | null {
    let e = this.images.get(image.id);
    if (!e) {
      try {
        e = { ref: `Im${this.images.size + 1}`, img: decodeImage(image.base64, image.imageType) };
      } catch (err) {
        console.warn('Aurum Grid PDF export: image skipped', image.id, (err as Error).message);
        return null;
      }
      this.images.set(image.id, e);
    }
    return e;
  }
  fontRef(f: FontKey): string {
    let r = this.fonts.get(f);
    if (!r) {
      r = `F${this.fonts.size + 1}`;
      this.fonts.set(f, r);
    }
    return r;
  }
  gs(opacity: number): string {
    const k = Math.round(opacity * 100) / 100;
    let r = this.opacityStates.get(k);
    if (!r) {
      r = `GS${this.opacityStates.size + 1}`;
      this.opacityStates.set(k, r);
    }
    return r;
  }
  newPage(): PageOut {
    const p = { ops: [], links: [] };
    this.pages.push(p);
    return p;
  }
  /** Serialise: catalog, pages, fonts, content streams, link annotations, info. */
  bytes(info: { title?: string; language?: string }): Uint8Array {
    type Obj = string | { dict: string; data: Uint8Array };
    const objs: Obj[] = [];
    const add = (body: Obj) => objs.push(body) - 1 + 1; // object numbers are 1-based
    const catalogNo = add('');
    const pagesNo = add('');
    const fontNos = new Map<string, number>();
    const enc0 = new TextEncoder();
    for (const [f, ref] of this.fonts) {
      if (!isCustom(f)) {
        fontNos.set(ref, add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`));
        continue;
      }
      const t = f.font;
      const k = 1000 / t.unitsPerEm;
      const name = `AGRD${ref}+${t.name}`;
      // TrueType outlines: our own subsetter. CFF outlines (.otf): HarfBuzz's subsetter when it is
      // turned on (glyph ids kept), else the whole font file.
      let file: number;
      if (t.cff) {
        const sub = getPdfShaper()?.subset?.(t.data, f.used.keys()) ?? t.data;
        file = add({ dict: '/Subtype /OpenType', data: sub });
        this.version = '1.6';
      } else {
        const sub = subsetTrueType(t.data, f.used.keys());
        file = add({ dict: `/Length1 ${sub.length}`, data: sub });
      }
      const desc = add(`<< /Type /FontDescriptor /FontName /${name} /Flags ${t.italicAngle ? 96 : 32} /FontBBox [${t.bbox.map((v) => Math.round(v * k)).join(' ')}] /ItalicAngle ${num(t.italicAngle)} /Ascent ${Math.round(t.ascent * k)} /Descent ${Math.round(t.descent * k)} /CapHeight ${Math.round(t.capHeight * k)} /StemV ${t.weight >= 600 ? 140 : 80} /${t.cff ? 'FontFile3' : 'FontFile2'} ${file} 0 R >>`);
      const gids = [...f.used.keys()].sort((a, b) => a - b);
      const w = gids.map((g) => `${g} [${Math.round(t.advance(g) * k)}]`).join(' ');
      const cid = add(`<< /Type /Font /Subtype /${t.cff ? 'CIDFontType0' : 'CIDFontType2'} /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${desc} 0 R /DW ${Math.round(t.advance(0) * k)} /W [${w}]${t.cff ? '' : ' /CIDToGIDMap /Identity'} >>`);
      const utf16 = (s: string) => {
        let h = '';
        for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
        return h;
      };
      const chunks: string[] = [];
      for (let i = 0; i < gids.length; i += 100) {
        const part = gids.slice(i, i + 100).filter((g) => f.used.get(g));
        if (part.length) chunks.push(`${part.length} beginbfchar\n${part.map((g) => `<${g.toString(16).padStart(4, '0')}> <${utf16(f.used.get(g)!)}>`).join('\n')}\nendbfchar`);
      }
      const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n${chunks.join('\n')}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
      const toUni = add({ dict: '', data: enc0.encode(cmap) });
      fontNos.set(ref, add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${toUni} 0 R >>`));
    }
    const imgNos = new Map<string, number>();
    for (const { ref, img } of this.images.values()) {
      const sm = img.smask ? add({ dict: `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8`, data: img.smask }) : 0;
      imgNos.set(ref, add({ dict: `${img.dict}${sm ? ` /SMask ${sm} 0 R` : ''}`, data: img.data }));
    }
    const xobjDict = imgNos.size ? ` /XObject << ${[...imgNos].map(([ref, n]) => `/${ref} ${n} 0 R`).join(' ')} >>` : '';
    const gsNos = new Map<string, number>();
    for (const [op, ref] of this.opacityStates) gsNos.set(ref, add(`<< /Type /ExtGState /ca ${op} /CA ${op} >>`));
    const fontDict = [...fontNos].map(([ref, n]) => `/${ref} ${n} 0 R`).join(' ');
    const gsDict = gsNos.size ? ` /ExtGState << ${[...gsNos].map(([ref, n]) => `/${ref} ${n} 0 R`).join(' ')} >>` : '';
    const pageNos: number[] = [];
    for (const page of this.pages) {
      const stream = page.ops.join('\n');
      const contentNo = add(`<< /Length ${new TextEncoder().encode(stream).length} >>\nstream\n${stream}\nendstream`);
      const annots = page.links.map((l) => add(`<< /Type /Annot /Subtype /Link /Rect [${l.rect.map(num).join(' ')}] /Border [0 0 0] /A << /S /URI /URI ${pdfString(winAnsi(l.uri))} >> >>`));
      const annotStr = annots.length ? ` /Annots [${annots.map((n) => `${n} 0 R`).join(' ')}]` : '';
      pageNos.push(add(`<< /Type /Page /Parent ${pagesNo} 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << ${fontDict} >>${gsDict}${xobjDict} >> /Contents ${contentNo} 0 R${annotStr} >>`));
    }
    objs[pagesNo - 1] = `<< /Type /Pages /Kids [${pageNos.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageNos.length} >>`;
    objs[catalogNo - 1] = `<< /Type /Catalog /Pages ${pagesNo} 0 R${info.language ? ` /Lang ${pdfString(winAnsi(info.language))}` : ''} >>`;
    const infoNo = add(`<< /Producer (Aurum Grid)${info.title ? ` /Title ${pdfText(info.title)}` : ''} >>`);
    const enc = new TextEncoder();
    const parts: Uint8Array[] = [];
    let offset = 0;
    const push = (s: string) => {
      const b = enc.encode(s);
      parts.push(b);
      offset += b.length;
    };
    push(`%PDF-${this.version}\n%âãÏÓ\n`);
    const offsets: number[] = [];
    objs.forEach((body, i) => {
      offsets.push(offset);
      if (typeof body === 'string') push(`${i + 1} 0 obj\n${body}\nendobj\n`);
      else {
        push(`${i + 1} 0 obj\n<< /Length ${body.data.length}${body.dict ? ` ${body.dict}` : ''} >>\nstream\n`);
        parts.push(body.data);
        offset += body.data.length;
        push('\nendstream\nendobj\n');
      }
    });
    const xref = offset;
    push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
    push(`trailer\n<< /Size ${objs.length + 1} /Root ${catalogNo} 0 R /Info ${infoNo} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(offset);
    let p = 0;
    for (const b of parts) {
      out.set(b, p);
      p += b.length;
    }
    return out;
  }
}

/* ---------------- layout ---------------- */

interface Resolved {
  font: FontKey;
  rtl: boolean | null;
  size: number;
  color: [number, number, number];
  bg: [number, number, number] | null;
  border: [number, number, number] | null;
  borderWidth: number;
  padding: Required<PdfMargin>;
  align: 'left' | 'center' | 'right';
  wrap: boolean;
  maxLines?: number;
  overflow: 'clip' | 'ellipsis';
  lineHeight: number;
}

/** Custom families by lower-case name, set while an export runs. */
let CUSTOM = new Map<string, CustomFace[]>();

function resolve(style: PdfCellStyle, fallbackBold: boolean): Resolved {
  const size = style.fontSize ?? 10;
  const weight = style.fontWeight;
  const bold = weight === 'bold' || (typeof weight === 'number' && weight >= 600) || (weight == null && fallbackBold);
  const italic = style.fontStyle === 'italic' || style.fontStyle === 'oblique';
  const border = pdfColor(style.borderColor);
  return {
    font: CUSTOM.get(String(style.fontFamily ?? '').toLowerCase()) ? pickFace(CUSTOM.get(String(style.fontFamily).toLowerCase())!, bold, italic, typeof weight === 'number' ? weight : undefined) : baseFont(style.fontFamily, bold, italic),
    rtl: style.direction === 'rtl' ? true : style.direction === 'ltr' ? false : null,
    size,
    color: pdfColor(style.color) ?? [0.07, 0.07, 0.07],
    bg: pdfColor(style.backgroundColor),
    border,
    borderWidth: style.borderWidth ?? (border ? 1 : 0),
    padding: pad4(style.padding, 4),
    align: style.alignment ?? 'left',
    wrap: !!style.wrapText,
    maxLines: style.maxLines,
    overflow: style.overflow ?? 'ellipsis',
    lineHeight: style.lineHeight ?? Math.max(size * 1.2, size),
  };
}

/** Grapheme segmenter: cuts never split a conjunct or a base letter from its marks. */
const SEG = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
/** The grapheme boundaries in a string (offsets), for breaking long words. */
function boundaries(s: string): number[] {
  if (!SEG) return Array.from({ length: s.length }, (_, i) => i + 1);
  const out: number[] = [];
  for (const g of SEG.segment(s)) out.push(g.index + g.segment.length);
  return out;
}

/** Lines of text for a cell width (wrapping on spaces; very long words break). */
function layoutLines(input: string, r: Resolved, width: number): string[] {
  // a PDF cell can't show more than this; very long values are clipped before measuring
  const text = input.length > 20_000 ? `${input.slice(0, 20_000)}…` : input;
  const avail = Math.max(1, width - r.padding.left - r.padding.right);
  /** The longest prefix (cut at a grapheme boundary) that fits: binary search, not one character at a time. */
  const longestFitting = (s: string, suffix = '') => {
    const b = boundaries(s);
    let lo = 0;
    let hi = b.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (textWidth(`${s.slice(0, b[mid - 1])}${suffix}`, r.font, r.size) <= avail) lo = mid;
      else hi = mid - 1;
    }
    return lo ? s.slice(0, b[lo - 1]) : '';
  };
  const fit = (s: string) => {
    if (textWidth(s, r.font, r.size) <= avail) return s;
    if (r.overflow === 'clip') return longestFitting(s);
    const t = longestFitting(s, '…');
    return t ? `${t}…` : '';
  };
  const raw = r.wrap ? text.split(/\r?\n/) : [text.replace(/\r?\n/g, ' ')];
  if (!r.wrap) return [fit(raw[0])];
  const lines: string[] = [];
  for (const para of raw) {
    let line = '';
    for (const word of para.split(/ +/)) {
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, r.font, r.size) <= avail) line = next;
      else {
        if (line) lines.push(line);
        line = word;
        while (textWidth(line, r.font, r.size) > avail && boundaries(line).length > 1) {
          // at least one character per line, so a very narrow column still makes progress
          const head = longestFitting(line) || line.slice(0, boundaries(line)[0]);
          lines.push(head);
          line = line.slice(head.length);
        }
      }
    }
    lines.push(line);
  }
  if (r.maxLines && lines.length > r.maxLines) {
    const kept = lines.slice(0, r.maxLines);
    kept[kept.length - 1] = fit(`${kept[kept.length - 1]}…`.replace(/……$/, '…'));
    return kept;
  }
  return lines;
}

/** CSS-like grid styles (cellStyle, rowStyle, headerStyle) → PDF style. */
function fromCss(css: Record<string, unknown> | null | undefined): PdfCellStyle {
  if (!css) return {};
  const out: PdfCellStyle = {};
  const get = (k: string, kebab: string) => (css[k] ?? css[kebab]) as string | undefined;
  const bg = get('backgroundColor', 'background-color') ?? (css.background as string | undefined);
  if (bg) out.backgroundColor = bg;
  if (css.color) out.color = String(css.color);
  const fw = get('fontWeight', 'font-weight');
  if (fw != null) out.fontWeight = String(fw) === 'bold' || Number(fw) >= 600 ? 'bold' : 'normal';
  const fs = get('fontStyle', 'font-style');
  if (fs === 'italic' || fs === 'oblique') out.fontStyle = 'italic';
  const ta = get('textAlign', 'text-align');
  if (ta === 'left' || ta === 'center' || ta === 'right') out.alignment = ta;
  if (ta === 'end') out.alignment = 'right';
  return out;
}

const XLSX_PDF_MIME = 'application/pdf';

declare module '@aurum-grid/core' {
  interface Grid<T> {
    /** The grid's data as a PDF file (AG Grid getDataAsPdf). */
    getDataAsPdf(params?: PdfExportParams): Blob;
    /** Download the grid's data as a PDF file. */
    exportDataAsPdf(params?: PdfExportParams): void;
  }
}

/** Build the PDF bytes for a grid. */
export function buildGridPdf(grid: Grid<any>, input: PdfExportParams = {}): Uint8Array {
  const p0: PdfExportParams = { ...(grid.options.defaultPdfExportParams as PdfExportParams | undefined), ...input };
  const families = new Map<string, CustomFace[]>();
  for (const fam of p0.fonts ?? []) {
    const faces = (fam.faces ?? []).map((face): CustomFace => {
      const w = face.weight === 'bold' ? 700 : face.weight === 'normal' || face.weight == null ? 400 : Number(face.weight);
      return { kind: 'ttf', font: parseTrueType(face.data), weight: w, italic: face.style === 'italic' || face.style === 'oblique', used: new Map(), runs: new Map() };
    });
    if (faces.length) families.set(fam.family.toLowerCase(), faces);
  }
  const prev = [CUSTOM, FALLBACK] as const;
  CUSTOM = families;
  FALLBACK = [...families.values()][0] ?? [];
  try {
    return buildPdf(grid, p0);
  } finally {
    [CUSTOM, FALLBACK] = prev;
  }
}

function buildPdf(grid: Grid<any>, input: PdfExportParams): Uint8Array {
  const p: PdfExportParams = { ...(grid.options.defaultPdfExportParams as PdfExportParams | undefined), ...input };
  const ctx = { api: grid, context: grid.options.context };
  const theme = grid.getThemeTokens();
  const colors: Required<PdfColors> = {
    backgroundColor: p.colors?.backgroundColor ?? '#ffffff',
    dataBackgroundColor: p.colors?.dataBackgroundColor ?? '#ffffff',
    oddRowBackgroundColor: p.colors?.oddRowBackgroundColor ?? (theme.scheme === 'light' ? theme.rowAltBg : '#f6f6f6'),
    foregroundColor: p.colors?.foregroundColor ?? '#111111',
    headerBackgroundColor: p.colors?.headerBackgroundColor ?? (theme.scheme === 'light' ? theme.headerBg : '#eeeeee'),
    headerTextColor: p.colors?.headerTextColor ?? '#111111',
    borderColor: p.colors?.borderColor ?? (theme.scheme === 'light' ? theme.border : '#cccccc'),
  };
  // page
  let [pw, ph] = p.page?.size && typeof p.page.size === 'object' ? [p.page.size.width, p.page.size.height] : p.page?.size === 'Letter' ? [612, 792] : [595.28, 841.89];
  if ((p.page?.orientation ?? 'landscape') === 'landscape' && pw < ph) [pw, ph] = [ph, pw];
  const margin = pad4(p.page?.margin, 36);
  const doc = new PdfDoc(pw, ph);
  const sheet = grid.buildExport(p as never, 'pdf');
  let cols = sheet.columns;
  const rtl = p.direction === 'rtl' || (p.direction == null && !!grid.options.enableRtl);
  const order = cols.map((_, i) => i);
  if (rtl) order.reverse();
  cols = order.map((i) => sheet.columns[i]);
  const bodyBase: PdfCellStyle = { fontFamily: 'Helvetica', fontSize: 10, padding: 4, color: colors.foregroundColor, borderColor: p.drawCellBorders === false ? undefined : colors.borderColor, ...p.defaultCellStyle };
  const headBase: PdfCellStyle = { ...bodyBase, fontSize: p.defaultCellStyle?.fontSize ?? 11, color: colors.headerTextColor, backgroundColor: colors.headerBackgroundColor, ...p.defaultHeaderStyle };
  if (p.drawCellBorders === false) {
    bodyBase.borderColor = undefined;
    headBase.borderColor = undefined;
  }
  const headBold = !p.defaultHeaderStyle?.fontWeight && !/bold/i.test(String(headBase.fontFamily ?? ''));
  // column widths (points)
  const printable = pw - margin.left - margin.right;
  const autoWidth = (ci: number): number => {
    let w = 30;
    const rb = resolve(bodyBase, false);
    const rh = resolve(headBase, headBold);
    for (const row of sheet.rows) {
      if (row.kind === 'custom') continue;
      const c = row.cells[order[ci]];
      if (!c || c.covered || (c.mergeAcross ?? 0) > 0) continue;
      const r = row.kind === 'body' ? rb : rh;
      w = Math.max(w, textWidth(c.text, r.font, r.size) + r.padding.left + r.padding.right + 2);
    }
    return w;
  };
  let widths = cols.map((column, i) => {
    const spec = typeof p.columnWidth === 'function' ? p.columnWidth({ column, index: i }) ?? 'grid' : p.columnWidth ?? 'grid';
    if (typeof spec === 'number') return spec;
    if (spec === 'auto') return autoWidth(i);
    return column.actualWidth * 0.75;
  });
  const total = widths.reduce((a, b) => a + b, 0);
  if (total > printable) widths = widths.map((w) => (w * printable) / total);
  const xs: number[] = [];
  widths.reduce((x, w, i) => ((xs[i] = x), x + w), margin.left);
  const tableWidth = Math.min(printable, widths.reduce((a, b) => a + b, 0));
  const indent = p.rowGroupIndentSize ?? 12;

  // page frame: header / footer text, watermark, page background
  const hfFor = (pageNo: number): PdfHeaderFooter | undefined => (pageNo === 1 && p.headerFooterConfig?.first) || (pageNo % 2 === 0 && p.headerFooterConfig?.even) || p.headerFooterConfig?.all;
  const hfHeight = (parts?: PdfHeaderFooterContent[]) => (parts?.length ? maxOf(parts.map((x) => Math.max((x.style?.fontSize ?? 9) * 1.4, x.image ? (x.image.height ?? x.style?.fontSize ?? 9) + 4 : 0))) + 6 : 0);
  const topReserve = Math.max(hfHeight(p.headerFooterConfig?.all?.header), hfHeight(p.headerFooterConfig?.first?.header), hfHeight(p.headerFooterConfig?.even?.header));
  const bottomReserve = Math.max(hfHeight(p.headerFooterConfig?.all?.footer), hfHeight(p.headerFooterConfig?.first?.footer), hfHeight(p.headerFooterConfig?.even?.footer));
  const contentTop = ph - margin.top - topReserve;
  const contentBottom = margin.bottom + bottomReserve;

  // drawing helpers
  let page: PageOut = null as unknown as PageOut;
  let y = 0;
  const fill = (rgb: [number, number, number], x: number, yy: number, w: number, h: number) => page.ops.push(`${rgb.map(num).join(' ')} rg ${num(x)} ${num(yy)} ${num(w)} ${num(h)} re f`);
  const stroke = (rgb: [number, number, number], lw: number, x: number, yy: number, w: number, h: number) => page.ops.push(`${rgb.map(num).join(' ')} RG ${num(lw)} w ${num(x)} ${num(yy)} ${num(w)} ${num(h)} re S`);
  const isRtl = (s: string, dir: boolean | null | undefined) => dir ?? (p.direction === 'rtl' ? true : p.direction === 'ltr' ? false : p.direction === 'auto' ? firstStrongRtl(s) : rtl || firstStrongRtl(s));
  const text = (s: string, font: FontKey, size: number, rgb: [number, number, number], x: number, baseline: number, dir?: boolean | null) => {
    if (!s) return;
    const runs = fontRuns(s, font);
    const shows = runs.map((r) => `/${doc.fontRef(r.face)} ${num(size)} Tf ${showText(r.text, r.face, isRtl(r.text, dir), size)}`).join(' ');
    page.ops.push(`BT ${rgb.map(num).join(' ')} rg ${num(x)} ${num(baseline)} Td ${shows} ET`);
  };
  /** Image size in points: intrinsic at 96 DPI, or the given width / height (one of them keeps the aspect ratio). */
  const imageSize = (im: PdfImage): { w: number; h: number; ref: string } | null => {
    const e = doc.imageRef(im);
    if (!e) return null;
    const iw = e.img.width * 0.75;
    const ih = e.img.height * 0.75;
    const w = im.width ?? (im.height ? (im.height * iw) / ih : iw);
    const h = im.height ?? (im.width ? (im.width * ih) / iw : ih);
    return { w, h, ref: e.ref };
  };
  const drawImage = (ref: string, x: number, yBottom: number, w: number, h: number) => page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(yBottom)} cm /${ref} Do Q`);
  const startPage = () => {
    page = doc.newPage();
    const bg = pdfColor(colors.backgroundColor);
    if (bg && colors.backgroundColor.toLowerCase() !== '#ffffff') fill(bg, 0, 0, pw, ph);
    y = contentTop;
  };

  /** Draw one row of cells; returns its height. */
  type DrawCell = { text: string; style: PdfCellStyle; span: number; link?: string; bold?: boolean; indent?: number; image?: PdfImage };
  /** Room an image takes beside the text (its width plus the gap), and its height. */
  const imageRoom = (c: DrawCell) => {
    const sz = c.image ? imageSize(c.image) : null;
    return sz ? { ...sz, room: sz.w + (c.text ? c.image!.gap ?? 4 : 0) } : null;
  };
  const measureRow = (cells: DrawCell[], fixed?: number) => {
    let h = fixed ?? 0;
    if (fixed == null) {
      let ci = 0;
      for (const c of cells) {
        const r = resolve(c.style, !!c.bold);
        const im = imageRoom(c);
        const w = widths.slice(ci, ci + c.span).reduce((a, b) => a + b, 0) - (c.indent ?? 0) - (im?.room ?? 0);
        const lines = c.text ? layoutLines(c.text, r, w) : [];
        h = Math.max(h, lines.length * r.lineHeight + r.padding.top + r.padding.bottom, im ? im.h + r.padding.top + r.padding.bottom : 0);
        ci += c.span;
      }
    }
    return h;
  };
  const drawRow = (cells: DrawCell[], h: number) => {
    let ci = 0;
    for (const c of cells) {
      const x = xs[ci];
      const w = widths.slice(ci, ci + c.span).reduce((a, b) => a + b, 0);
      const r = resolve(c.style, !!c.bold);
      const top = y;
      if (r.bg) fill(r.bg, x, top - h, w, h);
      if (r.border && r.borderWidth > 0) stroke(r.border, r.borderWidth, x, top - h, w, h);
      const im = imageRoom(c);
      // the image sits at the start of the cell (the right in right-to-left), or at the end with alignment 'end'
      const atEnd = (c.image?.alignment === 'end') !== isRtl(c.text, r.rtl);
      let textX = x + r.padding.left + (c.indent ?? 0);
      if (im) {
        const ix = atEnd ? x + w - r.padding.right - im.w : textX;
        drawImage(im.ref, ix, top - h + (h - im.h) / 2, im.w, im.h);
        if (!atEnd) textX += im.room;
      }
      const inner = w - r.padding.left - r.padding.right - (c.indent ?? 0) - (im?.room ?? 0);
      const lines = c.text ? layoutLines(c.text, r, w - (c.indent ?? 0) - (im?.room ?? 0)) : [];
      lines.forEach((line, li) => {
        const lw = textWidth(line, r.font, r.size);
        const off = r.align === 'right' ? inner - lw : r.align === 'center' ? (inner - lw) / 2 : 0;
        const baseline = top - r.padding.top - r.size * 0.85 - li * r.lineHeight;
        text(line, r.font, r.size, r.color, textX + off, baseline, r.rtl);
      });
      // only web and mail links: a PDF link to javascript:, file: or a launch target is never written
      if (c.link && /^(https?:|mailto:)/i.test(c.link.trim()) && isSafeUrl(c.link)) page.links.push({ rect: [x, top - h, x + w, top], uri: c.link.trim() });
      ci += c.span;
    }
    y -= h;
  };

  // header rows (repeated on every page unless repeatHeader is false)
  const headerRows: Array<{ cells: DrawCell[]; h: number }> = [];
  for (const row of sheet.rows) {
    if (row.kind !== 'header' && row.kind !== 'groupHeader') continue;
    const cells: DrawCell[] = [];
    for (let i = 0; i < order.length; i++) {
      const c = row.cells[order[i]];
      if (!c) continue;
      if (c.covered && !rtl) continue;
      const span = rtl ? 1 : 1 + (c.mergeAcross ?? 0);
      let style: PdfCellStyle = { ...headBase };
      if (!p.skipGridStyles && row.kind === 'header' && c.column) {
        const hs = c.column.colDef.headerStyle as unknown;
        style = { ...style, ...fromCss(typeof hs === 'function' ? (hs as (x: unknown) => Record<string, unknown>)({ column: c.column, colDef: c.column.colDef, ...ctx }) : (hs as Record<string, unknown> | undefined)) };
      }
      const extra = p.processStyleCallback?.({ type: row.kind === 'header' ? 'header' : 'groupheader', value: c.text, accumulatedRowIndex: 0, column: c.column, ...ctx });
      if (extra) style = { ...style, ...extra };
      if (c.column?.isNumeric && !style.alignment) style.alignment = rtl ? 'left' : 'right';
      if (rtl && !style.alignment) style.alignment = 'right';
      cells.push({ text: c.covered ? '' : c.text, style, span, bold: headBold });
      if (!rtl) i += span - 1;
    }
    headerRows.push({ cells, h: 0 });
  }
  for (const hr of headerRows) hr.h = measureRow(hr.cells, p.headerRowHeight);

  const drawHeaders = () => {
    for (const hr of headerRows) drawRow(hr.cells, hr.h);
  };

  // custom content (PdfCell[][] or a string)
  const customRows = (content: unknown): DrawCell[][] => {
    if (typeof content === 'string') return [[{ text: content, style: { ...bodyBase, borderColor: undefined }, span: Math.max(1, cols.length) }]];
    if (!Array.isArray(content)) return [];
    return (content as PdfCell[][]).map((row) => {
      const cells: DrawCell[] = [];
      for (const c of row ?? []) cells.push({ text: String(c?.data?.value ?? ''), style: { ...bodyBase, ...c?.style }, span: 1 + (c?.mergeAcross ?? 0), link: c?.data?.hyperlink, image: c?.data?.image });
      const used = cells.reduce((a, c) => a + c.span, 0);
      if (used < cols.length) cells.push({ text: '', style: { ...bodyBase, borderColor: undefined }, span: cols.length - used });
      return cells;
    });
  };

  // title / subtitle
  startPage();
  const heading = (value: string | undefined, style: (PdfCellStyle & { margin?: number | PdfMargin }) | undefined, defaults: PdfCellStyle) => {
    if (!value) return;
    const r = resolve({ ...defaults, ...style }, true);
    const m = pad4(style?.margin, 0);
    y -= m.top;
    const lines = layoutLines(value, { ...r, wrap: true }, tableWidth);
    lines.forEach((line) => {
      const lw = textWidth(line, r.font, r.size);
      const x = r.align === 'center' ? margin.left + (tableWidth - lw) / 2 : r.align === 'right' ? margin.left + tableWidth - lw : margin.left;
      y -= r.lineHeight;
      text(line, r.font, r.size, r.color, x, y + r.lineHeight * 0.2, r.rtl);
    });
    y -= m.bottom + 6;
  };
  heading(p.documentTitle, p.documentTitleStyle, { fontSize: 16, fontFamily: 'Helvetica', color: colors.foregroundColor, padding: 0 });
  heading(p.documentSubtitle, p.documentSubtitleStyle, { fontSize: 12, fontFamily: 'Helvetica', fontWeight: 'normal', color: colors.foregroundColor, padding: 0 });
  if (p.coverPage && (p.documentTitle || p.documentSubtitle)) startPage();

  let headersOnPage = false;
  const ensure = (h: number, withHeaders: boolean) => {
    if (y - h < contentBottom && y < contentTop) {
      startPage();
      headersOnPage = false;
    }
    if (withHeaders && !headersOnPage && (p.repeatHeader !== false || doc.pages.length === 1)) {
      drawHeaders();
      headersOnPage = true;
    }
  };

  let accumulated = 0;
  let odd = false;
  const drawCustom = (content: unknown) => {
    for (const cells of customRows(content)) {
      const h = measureRow(cells);
      ensure(h, false);
      drawRow(cells, h);
    }
  };
  let headersDrawn = false;
  for (const row of sheet.rows) {
    if (row.kind === 'header' || row.kind === 'groupHeader') {
      if (!headersDrawn) {
        ensure(headerRows.reduce((a, r) => a + r.h, 0), false);
        drawHeaders();
        headersOnPage = true;
        headersDrawn = true;
      }
      continue;
    }
    if (row.kind === 'custom') {
      drawCustom(row.custom);
      continue;
    }
    accumulated++;
    const node = row.node!;
    let rowStyle: PdfCellStyle = { ...bodyBase, backgroundColor: odd ? colors.oddRowBackgroundColor : colors.dataBackgroundColor };
    odd = !odd;
    if (!p.skipGridStyles) {
      const rs = grid.options.rowStyle as Record<string, unknown> | undefined;
      const grs = grid.options.getRowStyle?.({ node, data: node.data, rowIndex: node.rowIndex ?? -1, api: grid, context: grid.options.context } as never) as Record<string, unknown> | undefined;
      rowStyle = { ...rowStyle, ...fromCss(rs), ...fromCss(grs) };
    }
    if (node.group || node.footer) rowStyle.fontWeight = rowStyle.fontWeight ?? 'bold';
    const rowExtra = p.processStyleCallback?.({ type: 'row', value: null, accumulatedRowIndex: accumulated, node, ...ctx });
    if (rowExtra) rowStyle = { ...rowStyle, ...rowExtra };
    const cells: DrawCell[] = order.map((oi) => {
      const c = row.cells[oi];
      const column = c.column!;
      let style: PdfCellStyle = { ...rowStyle };
      if (column.isNumeric) style.alignment = rtl ? 'left' : 'right';
      else if (rtl) style.alignment = 'right';
      if (!p.skipGridStyles) {
        const cs = column.colDef.cellStyle as unknown;
        style = { ...style, ...fromCss(typeof cs === 'function' ? (cs as (x: unknown) => Record<string, unknown>)({ value: c.value, data: node.data, node, colDef: column.colDef, column, ...ctx }) : (cs as Record<string, unknown> | undefined)) };
      }
      const isGroupCell = (node.group || node.footer) && (column.isAutoGroup || column.colId === node.field);
      const extra = p.processStyleCallback?.({ type: isGroupCell ? 'rowgroup' : 'cell', value: c.value, accumulatedRowIndex: accumulated, node, column, ...ctx });
      if (extra) style = { ...style, ...extra };
      const link = p.processCellHyperlinkCallback?.({ value: c.text, accumulatedRowIndex: accumulated, node, column, ...ctx }) ?? undefined;
      // the group column: " -> a -> b" from the export becomes an indented label
      let label = c.text;
      let ind = 0;
      if (column.isAutoGroup && / -> /.test(label) && !c.processed) {
        const parts = label.split(' -> ').filter((x, i) => i > 0 || x);
        label = parts[parts.length - 1] ?? '';
        ind = Math.max(0, parts.length - 1) * indent;
      } else if (column.isAutoGroup && !node.group) ind = Math.max(0, node.level) * indent;
      const img = p.addImageToCell?.({ value: label, accumulatedRowIndex: accumulated, node, column, ...ctx });
      if (img?.image) return { text: img.value == null ? '' : String(img.value), style, span: 1, link: link || undefined, indent: ind, image: img.image };
      return { text: label, style, span: 1, link: link || undefined, indent: ind };
    });
    const h = measureRow(cells, p.rowHeight);
    ensure(h, headersDrawn);
    drawRow(cells, h);
  }

  // header / footer text and watermark on every page
  const pageCount = doc.pages.length;
  const now = new Date();
  const fill2 = (s: string, n: number) => s.replace(/&\[Page\]/g, String(n)).replace(/&\[Pages\]/g, String(pageCount))
    .replace(/&\[Date\]/g, now.toLocaleDateString()).replace(/&\[Time\]/g, now.toLocaleTimeString());
  doc.pages.forEach((pg, i) => {
    page = pg;
    const n = i + 1;
    const hf = hfFor(n);
    const place = (parts: PdfHeaderFooterContent[] | undefined, baseline: number) => {
      const pos = ['Left', 'Center', 'Right'] as const;
      (parts ?? []).forEach((part, k) => {
        const where = part.position ?? pos[k] ?? 'Left';
        const r = resolve({ fontSize: 9, color: colors.foregroundColor, ...part.style, padding: 0 }, false);
        const s = fill2(part.value ?? '', n);
        const tw = s ? textWidth(s, r.font, r.size) : 0;
        const im = part.image ? imageSize(part.image) : null;
        const gap = im && s ? part.image!.gap ?? 4 : 0;
        const w = tw + (im ? im.w + gap : 0);
        const x = where === 'Center' ? (pw - w) / 2 : where === 'Right' ? pw - margin.right - w : margin.left;
        const imgAtEnd = part.image?.alignment === 'end';
        if (im) drawImage(im.ref, imgAtEnd ? x + tw + gap : x, baseline - 2 - (im.h - r.size) / 2, im.w, im.h);
        text(s, r.font, r.size, r.color, im && !imgAtEnd ? x + im.w + gap : x, baseline, r.rtl);
      });
    };
    place(hf?.header, ph - margin.top - 9);
    place(hf?.footer, margin.bottom);
    const wm = p.watermark;
    const pages = wm?.pages ?? 'all';
    if (wm?.text && (pages === 'all' || (pages === 'first' && n === 1) || (pages === 'odd' && n % 2 === 1) || (pages === 'even' && n % 2 === 0))) {
      const r = resolve({ fontSize: 60, color: '#888888', fontWeight: 'bold', ...wm.style, padding: 0 }, true);
      const wf = faceFor(wm.text, r.font);
      const w = textWidth(wm.text, wf, r.size);
      const a = ((wm.rotation ?? -45) * Math.PI) / 180;
      const cos = Math.cos(-a);
      const sin = Math.sin(-a);
      const cx = pw / 2 - (w / 2) * cos;
      const cy = ph / 2 - (w / 2) * sin;
      page.ops.push(`q /${doc.gs(wm.opacity ?? 0.12)} gs BT /${doc.fontRef(wf)} ${num(r.size)} Tf ${r.color.map(num).join(' ')} rg ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(cx)} ${num(cy)} Tm ${showText(wm.text, wf, isRtl(wm.text, r.rtl), r.size)} ET Q`);
    }
  });
  return doc.bytes({ title: p.documentTitle, language: p.language });
}

export const PdfExportModule: GridModule = {
  name: 'PdfExportModule',
  install(grid: Grid<any>) {
    const api = {
      getDataAsPdf: (p: PdfExportParams = {}) => {
        const bytes = buildGridPdf(grid, p);
        return new Blob([bytes as BlobPart], { type: p.mimeType ?? XLSX_PDF_MIME });
      },
      exportDataAsPdf(p: PdfExportParams = {}) {
        const merged = { ...(grid.options.defaultPdfExportParams as PdfExportParams | undefined), ...p };
        const bytes = grid.withExportingOverlay(() => buildGridPdf(grid, p));
        downloadBlob(grid.exportFileName(merged.fileName, 'export.pdf'), new Blob([bytes as BlobPart], { type: merged.mimeType ?? XLSX_PDF_MIME }));
        grid.announce(grid.t('pdfExportReady', 'PDF export ready'));
      },
    };
    Object.assign(grid, api);
    return () => {
      for (const k of Object.keys(api)) delete (grid as any)[k];
    };
  },
};
