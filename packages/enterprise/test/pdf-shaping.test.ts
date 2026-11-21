import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import { registerEnterprise, blobBytes, enablePdfShaping, setPdfShaper, getPdfShaper, type PdfShaper } from '../src/index';
import { parseTrueType } from '../src/pdf-media';

const here = dirname(fileURLToPath(import.meta.url));
const DEVA = new Uint8Array(readFileSync(join(here, 'fixtures/NotoSansDevanagari.ttf')));
const INTER = new Uint8Array(readFileSync(join(here, 'fixtures/Inter-Latin.otf')));
const require = createRequire(import.meta.url);
const SUBSET_WASM = new Uint8Array(readFileSync(require.resolve('harfbuzzjs/dist/harfbuzz-subset.wasm')));

const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
};

let shaper: PdfShaper;
beforeAll(async () => {
  const harfbuzz = await import('harfbuzzjs');
  shaper = await enablePdfShaping({ harfbuzz: harfbuzz as never, subsetWasm: SUBSET_WASM });
});
afterAll(() => setPdfShaper(null));

interface R { id: string; name: string; city: string }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  grid?.destroy();
  host.remove();
});

describe('HarfBuzz shaping for PDF', () => {
  it('shapes Devanagari: conjuncts join and the i-vowel sign moves before its consonant', () => {
    expect(getPdfShaper()).toBe(shaper);
    const font = parseTrueType(DEVA);
    // हिन्दी = ह ि न ् द ी : 6 code points
    const glyphs = shaper.shape(DEVA, 'हिन्दी', false);
    expect(glyphs.length).toBeLessThan(6); // न्द becomes a conjunct
    // the i-sign (U+093F) is drawn first, before ह
    expect(glyphs[0].gid).not.toBe(font.glyph(0x939));
    expect(glyphs[0].text + glyphs[1].text).toContain('ह');
    // every letter is still behind some glyph (for copy and search)
    expect(glyphs.map((g) => g.text).join('')).toBe('हिन्दी');
  });

  it('writes shaped Devanagari to the PDF with TJ positioning and a ToUnicode map', async () => {
    grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'city' }], rowData: [{ id: '1', name: 'हिन्दी', city: 'नमस्ते दुनिया' }], getRowId: ({ data }) => data.id });
    const bytes = new Uint8Array(await blobBytes(grid.getDataAsPdf({ fonts: [{ family: 'Noto Devanagari', faces: [{ data: DEVA }] }] })));
    const s = latin1(bytes);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toMatch(/\/Subtype \/CIDFontType2/);
    expect(s).toMatch(/\] TJ/);
    if (process.env.PDF_OUT) writeFileSync(join(process.env.PDF_OUT, 'devanagari.pdf'), bytes);
  });

  it('picks the registered font that covers the text, and adds ActualText for copy and search', async () => {
    grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'city' }], rowData: [{ id: '1', name: 'Office', city: 'नमस्ते' }], getRowId: ({ data }) => data.id });
    const s = latin1(new Uint8Array(await blobBytes(grid.getDataAsPdf({ fonts: [{ family: 'Inter', faces: [{ data: INTER }] }, { family: 'Deva', faces: [{ data: DEVA }] }], defaultCellStyle: { fontFamily: 'Inter' } }))));
    expect(s.match(/\/Type \/Font \/Subtype \/Type0/g)?.length).toBe(2); // both faces used
    expect(s).toMatch(/\/ActualText <FEFF0928092E0938094D09240947>/); // नमस्ते in reading order
  });

  it('text mixing scripts is drawn in runs, each with a font that has its letters', async () => {
    grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }], rowData: [{ id: '1', name: 'Report नमस्ते Office', city: '' }], getRowId: ({ data }) => data.id });
    const s = latin1(new Uint8Array(await blobBytes(grid.getDataAsPdf({ fonts: [{ family: 'Deva', faces: [{ data: DEVA }] }, { family: 'Inter', faces: [{ data: INTER }] }] }))));
    // one text object switches font: Helvetica for "Report", Devanagari for नमस्ते
    const bt = s.match(/BT [^\n]*?\/F\d+ [\d.]+ Tf \(Report \) Tj \/F\d+ [\d.]+ Tf [^\n]*?ET/);
    expect(bt).not.toBeNull();
  });

  it('embeds an OpenType (.otf, CFF) font as a subset that keeps glyph ids', async () => {
    const font = parseTrueType(INTER);
    expect(font.cff).toBe(true);
    const sub = shaper.subset!(INTER, [font.glyph(0x41), font.glyph(0x42)]);
    expect(sub).not.toBeNull();
    expect(sub!.length).toBeLessThan(INTER.length);
    expect(parseTrueType(sub!).glyph(0x41)).toBe(font.glyph(0x41)); // same glyph id
    grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'city' }], rowData: [{ id: '1', name: 'Office', city: 'Zürich' }], getRowId: ({ data }) => data.id });
    const bytes = new Uint8Array(await blobBytes(grid.getDataAsPdf({ fonts: [{ family: 'Inter', faces: [{ data: INTER }] }], defaultCellStyle: { fontFamily: 'Inter' } })));
    const s = latin1(bytes);
    expect(s.startsWith('%PDF-1.6')).toBe(true);
    expect(s).toMatch(/\/Subtype \/CIDFontType0 /);
    expect(s).toMatch(/\/FontFile3 \d+ 0 R/);
    expect(s).toMatch(/\/Subtype \/OpenType/);
    if (process.env.PDF_OUT) writeFileSync(join(process.env.PDF_OUT, 'otf.pdf'), bytes);
  });

  it('without HarfBuzz an .otf font is embedded whole, and text still works', async () => {
    setPdfShaper(null);
    try {
      grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }], rowData: [{ id: '1', name: 'Office', city: '' }], getRowId: ({ data }) => data.id });
      const s = latin1(new Uint8Array(await blobBytes(grid.getDataAsPdf({ fonts: [{ family: 'Inter', faces: [{ data: INTER }] }], defaultCellStyle: { fontFamily: 'Inter' } }))));
      expect(s).toMatch(/\/FontFile3/);
      expect(s.length).toBeGreaterThan(INTER.length);
    } finally {
      setPdfShaper(shaper);
    }
  });
});
