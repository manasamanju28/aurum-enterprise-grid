/**
 * PDF export helpers: TrueType fonts (full Unicode), Arabic shaping and right-to-left ordering, and images
 * (JPEG, PNG with transparency). No dependencies; everything runs synchronously during export.
 * Licensed under the Aurum Grid Enterprise licence.
 */

/* ---------------- base64 ---------------- */

export function base64Bytes(b64: string): Uint8Array {
  const clean = b64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/* ---------------- inflate (RFC 1950 / 1951), synchronous ---------------- */

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

interface Huff { counts: Uint16Array; symbols: Uint16Array }
function buildHuff(lengths: ArrayLike<number>, n: number): Huff {
  const counts = new Uint16Array(16);
  const symbols = new Uint16Array(n);
  for (let i = 0; i < n; i++) counts[lengths[i]]++;
  counts[0] = 0;
  const offs = new Uint16Array(16);
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
  for (let i = 0; i < n; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;
  return { counts, symbols };
}

/** zlib-wrapped (or raw, with raw = true) deflate data → bytes. Throws on corrupt input or over maxOut bytes. */
export function inflateSync(data: Uint8Array, raw = false, maxOut = 256 * 1024 * 1024): Uint8Array {
  let pos = raw ? 0 : 2;
  let bitBuf = 0;
  let bitCnt = 0;
  let out = new Uint8Array(Math.max(1024, data.length * 4));
  let outLen = 0;
  const need = (n: number) => {
    if (outLen + n <= out.length) return;
    let size = out.length * 2;
    while (size < outLen + n) size *= 2;
    if (size > maxOut * 2) {
      if (outLen + n > maxOut) throw new Error('inflate: output too large');
      size = maxOut;
    }
    const next = new Uint8Array(size);
    next.set(out.subarray(0, outLen));
    out = next;
  };
  const bits = (n: number) => {
    while (bitCnt < n) {
      if (pos >= data.length) throw new Error('inflate: unexpected end of data');
      bitBuf |= data[pos++] << bitCnt;
      bitCnt += 8;
    }
    const v = bitBuf & ((1 << n) - 1);
    bitBuf >>>= n;
    bitCnt -= n;
    return v;
  };
  const decode = (h: Huff) => {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const count = h.counts[len];
      if (code - count < first) return h.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('inflate: bad code');
  };
  const fixedLit = (() => {
    const l = new Uint8Array(288);
    l.fill(8, 0, 144);
    l.fill(9, 144, 256);
    l.fill(7, 256, 280);
    l.fill(8, 280, 288);
    return buildHuff(l, 288);
  })();
  const fixedDist = buildHuff(new Uint8Array(30).fill(5), 30);
  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0;
      bitCnt = 0;
      const len = data[pos] | (data[pos + 1] << 8);
      pos += 4;
      if (pos + len > data.length) throw new Error('inflate: stored block past end');
      need(len);
      out.set(data.subarray(pos, pos + len), outLen);
      outLen += len;
      pos += len;
      continue;
    }
    let lit = fixedLit;
    let dist = fixedDist;
    if (type === 2) {
      const hlit = bits(5) + 257;
      const hdist = bits(5) + 1;
      const hclen = bits(4) + 4;
      const cl = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) cl[CL_ORDER[i]] = bits(3);
      const clh = buildHuff(cl, 19);
      const lens = new Uint8Array(hlit + hdist);
      for (let i = 0; i < hlit + hdist; ) {
        const sym = decode(clh);
        if (sym < 16) lens[i++] = sym;
        else {
          let rep = 0;
          let val = 0;
          if (sym === 16) {
            if (!i) throw new Error('inflate: repeat with no previous length');
            val = lens[i - 1];
            rep = 3 + bits(2);
          } else if (sym === 17) rep = 3 + bits(3);
          else rep = 11 + bits(7);
          if (i + rep > hlit + hdist) throw new Error('inflate: too many lengths');
          while (rep--) lens[i++] = val;
        }
      }
      lit = buildHuff(lens.subarray(0, hlit), hlit);
      dist = buildHuff(lens.subarray(hlit), hdist);
    } else if (type !== 1) throw new Error('inflate: bad block type');
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) {
        need(1);
        out[outLen++] = sym;
      } else if (sym === 256) break;
      else {
        const li = sym - 257;
        if (li >= 29) throw new Error('inflate: bad length');
        const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        const di = decode(dist);
        if (di >= 30) throw new Error('inflate: bad distance');
        const d = DIST_BASE[di] + bits(DIST_EXTRA[di]);
        if (d > outLen) throw new Error('inflate: distance too far back');
        need(len);
        for (let k = 0; k < len; k++, outLen++) out[outLen] = out[outLen - d];
      }
    }
  }
  return out.slice(0, outLen);
}

/* ---------------- images ---------------- */

export interface DecodedImage {
  width: number;
  height: number;
  /** PDF image XObject dictionary entries (without /Length) and its stream. */
  dict: string;
  data: Uint8Array;
  /** Soft mask (alpha) for PNGs with transparency. */
  smask?: Uint8Array;
}

function jpegInfo(b: Uint8Array): DecodedImage {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('Not a JPEG image');
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      const height = (b[i + 5] << 8) | b[i + 6];
      const width = (b[i + 7] << 8) | b[i + 8];
      const comps = b[i + 9];
      const cs = comps === 1 ? '/DeviceGray' : comps === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
      return { width, height, dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode`, data: b };
    }
    i += 2 + len;
  }
  throw new Error('JPEG: size not found');
}

function pngDecode(b: Uint8Array): DecodedImage {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (sig.some((v, k) => b[k] !== v)) throw new Error('Not a PNG image');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let i = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let ctype = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  while (i + 8 <= b.length) {
    const len = dv.getUint32(i);
    const type = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    const body = b.subarray(i + 8, i + 8 + len);
    if (type === 'IHDR') {
      width = dv.getUint32(i + 8);
      height = dv.getUint32(i + 12);
      depth = body[8];
      ctype = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    i += 12 + len;
  }
  if (!width || !height) throw new Error('PNG: no IHDR');
  if (width * height > 40_000_000) throw new Error('PNG: image too large');
  const zlen = idat.reduce((a, c) => a + c.length, 0);
  const z = new Uint8Array(zlen);
  idat.reduce((o, c) => (z.set(c, o), o + c.length), 0);
  const raw = inflateSync(z);
  const channels = ctype === 0 ? 1 : ctype === 2 ? 3 : ctype === 3 ? 1 : ctype === 4 ? 2 : 4;
  const bpp = Math.max(1, (channels * depth) >> 3);
  // samples of one pass → RGBA8 written into the full image
  const rgba = new Uint8Array(width * height * 4);
  const sample = (row: Uint8Array, x: number, c: number): number => {
    if (depth === 8) return row[x * channels + c];
    if (depth === 16) return row[(x * channels + c) * 2];
    const per = 8 / depth;
    const byte = row[Math.floor(x / per)];
    const shift = (per - 1 - (x % per)) * depth;
    const v = (byte >> shift) & ((1 << depth) - 1);
    return ctype === 3 ? v : Math.round((v * 255) / ((1 << depth) - 1));
  };
  const sample16 = (row: Uint8Array, x: number, c: number) => (row[(x * channels + c) * 2] << 8) | row[(x * channels + c) * 2 + 1];
  let off = 0;
  const pass = (pw: number, ph: number, put: (x: number, y: number) => number) => {
    if (!pw || !ph) return;
    const stride = Math.ceil((pw * channels * depth) / 8);
    let prev = new Uint8Array(stride);
    for (let y = 0; y < ph; y++) {
      const ft = raw[off++];
      const row = raw.slice(off, off + stride);
      off += stride;
      for (let k = 0; k < stride; k++) {
        const a = k >= bpp ? row[k - bpp] : 0;
        const up = prev[k];
        const c = k >= bpp ? prev[k - bpp] : 0;
        if (ft === 1) row[k] = (row[k] + a) & 255;
        else if (ft === 2) row[k] = (row[k] + up) & 255;
        else if (ft === 3) row[k] = (row[k] + ((a + up) >> 1)) & 255;
        else if (ft === 4) {
          const p = a + up - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - up);
          const pc = Math.abs(p - c);
          row[k] = (row[k] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255;
        }
      }
      for (let x = 0; x < pw; x++) {
        const o = put(x, y) * 4;
        if (ctype === 3) {
          const idx = sample(row, x, 0);
          rgba[o] = palette?.[idx * 3] ?? 0;
          rgba[o + 1] = palette?.[idx * 3 + 1] ?? 0;
          rgba[o + 2] = palette?.[idx * 3 + 2] ?? 0;
          rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
        } else if (ctype === 0 || ctype === 4) {
          const g = sample(row, x, 0);
          rgba[o] = rgba[o + 1] = rgba[o + 2] = g;
          rgba[o + 3] = ctype === 4 ? sample(row, x, 1) : trns && (depth === 16 ? sample16(row, x, 0) : sample(row, x, 0)) === (depth === 16 ? (trns[0] << 8) | trns[1] : depth === 8 ? trns[1] : Math.round((((trns[0] << 8) | trns[1]) * 255) / ((1 << depth) - 1))) ? 0 : 255;
        } else {
          rgba[o] = sample(row, x, 0);
          rgba[o + 1] = sample(row, x, 1);
          rgba[o + 2] = sample(row, x, 2);
          if (ctype === 6) rgba[o + 3] = sample(row, x, 3);
          else {
            let a = 255;
            if (trns && trns.length >= 6) {
              const key = depth === 16 ? [sample16(row, x, 0), sample16(row, x, 1), sample16(row, x, 2)] : [rgba[o], rgba[o + 1], rgba[o + 2]];
              const t = [(trns[0] << 8) | trns[1], (trns[2] << 8) | trns[3], (trns[4] << 8) | trns[5]];
              if (key[0] === t[0] && key[1] === t[1] && key[2] === t[2]) a = 0;
            }
            rgba[o + 3] = a;
          }
        }
      }
      prev = row;
    }
  };
  if (interlace) {
    const passes = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
    for (const [x0, y0, dx, dy] of passes) {
      const pw = Math.ceil((width - x0) / dx);
      const ph = Math.ceil((height - y0) / dy);
      pass(width > x0 ? pw : 0, height > y0 ? ph : 0, (x, y) => (y0 + y * dy) * width + x0 + x * dx);
    }
  } else pass(width, height, (x, y) => y * width + x);
  const rgb = new Uint8Array(width * height * 3);
  const alpha = new Uint8Array(width * height);
  let anyAlpha = false;
  for (let k = 0; k < width * height; k++) {
    rgb[k * 3] = rgba[k * 4];
    rgb[k * 3 + 1] = rgba[k * 4 + 1];
    rgb[k * 3 + 2] = rgba[k * 4 + 2];
    alpha[k] = rgba[k * 4 + 3];
    if (alpha[k] !== 255) anyAlpha = true;
  }
  return { width, height, dict: `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8`, data: rgb, smask: anyAlpha ? alpha : undefined };
}

/** Decode a base64 JPEG or PNG for embedding. */
export function decodeImage(base64: string, type: string): DecodedImage {
  const bytes = base64Bytes(base64);
  const t = type.toLowerCase();
  if (t === 'png' || (bytes[0] === 0x89 && bytes[1] === 0x50)) return pngDecode(bytes);
  if (t === 'jpg' || t === 'jpeg' || (bytes[0] === 0xff && bytes[1] === 0xd8)) return jpegInfo(bytes);
  throw new Error(`Unsupported image type: ${type}`);
}

/* ---------------- TrueType ---------------- */

export interface TrueTypeFont {
  name: string;
  data: Uint8Array;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  italicAngle: number;
  weight: number;
  /** Outlines are CFF (an OpenType .otf font) rather than TrueType glyf. */
  cff: boolean;
  advance: (gid: number) => number;
  glyph: (codePoint: number) => number;
}

export function parseTrueType(input: ArrayBuffer | Uint8Array): TrueTypeFont {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tag = dv.getUint32(0);
  const cff = tag === 0x4f54544f; // 'OTTO'
  if (!cff && tag !== 0x00010000 && tag !== 0x74727565) throw new Error('PDF export: not a TrueType or OpenType font');
  const n = dv.getUint16(4);
  const tables: Record<string, { off: number; len: number }> = {};
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const t = String.fromCharCode(data[r], data[r + 1], data[r + 2], data[r + 3]);
    tables[t] = { off: dv.getUint32(r + 8), len: dv.getUint32(r + 12) };
  }
  for (const t of ['head', 'hhea', 'hmtx', 'cmap', 'maxp']) if (!tables[t]) throw new Error(`PDF export: font has no ${t} table`);
  const head = tables.head.off;
  const unitsPerEm = dv.getUint16(head + 18);
  const bbox: [number, number, number, number] = [dv.getInt16(head + 36), dv.getInt16(head + 38), dv.getInt16(head + 40), dv.getInt16(head + 42)];
  const hhea = tables.hhea.off;
  const ascent = dv.getInt16(hhea + 4);
  const descent = dv.getInt16(hhea + 6);
  const nHMetrics = dv.getUint16(hhea + 34);
  const numGlyphs = dv.getUint16(tables.maxp.off + 4);
  const hmtx = tables.hmtx.off;
  const lastAdv = dv.getUint16(hmtx + (nHMetrics - 1) * 4);
  const advance = (gid: number) => (gid < nHMetrics ? dv.getUint16(hmtx + gid * 4) : lastAdv);
  let capHeight = ascent * 0.7;
  let weight = 400;
  if (tables['OS/2']) {
    const os2 = tables['OS/2'].off;
    weight = dv.getUint16(os2 + 4);
    if (dv.getUint16(os2) >= 2 && tables['OS/2'].len >= 90) capHeight = dv.getInt16(os2 + 88);
  }
  const italicAngle = tables.post ? dv.getInt32(tables.post.off + 4) / 65536 : 0;
  // cmap: prefer format 12 (full Unicode), then format 4 (BMP)
  const cmap = tables.cmap.off;
  const nSub = dv.getUint16(cmap + 2);
  let f12 = -1;
  let f4 = -1;
  for (let i = 0; i < nSub; i++) {
    const pid = dv.getUint16(cmap + 4 + i * 8);
    const eid = dv.getUint16(cmap + 6 + i * 8);
    const off = cmap + dv.getUint32(cmap + 8 + i * 8);
    const fmt = dv.getUint16(off);
    if (fmt === 12 && (pid === 3 || pid === 0)) f12 = off;
    if (fmt === 4 && ((pid === 3 && (eid === 1 || eid === 0)) || pid === 0)) f4 = off;
  }
  const cache = new Map<number, number>();
  const look = (cp: number): number => {
    if (f12 >= 0) {
      const groups = dv.getUint32(f12 + 12);
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = f12 + 16 + mid * 12;
        const start = dv.getUint32(g);
        const end = dv.getUint32(g + 4);
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return dv.getUint32(g + 8) + (cp - start);
      }
      return 0;
    }
    if (f4 >= 0 && cp <= 0xffff) {
      const segX2 = dv.getUint16(f4 + 6);
      const ends = f4 + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      for (let s = 0; s < segX2; s += 2) {
        if (cp > dv.getUint16(ends + s)) continue;
        const start = dv.getUint16(starts + s);
        if (cp < start) return 0;
        const delta = dv.getInt16(deltas + s);
        const ro = dv.getUint16(ranges + s);
        if (!ro) return (cp + delta) & 0xffff;
        const gOff = ranges + s + ro + (cp - start) * 2;
        const g = dv.getUint16(gOff);
        return g ? (g + delta) & 0xffff : 0;
      }
    }
    return 0;
  };
  const glyph = (cp: number) => {
    let g = cache.get(cp);
    if (g == null) {
      g = look(cp);
      if (g >= numGlyphs) g = 0;
      cache.set(cp, g);
    }
    return g;
  };
  // PostScript name (name id 6), else family (id 1)
  let name = '';
  if (tables.name) {
    const nt = tables.name.off;
    const count = dv.getUint16(nt + 2);
    const strOff = nt + dv.getUint16(nt + 4);
    for (const want of [6, 1]) {
      for (let i = 0; i < count && !name; i++) {
        const r = nt + 6 + i * 12;
        const pid = dv.getUint16(r);
        const nid = dv.getUint16(r + 6);
        if (nid !== want) continue;
        const len = dv.getUint16(r + 8);
        const off = strOff + dv.getUint16(r + 10);
        let s = '';
        if (pid === 3 || pid === 0) for (let k = 0; k + 1 < len; k += 2) s += String.fromCharCode(dv.getUint16(off + k));
        else for (let k = 0; k < len; k++) s += String.fromCharCode(data[off + k]);
        name = s;
      }
      if (name) break;
    }
  }
  name = (name || 'CustomFont').replace(/[^A-Za-z0-9+\-_]/g, '') || 'CustomFont';
  return { name, data, unitsPerEm, ascent, descent, capHeight, bbox, italicAngle, weight, cff, advance, glyph };
}

/* ---------------- Arabic shaping and right-to-left ordering ---------------- */

// [isolated, final, initial, medial]; two entries = joins on the right only
const ARABIC: Record<number, number[]> = {
  0x621: [0xfe80], 0x622: [0xfe81, 0xfe82], 0x623: [0xfe83, 0xfe84], 0x624: [0xfe85, 0xfe86], 0x625: [0xfe87, 0xfe88],
  0x626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], 0x627: [0xfe8d, 0xfe8e], 0x628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], 0x629: [0xfe93, 0xfe94],
  0x62a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], 0x62b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], 0x62c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0],
  0x62d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], 0x62e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], 0x62f: [0xfea9, 0xfeaa], 0x630: [0xfeab, 0xfeac],
  0x631: [0xfead, 0xfeae], 0x632: [0xfeaf, 0xfeb0], 0x633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], 0x634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8],
  0x635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], 0x636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], 0x637: [0xfec1, 0xfec2, 0xfec3, 0xfec4],
  0x638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], 0x639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], 0x63a: [0xfecd, 0xfece, 0xfecf, 0xfed0],
  0x641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], 0x642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], 0x643: [0xfed9, 0xfeda, 0xfedb, 0xfedc],
  0x644: [0xfedd, 0xfede, 0xfedf, 0xfee0], 0x645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], 0x646: [0xfee5, 0xfee6, 0xfee7, 0xfee8],
  0x647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], 0x648: [0xfeed, 0xfeee], 0x649: [0xfeef, 0xfef0], 0x64a: [0xfef1, 0xfef2, 0xfef3, 0xfef4],
};
const LAM_ALEF: Record<number, [number, number]> = { 0x622: [0xfef5, 0xfef6], 0x623: [0xfef7, 0xfef8], 0x625: [0xfef9, 0xfefa], 0x627: [0xfefb, 0xfefc] };
const isMark = (c: number) => (c >= 0x64b && c <= 0x65f) || c === 0x670;
const dual = (c: number) => (ARABIC[c]?.length ?? 0) === 4 || c === 0x640;
const joins = (c: number) => !!ARABIC[c] || c === 0x640;

/** Contextual Arabic letter forms (Unicode presentation forms), used when the font has those glyphs. */
export function shapeArabic(text: string, has: (cp: number) => boolean): string {
  const cps = [...text].map((c) => c.codePointAt(0)!);
  if (!cps.some((c) => c >= 0x600 && c <= 0x6ff)) return text;
  const out: number[] = [];
  const prevJoin = (i: number) => {
    for (let k = i - 1; k >= 0; k--) if (!isMark(cps[k])) return dual(cps[k]);
    return false;
  };
  const nextJoin = (i: number) => {
    for (let k = i + 1; k < cps.length; k++) if (!isMark(cps[k])) return joins(cps[k]);
    return false;
  };
  for (let i = 0; i < cps.length; i++) {
    const c = cps[i];
    const forms = ARABIC[c];
    if (c === 0x644 && LAM_ALEF[cps[i + 1]]) {
      const lig = LAM_ALEF[cps[i + 1]][prevJoin(i) ? 1 : 0];
      if (has(lig)) {
        out.push(lig);
        i++;
        continue;
      }
    }
    if (!forms) {
      out.push(c);
      continue;
    }
    const before = prevJoin(i);
    const after = forms.length === 4 && nextJoin(i);
    const f = before && after ? forms[3] : !before && after ? forms[2] : before && forms.length > 1 ? forms[1] : forms[0];
    out.push(f && has(f) ? f : c);
  }
  return String.fromCodePoint(...out);
}

const isRtlChar = (c: number) => (c >= 0x590 && c <= 0x8ff) || (c >= 0xfb1d && c <= 0xfdff) || (c >= 0xfe70 && c <= 0xfefc);
const isLtrStrong = (ch: string) => /[\p{L}\p{N}]/u.test(ch) && !isRtlChar(ch.codePointAt(0)!);
const MIRROR: Record<string, string> = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«' };

/** Paragraph direction from the first strong character. */
export function firstStrongRtl(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (isRtlChar(c)) return true;
    if (isLtrStrong(ch)) return false;
  }
  return false;
}

/**
 * Logical → visual order for one line (a simplified bidi algorithm: right-to-left runs are reversed with mirrored
 * brackets; numbers and Latin text inside them keep their own order).
 */
export function visualOrder(text: string, rtl: boolean): string {
  const chars = [...text];
  if (!rtl && !chars.some((ch) => isRtlChar(ch.codePointAt(0)!))) return text;
  type Run = { rtl: boolean; chars: string[] };
  const runs: Run[] = [];
  for (const ch of chars) {
    const c = ch.codePointAt(0)!;
    const strong = isRtlChar(c) ? true : isLtrStrong(ch) ? false : null;
    const last = runs[runs.length - 1];
    if (strong === null) {
      if (last) last.chars.push(ch);
      else runs.push({ rtl, chars: [ch] });
    } else if (last && last.rtl === strong) last.chars.push(ch);
    else runs.push({ rtl: strong, chars: [ch] });
  }
  // trailing neutrals of an embedded run belong to the paragraph direction
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.rtl === rtl) continue;
    let k = r.chars.length;
    while (k > 0 && !(r.rtl ? isRtlChar(r.chars[k - 1].codePointAt(0)!) : isLtrStrong(r.chars[k - 1]))) k--;
    if (k < r.chars.length) {
      const moved = r.chars.splice(k);
      runs.splice(i + 1, 0, { rtl, chars: moved });
      i++;
    }
  }
  const flat = runs.map((r) => (r.rtl ? [...r.chars].reverse().map((ch) => MIRROR[ch] ?? ch).join('') : r.chars.join('')));
  return (rtl ? flat.reverse() : flat).join('');
}

/* ---------------- TrueType subsetting ---------------- */

/**
 * A copy of the font with only the given glyphs' outlines (others left empty, so glyph ids stay the same) and only the
 * tables a PDF reader needs. Composite glyphs keep their components.
 */
export function subsetTrueType(data: Uint8Array, keep: Iterable<number>): Uint8Array {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const n = dv.getUint16(4);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0; i < n; i++) {
    const r = 12 + i * 16;
    const t = String.fromCharCode(data[r], data[r + 1], data[r + 2], data[r + 3]);
    const off = dv.getUint32(r + 8);
    tables.set(t, data.subarray(off, off + dv.getUint32(r + 12)));
  }
  const head = tables.get('head');
  const loca = tables.get('loca');
  const glyf = tables.get('glyf');
  const maxp = tables.get('maxp');
  if (!head || !loca || !glyf || !maxp) return data;
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const longLoca = hv.getInt16(50) === 1;
  const numGlyphs = new DataView(maxp.buffer, maxp.byteOffset, maxp.byteLength).getUint16(4);
  const lv = new DataView(loca.buffer, loca.byteOffset, loca.byteLength);
  const off = (g: number) => (longLoca ? lv.getUint32(g * 4) : lv.getUint16(g * 2) * 2);
  const gv = new DataView(glyf.buffer, glyf.byteOffset, glyf.byteLength);
  const keepSet = new Set<number>([0]);
  const stack = [...keep];
  while (stack.length) {
    const g = stack.pop()!;
    if (g < 0 || g >= numGlyphs || keepSet.has(g)) continue;
    keepSet.add(g);
    const a = off(g);
    const b = off(g + 1);
    if (b - a < 10 || gv.getInt16(a) >= 0) continue;
    // composite: walk components
    let p = a + 10;
    for (;;) {
      const flags = gv.getUint16(p);
      stack.push(gv.getUint16(p + 2));
      p += 4 + (flags & 1 ? 4 : 2);
      if (flags & 8) p += 2;
      else if (flags & 0x40) p += 4;
      else if (flags & 0x80) p += 8;
      if (!(flags & 0x20)) break;
    }
  }
  // new glyf + long loca
  let size = 0;
  for (const g of keepSet) size += (off(g + 1) - off(g) + 3) & ~3;
  const nglyf = new Uint8Array(size);
  const nloca = new Uint8Array((numGlyphs + 1) * 4);
  const nlv = new DataView(nloca.buffer);
  let pos = 0;
  for (let g = 0; g < numGlyphs; g++) {
    nlv.setUint32(g * 4, pos);
    if (keepSet.has(g)) {
      const a = off(g);
      const b = off(g + 1);
      nglyf.set(glyf.subarray(a, b), pos);
      pos += (b - a + 3) & ~3;
    }
  }
  nlv.setUint32(numGlyphs * 4, pos);
  const nhead = head.slice();
  const nhv = new DataView(nhead.buffer);
  nhv.setUint32(8, 0); // checkSumAdjustment
  nhv.setInt16(50, 1);
  const out = new Map<string, Uint8Array>();
  for (const t of ['cvt ', 'fpgm', 'prep', 'hhea', 'hmtx', 'maxp', 'OS/2', 'post', 'name']) {
    const v = tables.get(t);
    if (v) out.set(t, v);
  }
  out.set('head', nhead);
  out.set('loca', nloca);
  out.set('glyf', nglyf.subarray(0, pos));
  const tags = [...out.keys()].sort();
  const numT = tags.length;
  let entry = 1;
  let log = 0;
  while (entry * 2 <= numT) {
    entry *= 2;
    log++;
  }
  let total = 12 + numT * 16;
  for (const t of tags) total += (out.get(t)!.length + 3) & ~3;
  const file = new Uint8Array(total);
  const fv = new DataView(file.buffer);
  fv.setUint32(0, 0x00010000);
  fv.setUint16(4, numT);
  fv.setUint16(6, entry * 16);
  fv.setUint16(8, log);
  fv.setUint16(10, numT * 16 - entry * 16);
  let at = 12 + numT * 16;
  tags.forEach((t, i) => {
    const body = out.get(t)!;
    const r = 12 + i * 16;
    for (let k = 0; k < 4; k++) file[r + k] = t.charCodeAt(k);
    let sum = 0;
    const padded = (body.length + 3) & ~3;
    file.set(body, at);
    for (let k = 0; k < padded; k += 4) sum = (sum + fv.getUint32(at + k)) >>> 0;
    fv.setUint32(r + 4, sum);
    fv.setUint32(r + 8, at);
    fv.setUint32(r + 12, body.length);
    at += padded;
  });
  return file;
}

/** Pixel size of a PNG, JPEG or GIF without decoding it. */
export function imageDimensions(b: Uint8Array): { width: number; height: number; ext: 'png' | 'jpeg' | 'gif' } {
  if (b[0] === 0x89 && b[1] === 0x50) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20), ext: 'png' };
  }
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return { width: b[6] | (b[7] << 8), height: b[8] | (b[9] << 8), ext: 'gif' };
  if (b[0] === 0xff && b[1] === 0xd8) {
    const j = jpegInfo(b);
    return { width: j.width, height: j.height, ext: 'jpeg' };
  }
  throw new Error('Unsupported image (PNG, JPEG or GIF expected)');
}
