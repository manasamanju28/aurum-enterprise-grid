import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createGrid, ModuleRegistry, type Grid } from '@aurum-grid/core';
import { registerEnterprise, unzip, blobBytes } from '../src/index';

const LOGO = "iVBORw0KGgoAAAANSUhEUgAAACgAAAAoCAYAAACM/rhtAAAASElEQVR4nO3OMQGAIAAAQaQUsS1jH4nAcIMOfwnueu71jh+bXwdOCqqCqqAqqAqqgqqgKqgKqoKqoCqoCqqCqqAqqAqqgqqg2oK1AwmlSIg0AAAAAElFTkSuQmCC";
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAHAAkDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDE5z7UUUV+jHwzdz//2Q==";
interface R { id: string; country: string; amount: number }
let host: HTMLDivElement;
let grid: Grid<R>;
beforeEach(() => {
  ModuleRegistry.unregisterAll();
  registerEnterprise();
  host = document.createElement('div');
  document.body.append(host);
  grid = createGrid<R>(host, {
    columnDefs: [{ field: 'country' }, { field: 'amount' }],
    rowData: [{ id: '1', country: 'France', amount: 5 }, { id: '2', country: 'Japan', amount: 7 }],
    getRowId: ({ data }) => data.id,
  });
});
afterEach(() => {
  grid.destroy();
  host.remove();
});
const files = async (b: Blob) => {
  const m = await unzip(new Uint8Array(await blobBytes(b)));
  const text = (k: string) => new TextDecoder().decode(m.get(k)!);
  return { m, text };
};

describe('Excel images (addImageToCell, header / footer pictures)', () => {
  it('anchors an image in each cell, keeps the text, embeds each image once', async () => {
    const b = grid.getDataAsExcel({
      addImageToCell: (rowIndex, column, value) => (column.getColId() === 'country' ? { image: { id: 'flag', base64: LOGO, imageType: 'png', width: 20, height: 12, altText: 'flag', position: { offsetX: 4, offsetY: 2 } }, value: `   ${value}` } : undefined),
    }) as Blob;
    const { m, text } = await files(b);
    expect([...m.keys()].filter((k) => k.startsWith('xl/media/'))).toEqual(['xl/media/image1.png']);
    const d = text('xl/drawings/drawing1.xml');
    expect(d.match(/<xdr:oneCellAnchor>/g)!.length).toBe(2);
    expect(d).toContain('<xdr:row>1</xdr:row>'); // first body row (0-based; row 0 is the header)
    expect(d).toContain('<xdr:row>2</xdr:row>');
    expect(d).toContain(`<xdr:colOff>${4 * 9525}</xdr:colOff>`);
    expect(d).toContain(`cx="${20 * 9525}" cy="${12 * 9525}"`);
    expect(d).toContain('descr="flag"');
    expect(text('xl/worksheets/sheet1.xml')).toContain('<drawing r:id="rId1"/>');
    expect(text('xl/worksheets/_rels/sheet1.xml.rels')).toContain('../drawings/drawing1.xml');
    expect(text('xl/drawings/_rels/drawing1.xml.rels')).toContain('../media/image1.png');
    expect(text('[Content_Types].xml')).toContain('<Default Extension="png" ContentType="image/png"/>');
    expect(text('xl/worksheets/sheet1.xml')).toContain('France');
  });
  it('fitCell, transparency, rotation and recolor; intrinsic size when width / height are omitted', async () => {
    const b = grid.getDataAsExcel({
      exportAsExcelTable: true,
      addImageToCell: (rowIndex, column) => (column.getColId() === 'amount' ? { image: rowIndex === 2 ? { id: 'a', base64: LOGO, imageType: 'png', fitCell: true, transparency: 40, rotation: 90, recolor: 'Grayscale' } : { id: 'j', base64: JPEG, imageType: 'jpg', recolor: 'Sepia' } } : undefined),
    }) as Blob;
    const { m, text } = await files(b);
    const d = text('xl/drawings/drawing1.xml');
    expect(d).toContain('<xdr:twoCellAnchor editAs="oneCell">');
    expect(d).toContain('<a:alphaModFix amt="60000"/>');
    expect(d).toContain('rot="5400000"');
    expect(d).toContain('<a:grayscl/>');
    expect(d).toContain('<a:duotone>');
    expect(d).toContain(`cx="${9 * 9525}" cy="${7 * 9525}"`); // the 9 x 7 JPEG
    expect(m.has('xl/media/image2.jpeg')).toBe(true);
    // the table and the drawing share the sheet's relationships
    const rels = text('xl/worksheets/_rels/sheet1.xml.rels');
    expect(rels).toContain('../tables/table1.xml');
    expect(rels).toContain('../drawings/drawing1.xml');
  });
  it('header and footer pictures (&[Picture]) as a VML drawing', async () => {
    const b = grid.getDataAsExcel({
      headerFooterConfig: { all: { header: [{ value: '&[Picture]', position: 'Left', image: { id: 'logo', base64: LOGO, imageType: 'png', width: 40, height: 40, altText: 'Logo' } }, { value: 'Q4 report', position: 'Center' }] }, first: { footer: [{ value: '&[Picture]', position: 'Right', image: { id: 'logo', base64: LOGO, imageType: 'png', width: 20, height: 20, recolor: 'Grayscale' } }] } },
    }) as Blob;
    const { m, text } = await files(b);
    const sheet = text('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('&amp;L&amp;G&amp;CQ4 report');
    expect(sheet).toContain('<legacyDrawingHF r:id="rId1"/>');
    const vml = text('xl/drawings/vmlDrawingHF1.vml');
    expect(vml).toContain('id="LH"');
    expect(vml).toContain('id="RFFIRST"');
    expect(vml).toContain('width:30pt;height:30pt');
    expect(vml).toContain('grayscale="t"');
    expect([...m.keys()].filter((k) => k.startsWith('xl/media/')).length).toBe(1);
    expect(text('[Content_Types].xml')).toContain('Extension="vml"');
    if (process.env.XLSX_OUT) {
      const all = grid.getDataAsExcel({
        addImageToCell: (r, c, v) => (c.getColId() === 'country' ? { image: { id: 'flag', base64: LOGO, imageType: 'png', width: 16, height: 16, position: { offsetX: 2, offsetY: 2 } }, value: `     ${v}` } : undefined),
        headerFooterConfig: { all: { header: [{ value: '&[Picture]', position: 'Left', image: { id: 'logo', base64: LOGO, imageType: 'png', width: 30, height: 30 } }] } },
      }) as Blob;
      writeFileSync(process.env.XLSX_OUT, new Uint8Array(await blobBytes(all)));
    }
  });
  it('a broken image is skipped with a warning', async () => {
    const warn = console.warn;
    let warned = 0;
    console.warn = () => void warned++;
    try {
      const { m } = await files(grid.getDataAsExcel({ addImageToCell: () => ({ image: { id: 'x', base64: 'AAAA', imageType: 'png' } }) }) as Blob);
      expect(m.has('xl/drawings/drawing1.xml')).toBe(false);
      expect(warned).toBeGreaterThan(0);
    } finally {
      console.warn = warn;
    }
  });
});
