/** Fuzz and abuse tests for file import (CSV, XLSX/ZIP). Fixed seed: failures are reproducible. */
import { describe, it, expect, afterEach } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { parseDelimited, sanitizeHeaders, buildImportedGrid, inferColumnType, parseNumberLike, ImportError } from '../src/import';
import { unzip, readWorkbook, buildXlsx, zipStore, crc32 } from '../src/excel';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const NASTY = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', '"', '""', ',', ';', '\t', '\n', '\r\n', '\r', '=cmd|/c calc!A1', '+1', '-1', '@SUM(1)', '<img src=x onerror=alert(1)>', '\u0000', '‮', '﻿', '1,000', '01/02/2026', 'true', '😀', ' '];
const hostile = (r: () => number, max = 30) => Array.from({ length: Math.floor(r() * max) }, () => (r() < 0.6 ? NASTY[Math.floor(r() * NASTY.length)] : String.fromCharCode(32 + Math.floor(r() * 95)))).join('');
const protoKeys = () => Object.getOwnPropertyNames(Object.prototype).sort().join();
const before = protoKeys();
afterEach(() => expect(protoKeys()).toBe(before));

/** A ZIP with one deflated entry whose header lies about its uncompressed size. */
function lyingZip(name: string, data: Uint8Array, declaredSize: number): Uint8Array {
  const comp = deflateRawSync(data);
  const enc = new TextEncoder().encode(name);
  const local = new Uint8Array(30 + enc.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true); lv.setUint16(8, 8, true); lv.setUint32(14, crc32(data), true);
  lv.setUint32(18, comp.length, true); lv.setUint32(22, declaredSize, true); lv.setUint16(26, enc.length, true); local.set(enc, 30);
  const central = new Uint8Array(46 + enc.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true); cv.setUint16(10, 8, true); cv.setUint32(16, crc32(data), true);
  cv.setUint32(20, comp.length, true); cv.setUint32(24, declaredSize, true); cv.setUint16(28, enc.length, true); cv.setUint32(42, 0, true); central.set(enc, 46);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true); ev.setUint32(16, local.length + comp.length, true);
  const out = new Uint8Array(local.length + comp.length + central.length + 22);
  out.set(local, 0); out.set(comp, local.length); out.set(central, local.length + comp.length); out.set(eocd, local.length + comp.length + central.length);
  return out;
}

describe('fuzz: CSV import', () => {
  it('3,000 random CSV files parse without throwing, in linear time', () => {
    const r = rng(21);
    for (let i = 0; i < 3000; i++) {
      const text = hostile(r, 200);
      const rows = parseDelimited(text);
      expect(Array.isArray(rows)).toBe(true);
    }
    const t0 = performance.now();
    parseDelimited('"'.repeat(2_000_000));
    parseDelimited('a,'.repeat(1_000_000));
    parseDelimited('\n'.repeat(1_000_000));
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  it('hostile headers become unique, safe field names; rows never get a polluted prototype', () => {
    const r = rng(22);
    for (let i = 0; i < 2000; i++) {
      const header = Array.from({ length: 1 + Math.floor(r() * 6) }, () => (r() < 0.3 ? NASTY[Math.floor(r() * 5)] : hostile(r, 6)));
      const fields = sanitizeHeaders(header).map((h) => h.field);
      expect(new Set(fields.map((f) => f.toLowerCase())).size).toBe(fields.length);
      for (const f of fields) {
        expect(f).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);
        expect(['__proto__', 'constructor', 'prototype', 'tostring', 'hasownproperty']).not.toContain(f.toLowerCase());
      }
      let g;
      try {
        g = buildImportedGrid(header, [header.map(() => hostile(r, 5))], { fileName: 'x.csv', fileType: 'csv' });
      } catch (e) {
        expect(e).toBeInstanceOf(ImportError); // e.g. a header row with no usable names
        continue;
      }
      for (const row of g.rowData) expect(Object.getPrototypeOf(row)).toBe(Object.prototype);
    }
  });

  it('number and type inference never throws on hostile values', () => {
    const r = rng(23);
    for (let i = 0; i < 5000; i++) {
      const v = hostile(r, 10);
      expect(() => parseNumberLike(v)).not.toThrow();
      expect(() => inferColumnType([v, v, null, 1])).not.toThrow();
    }
  });
});

describe('fuzz: XLSX / ZIP import', () => {
  const valid = buildXlsx([{ name: 'S', header: ['a', 'b'], rows: [[1, 'x'], [2, 'y']] }]);

  it('random bytes and 2,000 single-byte mutations of a valid workbook are refused or read, never crash or hang', async () => {
    const r = rng(24);
    for (let i = 0; i < 200; i++) {
      const junk = Uint8Array.from({ length: Math.floor(r() * 400) }, () => Math.floor(r() * 256));
      await expect(unzip(junk)).rejects.toBeInstanceOf(Error);
    }
    for (let i = 0; i < 2000; i++) {
      const m = valid.slice();
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) m[Math.floor(r() * m.length)] = Math.floor(r() * 256);
      try {
        await readWorkbook(m);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
      }
    }
  }, 60_000);

  it('a ZIP that lies about its size (zip bomb) is stopped while decompressing', async () => {
    const bomb = lyingZip('xl/worksheets/sheet1.xml', new Uint8Array(50 * 1024 * 1024), 100);
    expect(bomb.length).toBeLessThan(100_000); // ~50 KB on disk, 50 MB expanded
    await expect(unzip(bomb)).rejects.toThrow(/more data than it declares/);
    const honestButHuge = lyingZip('a.xml', new Uint8Array(5 * 1024 * 1024), 5 * 1024 * 1024);
    await expect(unzip(honestButHuge, 1024 * 1024)).rejects.toThrow(/more data than allowed/);
  });

  it('workbook XML with a DTD (entity expansion / XXE) is refused', async () => {
    const enc = new TextEncoder();
    const evil = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]><workbook><sheets><sheet name="&b;" sheetId="1"/></sheets></workbook>`;
    const files = await unzip(valid);
    const parts = [...files].map(([name, data]) => ({ name, data: name === 'xl/workbook.xml' ? enc.encode(evil) : data }));
    await expect(readWorkbook(zipStore(parts))).rejects.toThrow(/DTD/);
  });
});
