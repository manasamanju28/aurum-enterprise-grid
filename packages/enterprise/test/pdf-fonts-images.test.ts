import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGrid, ModuleRegistry, type Grid, type GridOptions } from '@aurum-grid/core';
import { registerEnterprise, blobBytes } from '../src/index';
import { decodeImage, inflateSync, parseTrueType, shapeArabic, subsetTrueType, visualOrder } from '../src/pdf-media';

const IMG = {
  "rgba": "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAYAAAC09K7GAAAAKElEQVR4nEXHsQ0AMAgDMEfiLM7h2H5Fhw6dLIezTZptUkawPMv8IBfqjghORzfTRQAAAABJRU5ErkJggg==",
  "pal": "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAMAAACDKl70AAACplBMVEUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAzAABmAACZAADMAAD/AAAAMwAzMwBmMwCZMwDMMwD/MwAAZgAzZgBmZgCZZgDMZgD/ZgAAmQAzmQBmmQCZmQDMmQD/mQAAzAAzzABmzACZzADMzAD/zAAA/wAz/wBm/wCZ/wDM/wD//wAAADMzADNmADOZADPMADP/ADMAMzMzMzNmMzOZMzPMMzP/MzMAZjMzZjNmZjOZZjPMZjP/ZjMAmTMzmTNmmTOZmTPMmTP/mTMAzDMzzDNmzDOZzDPMzDP/zDMA/zMz/zNm/zOZ/zPM/zP//zMAAGYzAGZmAGaZAGbMAGb/AGYAM2YzM2ZmM2aZM2bMM2b/M2YAZmYzZmZmZmaZZmbMZmb/ZmYAmWYzmWZmmWaZmWbMmWb/mWYAzGYzzGZmzGaZzGbMzGb/zGYA/2Yz/2Zm/2aZ/2bM/2b//2YAAJkzAJlmAJmZAJnMAJn/AJkAM5kzM5lmM5mZM5nMM5n/M5kAZpkzZplmZpmZZpnMZpn/ZpkAmZkzmZlmmZmZmZnMmZn/mZkAzJkzzJlmzJmZzJnMzJn/zJkA/5kz/5lm/5mZ/5nM/5n//5kAAMwzAMxmAMyZAMzMAMz/AMwAM8wzM8xmM8yZM8zMM8z/M8wAZswzZsxmZsyZZszMZsz/ZswAmcwzmcxmmcyZmczMmcz/mcwAzMwzzMxmzMyZzMzMzMz/zMwA/8wz/8xm/8yZ/8zM/8z//8wAAP8zAP9mAP+ZAP/MAP//AP8AM/8zM/9mM/+ZM//MM///M/8AZv8zZv9mZv+ZZv/MZv//Zv8Amf8zmf9mmf+Zmf/Mmf//mf8AzP8zzP9mzP+ZzP/MzP//zP8A//8z//9m//+Z///M//////91g91EAAAAGElEQVR4nGOYNXvOPIZly1euZNi0ecs2ADkWB95YohpRAAAAAElFTkSuQmCC",
  "interlaced": "iVBORw0KGgoAAAANSUhEUgAAAAkAAAAHCAIAAABV+fA3AAAAHUlEQVR4nGPkqvjAgAMw4ZIgWu5DhwCaHCMN7AMALo4Eedo5NSkAAAAASUVORK5CYII=",
  "gray16": "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACEAAAAADoj+WFAAAAC0lEQVR4nGNgQAYAAA4AAamRc7EAAAAASUVORK5CYII=",
  "jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAHAAkDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDE5z7UUUV+jHwzdz//2Q==",
  "logo": "iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAASElEQVR4nO3OMQGAIAAAQaQUsS1jH4nAcIMOfwnueu71jh+bXwdOCqqCqqAqqAqqgqqgKqgKqoKqoCqoCqqCqqAqqAqqgqqg2oK1AwmlSIg0AAAAAElFTkSuQmCC"
};
const FONT = new Uint8Array(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/DejaVuSans.ttf')));

interface R { id: string; name: string; city: string; amount: number }
const data: R[] = [
  { id: '1', name: 'Zoë Ångström', city: 'Москва', amount: 1200 },
  { id: '2', name: 'محمد علي', city: 'القاهرة', amount: 300 },
  { id: '3', name: 'Ελένη', city: 'Αθήνα', amount: 75 },
];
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
const make = (o: Partial<GridOptions<R>> = {}) =>
  (grid = createGrid<R>(host, { columnDefs: [{ field: 'name' }, { field: 'city' }, { field: 'amount' }], rowData: data.map((r) => ({ ...r })), getRowId: ({ data: d }) => d.id, ...o }));
const latin1 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
};
const pdf = async (b: Blob) => latin1(new Uint8Array(await blobBytes(b)));

describe('PDF images', () => {
  it('decodes PNG with alpha, palette, interlaced and 16-bit, and JPEG size', () => {
    const a = decodeImage(IMG.rgba, 'png');
    expect([a.width, a.height]).toEqual([4, 3]);
    expect([...a.data.subarray(0, 6)]).toEqual([0, 0, 200, 60, 0, 200]);
    expect([...a.smask!.subarray(0, 5)]).toEqual([255, 0, 255, 0, 0]);
    const p = decodeImage(IMG.pal, 'png');
    expect([p.width, p.height]).toEqual([4, 3]);
    expect(p.data.length).toBe(4 * 3 * 3);
    expect(p.smask).toBeUndefined();
    const i = decodeImage(IMG.interlaced, 'png');
    expect([i.width, i.height]).toEqual([9, 7]);
    const px = (x: number, y: number) => [...i.data.subarray((y * 9 + x) * 3, (y * 9 + x) * 3 + 3)];
    expect(px(3, 3)).toEqual([250, 0, 0]);
    expect(px(8, 6)).toEqual([10, 120, 240]);
    expect(decodeImage(IMG.gray16, 'png').width).toBe(3);
    const j = decodeImage(IMG.jpeg, 'jpg');
    expect([j.width, j.height]).toEqual([9, 7]);
    expect(j.dict).toContain('/DCTDecode');
    expect(() => decodeImage('aGVsbG8=', 'png')).toThrow(/PNG/);
  });
  it('inflate rejects corrupt data', () => {
    expect(() => inflateSync(new Uint8Array([0x78, 0x9c, 0xff, 0xff]))).toThrow();
  });
  it('addImageToCell, cell images in custom content, header / footer images; repeated images embedded once', async () => {
    make();
    const b = grid.getDataAsPdf({
      addImageToCell: ({ column, value }) => (column.getColId() === 'name' ? { image: { id: 'logo', base64: `data:image/png;base64,${IMG.logo}`, imageType: 'png', width: 12 }, value } : null),
      prependContent: [[{ data: { value: 'Report', image: { id: 'jpg', base64: IMG.jpeg, imageType: 'jpg', height: 20 } } }]],
      headerFooterConfig: { all: { header: [{ value: 'Aurum', image: { id: 'logo', base64: IMG.logo, imageType: 'png', height: 10 } }], footer: [{ image: { id: 'rgba', base64: IMG.rgba, imageType: 'png' }, position: 'Right' }] } },
    });
    const s = await pdf(b);
    expect(s.match(/\/Subtype \/Image/g)!.length).toBe(4); // logo, jpeg, rgba + its soft mask
    expect(s).toContain('/SMask');
    expect(s.match(/\/Im\d Do/g)!.length).toBeGreaterThanOrEqual(6); // 3 rows, custom row, header, footer
    expect(s).toContain('(Zo\\353 \\305ngstr\\366m) Tj'.replace(/\\\\/g, '\\'));
  });
  it('a broken image is skipped with a warning, the export still works', async () => {
    make();
    const warn = console.warn;
    const seen: unknown[] = [];
    console.warn = (...a: unknown[]) => seen.push(a);
    try {
      const s = await pdf(grid.getDataAsPdf({ addImageToCell: () => ({ image: { id: 'bad', base64: 'AAAA', imageType: 'png' } }) }));
      expect(s).toContain('%%EOF');
      expect(seen.length).toBeGreaterThan(0);
    } finally {
      console.warn = warn;
    }
  });
});

describe('PDF custom TrueType fonts', () => {
  it('parses the font and maps characters to glyphs', () => {
    const f = parseTrueType(FONT);
    expect(f.name).toBe('DejaVuSans');
    expect(f.glyph(0x41)).toBeGreaterThan(0);
    expect(f.glyph(0x416)).toBeGreaterThan(0); // Cyrillic
    expect(f.glyph(0xfe8d)).toBeGreaterThan(0); // Arabic presentation form
    expect(f.advance(f.glyph(0x20))).toBeGreaterThan(0);
    expect(() => parseTrueType(new Uint8Array(64))).toThrow(/TrueType/);
  });
  it('embeds a subset of a custom family; text the standard fonts cannot show falls back to it', async () => {
    make();
    const s = await pdf(grid.getDataAsPdf({ fonts: [{ family: 'DejaVu', faces: [{ data: FONT }] }] }));
    expect(s).toContain('/Subtype /Type0');
    expect(s).toContain('/CIDFontType2');
    expect(s).toContain('/ToUnicode');
    expect(s).toMatch(/\/FontFile2 \d+ 0 R/);
    expect(s.length).toBeLessThan(FONT.length / 2); // subset, not the whole 760 KB font
    expect(s).toContain('(Name) Tj'); // Latin header still in Helvetica
    const toUni = s.match(/beginbfchar[\s\S]*?endbfchar/)![0];
    expect(toUni).toContain('<041c>'); // М of Москва, for copy and search
  });
  it('fontFamily selects a custom face by name, weight and style', async () => {
    make();
    const s = await pdf(grid.getDataAsPdf({ fonts: [{ family: 'DejaVu', faces: [{ data: FONT }, { data: FONT, weight: 'bold' }] }], defaultCellStyle: { fontFamily: 'DejaVu' } }));
    expect(s).not.toContain('/BaseFont /Helvetica');
    expect(s.match(/\/Subtype \/Type0/g)!.length).toBe(2); // regular for cells, bold for headers
  });
  it('subsetting keeps glyph ids and drops unused outlines', () => {
    const f = parseTrueType(FONT);
    const g = f.glyph(0x41);
    const sub = subsetTrueType(FONT, [g]);
    expect(sub.length).toBeLessThan(FONT.length / 3);
    const dv = new DataView(sub.buffer, sub.byteOffset, sub.byteLength);
    const tags = Array.from({ length: dv.getUint16(4) }, (_, i) => String.fromCharCode(...sub.subarray(12 + i * 16, 16 + i * 16)));
    expect(tags).toEqual(expect.arrayContaining(['glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp']));
  });
});

describe('right-to-left text', () => {
  it('Arabic letters join (initial, medial, final forms and lam-alef)', () => {
    const has = () => true;
    const s = shapeArabic('بيت', has);
    expect([...s].map((c) => c.codePointAt(0)!.toString(16))).toEqual(['fe91', 'fef4', 'fe96']);
    expect(shapeArabic('لا', has)).toBe(String.fromCodePoint(0xfefb));
    expect(shapeArabic('abc', has)).toBe('abc');
  });
  it('visual order reverses right-to-left runs but keeps numbers and Latin', () => {
    expect(visualOrder('אבג 123', true)).toBe('123 גבא');
    expect(visualOrder('Hello עולם!', false)).toBe('Hello םלוע!');
    expect(visualOrder('(א)', true)).toBe('(א)');
  });
  it('a right-to-left export draws Arabic with the custom font', async () => {
    make();
    const s = await pdf(grid.getDataAsPdf({ direction: 'rtl', fonts: [{ family: 'DejaVu', faces: [{ data: FONT }] }] }));
    const f = parseTrueType(FONT);
    const hex = (cp: number) => f.glyph(cp).toString(16).padStart(4, '0');
    // القاهرة: the isolated teh marbuta is drawn first (leftmost) in visual order, the alef-lam last
    expect(s).toMatch(new RegExp(`<${hex(0xfe93)}[0-9a-f]*${hex(0xfe8d)}>`));
    if (process.env.PDF_OUT) writeFileSync(process.env.PDF_OUT, new Uint8Array(await blobBytes(grid.getDataAsPdf({ direction: 'rtl', fonts: [{ family: 'DejaVu', faces: [{ data: FONT }] }], addImageToCell: ({ column }) => (column.getColId() === 'amount' ? { image: { id: 'logo', base64: IMG.logo, imageType: 'png', width: 10 }, value: 'x' } : null), headerFooterConfig: { all: { header: [{ value: 'تقرير', image: { id: 'rgba', base64: IMG.rgba, imageType: 'png', height: 12 } }] } } }))));
  });
});
