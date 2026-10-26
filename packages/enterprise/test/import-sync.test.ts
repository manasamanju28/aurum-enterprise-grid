import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  sanitizeHeaders, inferColumnType, parseDelimited, buildImportedGrid, inspectFile, buildXlsx, readWorkbook, zipStore,
  createGridSync, createMockCollectionServer, validateCollectionUrl, validateStreamUrl, withRows, ImportError, excelSerialToIso,
} from '../src/index';

const file = (parts: BlobPart[], name: string, type = '') => Object.assign(new Blob(parts, { type }), { name });

describe('header sanitising', () => {
  it('creates unique safe fields and readable labels', () => {
    const h = sanitizeHeaders(['Unit price ($)', '', 'Unit price ($)', '2024', '__proto__', 'constructor', ' Customer\u0000 name ', 'Région']);
    expect(h.map((x) => x.field)).toEqual(['unitPrice', 'column2', 'unitPrice_2', 'c2024', 'proto_', 'constructor_', 'customerName', 'region']);
    expect(h.map((x) => x.headerName)).toEqual(['Unit price ($)', 'Column 2', 'Unit price ($) (2)', '2024', '__proto__', 'constructor', 'Customer name', 'Région']);
  });
});

describe('type inference', () => {
  it('detects numbers, booleans, dates (day/month order) and text', () => {
    expect(inferColumnType(['1,200', ' 35 ', '$4.50', '', '-7']).type).toBe('number');
    expect(inferColumnType(['yes', 'no', 'Yes']).type).toBe('boolean');
    expect(inferColumnType(['2026-01-05', '2026-02-11']).type).toBe('date');
    expect(inferColumnType(['13/01/2026', '02/03/2026'])).toEqual({ type: 'date', dayFirst: true });
    expect(inferColumnType(['01/13/2026', '02/03/2026'])).toEqual({ type: 'date', dayFirst: false });
    expect(inferColumnType(['EMEA', 'APAC', '3']).type).toBe('text');
  });
  it('parses quoted CSV and detects delimiters', () => {
    expect(parseDelimited('a,b\n"x, ""y""",2\r\n')).toEqual([['a', 'b'], ['x, "y"', '2']]);
    expect(parseDelimited('a;b\n1;2\n3;4')).toEqual([['a', 'b'], ['1', '2'], ['3', '4']]);
    expect(parseDelimited('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('building an imported grid', () => {
  it('produces typed rows, editable column defs and a versioned payload', () => {
    const g = buildImportedGrid(['Order', 'Qty', 'Price', 'Date', 'Paid', ''], [['O-1', '1,200', '3.5', '05/01/2026', 'yes', 'x'], ['O-2', '7', '4.25', '06/01/2026', 'no', ''], ['', '', '', '', '', '']], {
      fileName: 'orders.csv', fileType: 'csv', now: new Date('2026-10-26T10:00:00Z'),
    });
    expect(g.rowData).toEqual([
      { order: 'O-1', qty: 1200, price: 3.5, date: '2026-01-05', paid: true, column6: 'x' },
      { order: 'O-2', qty: 7, price: 4.25, date: '2026-01-06', paid: false, column6: null },
    ]);
    expect(g.columnDefs.every((c) => c.editable && c.sortable && c.resizable)).toBe(true);
    expect(g.columnDefs[1]).toMatchObject({ type: 'numericColumn', filter: 'number' });
    expect(g.payload).toMatchObject({ schemaVersion: 1, gridName: 'orders', rowCount: 2, columnCount: 6, source: { fileName: 'orders.csv', fileType: 'csv', sheet: null, uploadedAt: '2026-10-26T10:00:00.000Z' } });
    expect(g.payload.columns[5]).toEqual({ field: 'column6', headerName: 'Column 6', sourceHeader: '', type: 'text' });
    expect(g.warnings.join(' ')).toMatch(/renamed/);
    const many = buildImportedGrid(['n'], [...Array.from({ length: 25 }, (_, i) => [String(i)]), ['oops']], { fileName: 'n.csv', fileType: 'csv' });
    expect(many.payload.columns[0].type).toBe('number');
    expect(many.rowData[25].n).toBeNull();
    expect(many.warnings.join(' ')).toMatch(/1 value didn't match/);
    expect(withRows(g.payload, [{ order: 'O-9', qty: 1, extra: 'drop me' }]).rows).toEqual([{ order: 'O-9', qty: 1, price: null, date: null, paid: null, column6: null }]);
  });
  it('enforces row and column limits', () => {
    const rows = Array.from({ length: 12 }, (_, i) => [String(i)]);
    const g = buildImportedGrid(['n'], rows, { fileName: 'x.csv', fileType: 'csv', limits: { maxBytes: 1e6, maxRows: 10, maxColumns: 1 } });
    expect(g.rowData).toHaveLength(10);
    expect(g.warnings[0]).toMatch(/first 10 of 12 rows/);
    expect(() => buildImportedGrid(['', ''], [], { fileName: 'x.csv', fileType: 'csv' })).toThrow(ImportError);
  });
});

describe('files', () => {
  it('reads CSV uploads and rejects bad types and sizes', async () => {
    const csv = await inspectFile(file(['Name,Score\nAda,3\n'], 'scores.csv'));
    expect(csv.sheets[0]).toEqual({ name: 'scores', header: ['Name', 'Score'], rows: [['Ada', '3']] });
    await expect(inspectFile(file(['x'], 'evil.exe'))).rejects.toThrow(/Choose a .csv or .xlsx/);
    await expect(inspectFile(file(['PK\u0003\u0004'], 'fake.csv'))).rejects.toThrow(/looks like a workbook/);
    await expect(inspectFile(file(['not a zip'], 'fake.xlsx'))).rejects.toThrow(/not a valid Excel/);
    await expect(inspectFile(file(['a,b\n1,2'], 'big.csv'), { maxBytes: 3, maxRows: 10, maxColumns: 10 })).rejects.toThrow(/limit is/);
    await expect(inspectFile(file([''], 'empty.csv'))).rejects.toThrow(/empty/);
  });
  it('lists every worksheet in a workbook and reads the chosen one', async () => {
    const bytes = buildXlsx([
      { name: 'Orders', header: ['Order', 'Qty'], rows: [['O-1', 5], ['O-2', 7]] },
      { name: 'Customers', header: ['Name', 'Active'], rows: [['Acme', true]] },
    ]);
    const sheets = await readWorkbook(bytes);
    expect(sheets.map((s) => s.name)).toEqual(['Orders', 'Customers']);
    expect(sheets[1]).toEqual({ name: 'Customers', header: ['Name', 'Active'], rows: [['Acme', true]] });
    const inspected = await inspectFile(file([bytes], 'book.xlsx'));
    expect(inspected.fileType).toBe('xlsx');
    expect(inspected.sheets).toHaveLength(2);
    expect(excelSerialToIso(46022)).toBe('2025-12-31');
  });
  it('refuses archives that expand too far', async () => {
    const big = zipStore([{ name: 'xl/workbook.xml', data: new Uint8Array(2048) }]);
    const { unzip } = await import('../src/excel');
    await expect(unzip(big, 1000)).rejects.toThrow(/expands to more data/);
  });
});

describe('backend sync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stays local-only without an endpoint and says so', () => {
    const s = createGridSync<{ v: number }>();
    s.update({ v: 1 });
    expect(s.getState().status).toBe('local-only');
    expect(s.getState().message).toMatch(/Remote persistence has not occurred/);
  });

  it('POSTs, follows Location, debounces PUTs and never sends them out of order', async () => {
    const server = createMockCollectionServer({ latencyMs: () => 30 + Math.random() * 40 });
    const states: string[] = [];
    const s = createGridSync<{ rev: number }>({ endpoint: server.baseUrl, fetch: server.fetch, debounceMs: 100, onState: (x) => states.push(x.status) });
    const created = s.create({ rev: 0 });
    await vi.advanceTimersByTimeAsync(100);
    await created;
    expect(s.getState().resourceUrl).toBe(`${server.baseUrl}/g1`);
    for (let i = 1; i <= 5; i++) {
      s.update({ rev: i });
      await vi.advanceTimersByTimeAsync(20);
    }
    await vi.advanceTimersByTimeAsync(150);
    s.update({ rev: 6 });
    await vi.advanceTimersByTimeAsync(40);
    s.update({ rev: 7 }); // arrives while the PUT for 6 may be in flight
    await vi.advanceTimersByTimeAsync(2000);
    await s.flush();
    const puts = server.log.filter((l) => l.method === 'PUT');
    expect(puts.length).toBeLessThanOrEqual(3);
    expect(server.get('g1')).toEqual({ rev: 7 });
    expect(s.getState()).toMatchObject({ status: 'saved', savedRevision: 7 });
    expect(states).toContain('creating');
    expect(states).toContain('saving');
  });

  it('uses a returned id when there is no Location header, and reports errors with retry', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 201, headers: { get: () => null }, json: async () => ({ id: 'abc' }) })
      .mockResolvedValueOnce({ ok: false, status: 500, headers: { get: () => null }, json: async () => ({ error: 'db down' }) })
      .mockResolvedValueOnce({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) });
    const s = createGridSync<{ v: number }>({ endpoint: 'https://api.example.com/grids/', fetch: fetchMock, debounceMs: 10 });
    await s.create({ v: 0 });
    expect(s.getState().resourceUrl).toBe('https://api.example.com/grids/abc');
    s.update({ v: 1 });
    await vi.advanceTimersByTimeAsync(20);
    expect(s.getState().status).toBe('error');
    expect(s.getState().message).toMatch(/HTTP 500: db down/);
    await s.retry();
    expect(s.getState().status).toBe('saved');
    expect(fetchMock.mock.calls[2][0]).toBe('https://api.example.com/grids/abc');
    expect(fetchMock.mock.calls[2][1].method).toBe('PUT');
  });

  it('validates endpoints and stream URLs', () => {
    expect(validateCollectionUrl('http://api.example.com').ok).toBe(false);
    expect(validateCollectionUrl('https://u:p@api.example.com').ok).toBe(false);
    expect(validateCollectionUrl('http://localhost:8080/grids').ok).toBe(true);
    expect(validateStreamUrl('ws://feed.example.com').ok).toBe(false);
    expect(validateStreamUrl('ws://localhost:9000').ok).toBe(true);
    expect(validateStreamUrl('wss://feed.example.com/x').ok).toBe(true);
    expect(validateStreamUrl('https://x.com').ok).toBe(false);
  });
});
