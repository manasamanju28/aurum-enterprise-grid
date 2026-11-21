// Exact behaviour of the export helpers (found by mutation testing: these branches could change
// without a failing test).
import { describe, it, expect, afterEach, vi } from 'vitest';
import { csvEscape, toCsv, xmlEscape, xmlTagName, safeFileName, setDownloadHandler, downloadBlob, downloadText, toTsv, parseTsv, writeClipboard } from '../src/export';

describe('csvEscape formula guard', () => {
  it.each(['=SUM(A1)', '+cmd', '-2+3', '@foo', '\tTAB', '\rCR', '=1', '-', '--1', '-1.', '-1.2.3', '-.5'])('prefixes %j', (v) => {
    expect(csvEscape(v).replace(/^"|"$/g, '').startsWith(`'`)).toBe(true);
  });
  it.each(['-1', '-12.5', '-12.55', '-0.125', '0', '12', 'plain', 'a=b', ' =x', "'already"])('leaves %j alone', (v) => {
    expect(csvEscape(v)).toBe(v);
  });
  it('only the first character matters', () => {
    expect(csvEscape('x=1')).toBe('x=1');
    expect(csvEscape('1-2')).toBe('1-2');
  });
});

describe('csvEscape quoting', () => {
  it('quotes separators, quotes, LF and CR, doubling quotes', () => {
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('a\nb')).toBe('"a\nb"');
    expect(csvEscape('a\rb')).toBe('"a\rb"');
    expect(csvEscape('a;b')).toBe('a;b');
    expect(csvEscape('a;b', ';')).toBe('"a;b"');
    expect(csvEscape('a,b', ';')).toBe('a,b');
  });
  it('guards then quotes in one cell', () => {
    expect(csvEscape('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvEscape('\rx')).toBe(`"'\rx"`);
  });
  it('toCsv joins with the separator and CRLF', () => {
    expect(toCsv([['a', 'b,c'], ['=1', '2']])).toBe('a,"b,c"\r\n\'=1,2');
    expect(toCsv([['a', 'b;c']], ';')).toBe('a;"b;c"');
  });
});

describe('xml helpers', () => {
  it('escapes all five entities', () => {
    expect(xmlEscape(`<a href="x">'&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;');
  });
  it('makes legal tag names', () => {
    expect(xmlTagName('price')).toBe('price');
    expect(xmlTagName('unit price')).toBe('unit_price');
    expect(xmlTagName('1st')).toBe('_1st');
    expect(xmlTagName('-x')).toBe('_-x');
    expect(xmlTagName('_ok.v-2')).toBe('_ok.v-2');
  });
});

describe('safeFileName', () => {
  it('replaces path and control characters, strips leading dots, trims and caps length', () => {
    expect(safeFileName('../../etc/passwd')).toBe('-..-etc-passwd');
    expect(safeFileName('a\\b:c*d?e"f<g>h|i')).toBe('a-b-c-d-e-f-g-h-i');
    expect(safeFileName('a\u0000\u001fb')).toBe('a-b');
    expect(safeFileName('...hidden')).toBe('hidden');
    expect(safeFileName('  name.csv  ')).toBe('name.csv');
    expect(safeFileName('x'.repeat(200))).toHaveLength(120);
    expect(safeFileName('')).toBe('export');
    expect(safeFileName('...', 'data')).toBe('data');
    expect(safeFileName('a//b')).toBe('a-b');
  });
});

describe('downloads', () => {
  afterEach(() => setDownloadHandler(null));
  it('a custom handler gets the cleaned name and the blob; no anchor is created', async () => {
    const fn = vi.fn();
    setDownloadHandler(fn);
    const spy = vi.spyOn(document, 'createElement');
    downloadText('../x.csv', 'a,b', 'text/csv');
    expect(fn).toHaveBeenCalledTimes(1);
    const [name, blob] = fn.mock.calls[0];
    expect(name).toBe('-x.csv');
    expect(blob.type).toBe('text/csv;charset=utf-8');
    expect(blob.size).toBe(3);
    expect(spy).not.toHaveBeenCalledWith('a');
    spy.mockRestore();
  });
  it('the default saves through a hidden anchor and revokes the URL later', () => {
    vi.useFakeTimers();
    const create = vi.fn(() => 'blob:1');
    const revoke = vi.fn();
    const origC = URL.createObjectURL;
    const origR = URL.revokeObjectURL;
    (URL as any).createObjectURL = create;
    (URL as any).revokeObjectURL = revoke;
    const clicks: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this);
      expect(this.isConnected).toBe(true);
    });
    try {
      downloadText('a/b.txt', 'hi');
      expect(clicks).toHaveLength(1);
      expect(clicks[0].download).toBe('a-b.txt');
      expect(clicks[0].getAttribute('href')).toBe('blob:1');
      expect(clicks[0].style.display).toBe('none');
      expect(clicks[0].isConnected).toBe(false);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revoke).toHaveBeenCalledWith('blob:1');
    } finally {
      click.mockRestore();
      (URL as any).createObjectURL = origC;
      (URL as any).revokeObjectURL = origR;
      vi.useRealTimers();
    }
  });
  it('does nothing without createObjectURL', () => {
    vi.stubGlobal('URL', { revokeObjectURL() {} });
    const spy = vi.spyOn(document, 'createElement');
    try {
      downloadBlob('x', new Blob(['a']));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});

describe('toTsv', () => {
  it('quotes tabs, line breaks and a leading quote only', () => {
    expect(toTsv([['a', 'b\tc'], ['d\ne', 'f\rg'], ['"q', 'mid"q']])).toBe('a\t"b\tc"\n"d\ne"\t"f\rg"\n"""q"\tmid"q');
  });
  it('custom delimiters, including regex-special ones', () => {
    expect(toTsv([['a,b', 'c']], ',')).toBe('"a,b",c');
    expect(toTsv([['a\tb', 'c']], ',')).toBe('a\tb,c');
    for (const d of ['^', ']', '-', '\\', '|']) expect(toTsv([[`x${d}y`, 'z']], d)).toBe(`"x${d}y"${d}z`);
    expect(toTsv([['a-b']], '|')).toBe('a-b');
  });
});

describe('parseTsv', () => {
  it('splits cells and rows, ignoring one trailing newline and normalising CRLF/CR', () => {
    expect(parseTsv('a\tb\nc\td\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseTsv('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseTsv('a\rb')).toEqual([['a'], ['b']]);
    expect(parseTsv('a\n\n')).toEqual([['a'], ['']]);
  });
  it('keeps empty cells at the start, middle and end', () => {
    expect(parseTsv('\ta\t\tb\t')).toEqual([['', 'a', '', 'b', '']]);
    expect(parseTsv('')).toEqual([['']]);
  });
  it('quoted cells with tabs, newlines and doubled quotes', () => {
    expect(parseTsv('"a\tb"\t"c\nd"\n"say ""hi"""')).toEqual([['a\tb', 'c\nd'], ['say "hi"']]);
    expect(parseTsv('""\tx')).toEqual([['', 'x']]);
    expect(parseTsv('"x"')).toEqual([['x']]);
  });
  it('a quote that does not close the cell is literal', () => {
    expect(parseTsv('"ab"c\td')).toEqual([['"ab"c', 'd']]);
    expect(parseTsv('"open\tx')).toEqual([['"open', 'x']]);
    expect(parseTsv('5" screen\t2')).toEqual([['5" screen', '2']]);
  });
  it('custom delimiter round-trips with toTsv', () => {
    const rows = [['a,b', 'c"d', '"e'], ['', 'f\ng', 'h']];
    expect(parseTsv(toTsv(rows, ','), ',')).toEqual(rows);
    expect(parseTsv(toTsv(rows))).toEqual(rows);
  });
});

describe('writeClipboard', () => {
  const nav = navigator as any;
  afterEach(() => {
    delete nav.clipboard;
  });
  it('uses the async API when present', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    nav.clipboard = { writeText };
    const exec = vi.fn(() => true);
    (document as any).execCommand = exec;
    expect(await writeClipboard('x')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('x');
    expect(exec).not.toHaveBeenCalled();
  });
  it('falls back to a hidden textarea when the API rejects or is suppressed, restoring focus', async () => {
    nav.clipboard = { writeText: () => Promise.reject(new Error('denied')) };
    const btn = document.createElement('button');
    document.body.append(btn);
    btn.focus();
    let copied = '';
    (document as any).execCommand = vi.fn(() => {
      const ta = document.querySelector('textarea')!;
      copied = ta.value;
      expect(ta.readOnly).toBe(true);
      expect(ta.style.position).toBe('fixed');
      return true;
    });
    expect(await writeClipboard('hello')).toBe(true);
    expect(copied).toBe('hello');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(btn);

    const writeText = vi.fn(() => Promise.resolve());
    nav.clipboard = { writeText };
    expect(await writeClipboard('y', true)).toBe(true);
    expect(writeText).not.toHaveBeenCalled();
    btn.remove();
  });
  it('reports failure when execCommand fails or throws or is missing', async () => {
    (document as any).execCommand = () => false;
    expect(await writeClipboard('a')).toBe(false);
    (document as any).execCommand = () => { throw new Error('x'); };
    expect(await writeClipboard('a')).toBe(false);
    expect(document.querySelector('textarea')).toBeNull();
    (document as any).execCommand = undefined;
    expect(await writeClipboard('a')).toBe(false);
  });
});
