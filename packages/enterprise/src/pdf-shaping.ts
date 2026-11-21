/**
 * Full OpenType text shaping and font subsetting for PDF export, powered by HarfBuzz.
 *
 * The built-in PDF writer joins Arabic letters and orders right-to-left text itself. Scripts that need
 * the font's own shaping rules (Devanagari, Kannada, Tamil, Telugu, Bengali, Thai, Khmer, Myanmar and
 * others: conjuncts, vowel re-ordering, stacked marks) are shaped by HarfBuzz once you turn it on.
 * HarfBuzz also subsets OpenType fonts with CFF outlines (.otf), so a PDF carries only the glyphs it uses.
 *
 *   npm install harfbuzzjs
 *
 *   import * as harfbuzz from 'harfbuzzjs';
 *   import subsetWasm from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url'; // Vite; or serve the file and pass its URL
 *   import { enablePdfShaping } from '@aurum-grid/enterprise';
 *   await enablePdfShaping({ harfbuzz, subsetWasm }); // subsetWasm is optional: it makes .otf embeds smaller
 *
 * harfbuzzjs is an optional dependency: grids that don't call enablePdfShaping() never load it.
 * HarfBuzz runs as WebAssembly: under a Content-Security-Policy, add 'wasm-unsafe-eval' to script-src.
 */

/** One shaped glyph, in font units, in visual (left-to-right drawing) order. */
export interface ShapedGlyph {
  gid: number;
  /** How far the pen moves after this glyph. */
  advance: number;
  /** Where the glyph is drawn relative to the pen (marks placed over or under a base letter). */
  dx: number;
  dy: number;
  /** The text this glyph stands for (several letters for a ligature, '' for the second part of a split vowel). */
  text: string;
}

export interface PdfShaper {
  /** Shape text with a font (the font file bytes). Returns glyphs in drawing order. */
  shape(font: Uint8Array, text: string, rtl: boolean): ShapedGlyph[];
  /** A copy of the font with only these glyphs, keeping glyph ids; null when subsetting isn't available. */
  subset?(font: Uint8Array, gids: Iterable<number>): Uint8Array | null;
}

let SHAPER: PdfShaper | null = null;

/** Use your own shaper (or null to go back to the built-in one). */
export function setPdfShaper(shaper: PdfShaper | null): void {
  SHAPER = shaper;
}
export function getPdfShaper(): PdfShaper | null {
  return SHAPER;
}

/* ---------------- HarfBuzz shaping (harfbuzzjs) ---------------- */

/** The parts of the harfbuzzjs module used here (pass `import * as harfbuzz from 'harfbuzzjs'`). */
export interface HarfBuzzLike {
  Blob: new (data: ArrayBuffer | Uint8Array) => unknown;
  Face: new (blob: any, index?: number) => { upem: number };
  Font: new (face: any) => unknown;
  Buffer: new () => {
    addText(text: string): void;
    guessSegmentProperties(): void;
    setDirection(dir: number): void;
    getGlyphInfos(): Array<{ codepoint: number; cluster: number }>;
    getGlyphPositions(): Array<{ xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }>;
  };
  shape(font: any, buffer: any, features?: unknown[]): void;
  Direction?: { LTR: number; RTL: number };
}

/** Turn a harfbuzzjs module into a shaper. */
export function createHarfBuzzShaper(hb: HarfBuzzLike, subsetter?: (font: Uint8Array, gids: Iterable<number>) => Uint8Array | null): PdfShaper {
  const fonts = new WeakMap<Uint8Array, unknown>();
  const fontFor = (data: Uint8Array) => {
    let f = fonts.get(data);
    if (!f) {
      // harfbuzzjs copies the bytes into its own memory
      const copy = data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data : data.slice();
      f = new hb.Font(new hb.Face(new hb.Blob(copy), 0));
      fonts.set(data, f);
    }
    return f;
  };
  const LTR = hb.Direction?.LTR ?? 4;
  const RTL = hb.Direction?.RTL ?? 5;
  return {
    shape(data, text, rtl) {
      const buf = new hb.Buffer();
      buf.addText(text);
      buf.guessSegmentProperties();
      buf.setDirection(rtl ? RTL : LTR);
      hb.shape(fontFor(data), buf);
      const infos = buf.getGlyphInfos();
      const pos = buf.getGlyphPositions();
      // the text behind each glyph: from its cluster to the next cluster start (UTF-16 offsets)
      const starts = [...new Set(infos.map((g) => g.cluster))].sort((a, b) => a - b);
      const end = (c: number) => starts.find((s) => s > c) ?? text.length;
      const seen = new Set<number>();
      return infos.map((g, i) => {
        const first = !seen.has(g.cluster);
        seen.add(g.cluster);
        return { gid: g.codepoint, advance: pos[i].xAdvance, dx: pos[i].xOffset, dy: pos[i].yOffset, text: first ? text.slice(g.cluster, end(g.cluster)) : '' };
      });
    },
    subset: subsetter,
  };
}

/* ---------------- HarfBuzz subsetting (harfbuzz-subset.wasm) ---------------- */

interface SubsetExports {
  memory: WebAssembly.Memory;
  malloc(n: number): number;
  free(p: number): void;
  _initialize?: () => void;
  hb_blob_create(data: number, len: number, mode: number, user: number, destroy: number): number;
  hb_blob_destroy(b: number): void;
  hb_blob_get_length(b: number): number;
  hb_blob_get_data(b: number, lenPtr: number): number;
  hb_face_create(blob: number, index: number): number;
  hb_face_destroy(f: number): void;
  hb_face_reference_blob(f: number): number;
  hb_set_add(set: number, v: number): void;
  hb_subset_input_create_or_fail(): number;
  hb_subset_input_destroy(i: number): void;
  hb_subset_input_glyph_set(i: number): number;
  hb_subset_input_set_flags(i: number, flags: number): void;
  hb_subset_or_fail(face: number, input: number): number;
}

const RETAIN_GIDS = 0x2;
const NO_HINTING = 0x1;

/** Wrap an instantiated harfbuzz-subset.wasm as a subsetter that keeps glyph ids. */
export function harfBuzzSubsetter(x: SubsetExports): (font: Uint8Array, gids: Iterable<number>) => Uint8Array | null {
  return (font, gids) => {
    const fontPtr = x.malloc(font.byteLength);
    new Uint8Array(x.memory.buffer, fontPtr, font.byteLength).set(font);
    const blob = x.hb_blob_create(fontPtr, font.byteLength, 1 /* read-only */, 0, 0);
    const face = x.hb_face_create(blob, 0);
    const input = x.hb_subset_input_create_or_fail();
    try {
      if (!input) return null;
      x.hb_subset_input_set_flags(input, RETAIN_GIDS | NO_HINTING);
      const set = x.hb_subset_input_glyph_set(input);
      x.hb_set_add(set, 0);
      for (const g of gids) x.hb_set_add(set, g);
      const out = x.hb_subset_or_fail(face, input);
      if (!out) return null;
      const outBlob = x.hb_face_reference_blob(out);
      const len = x.hb_blob_get_length(outBlob);
      const ptr = x.hb_blob_get_data(outBlob, 0);
      const bytes = new Uint8Array(x.memory.buffer, ptr, len).slice();
      x.hb_blob_destroy(outBlob);
      x.hb_face_destroy(out);
      return bytes.length ? bytes : null;
    } finally {
      if (input) x.hb_subset_input_destroy(input);
      x.hb_face_destroy(face);
      x.hb_blob_destroy(blob);
      x.free(fontPtr);
    }
  };
}

type WasmSource = ArrayBuffer | Uint8Array | URL | string | Response | Promise<Response>;

async function wasmBytes(src: WasmSource): Promise<ArrayBuffer | Uint8Array> {
  if (src instanceof ArrayBuffer || src instanceof Uint8Array) return src;
  const res = typeof src === 'string' || src instanceof URL ? await fetch(src) : await src;
  if (!res.ok) throw new Error(`PDF shaping: could not load harfbuzz-subset.wasm (${res.status})`);
  return res.arrayBuffer();
}

/**
 * Turn on full OpenType shaping (and, with `subsetWasm`, .otf subsetting) for PDF export.
 * Call once, before exporting; PDF export itself stays synchronous.
 */
export async function enablePdfShaping(opts: { harfbuzz: HarfBuzzLike; subsetWasm?: WasmSource }): Promise<PdfShaper> {
  let subsetter: ((font: Uint8Array, gids: Iterable<number>) => Uint8Array | null) | undefined;
  if (opts.subsetWasm) {
    const bytes = await wasmBytes(opts.subsetWasm);
    const { instance } = await WebAssembly.instantiate(bytes as BufferSource, {});
    const x = instance.exports as unknown as SubsetExports;
    x._initialize?.();
    subsetter = harfBuzzSubsetter(x);
  }
  const shaper = createHarfBuzzShaper(opts.harfbuzz, subsetter);
  setPdfShaper(shaper);
  return shaper;
}
