const FORBIDDEN = new Set(['__proto__', 'prototype', 'constructor']);
const hasOwn = Object.prototype.hasOwnProperty;

/** One step of a field path. Inherited methods (toString, hasOwnProperty…) are never returned as data. */
function step(cur: any, part: string): unknown {
  if (cur == null || FORBIDDEN.has(part)) return undefined;
  const v = cur[part];
  return typeof v === 'function' && !hasOwn.call(cur, part) ? undefined : v;
}

/** Read a field. "a.b" is a path, unless the object has a key that is literally "a.b", or literal is set (suppressFieldDotNotation). */
export function getPath(obj: unknown, path: string, literal = false): unknown {
  if (obj == null) return undefined;
  if (literal || !path.includes('.')) return step(obj, path);
  if (typeof obj === 'object' && hasOwn.call(obj, path)) return step(obj, path);
  let cur: any = obj;
  for (const part of path.split('.')) {
    cur = step(cur, part);
    if (cur === undefined) return undefined;
  }
  return cur;
}

export function setPath(obj: Record<string, unknown>, path: string, value: unknown, literal = false): void {
  if (FORBIDDEN.has(path)) throw new Error(`Refusing to set unsafe path "${path}"`);
  if (literal || (path.includes('.') && hasOwn.call(obj, path))) {
    obj[path] = value;
    return;
  }
  const parts = path.split('.');
  if (parts.some((p) => FORBIDDEN.has(p))) throw new Error(`Refusing to set unsafe path "${path}"`);
  let cur: any = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

export function defaultCompare(a: unknown, b: unknown): number {
  const an = a == null || a === '';
  const bn = b == null || b === '';
  if (an && bn) return 0;
  if (an) return -1;
  if (bn) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  // BigInt (and BigInt against number) compare exactly
  if ((typeof a === 'bigint' || typeof a === 'number') && (typeof b === 'bigint' || typeof b === 'number')) return a < b ? -1 : a > b ? 1 : 0;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
  return collator.compare(String(a), String(b));
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** 'YYYY-MM-DD' of a Date in the user's time zone (toISOString() would use UTC and can show the day before or after). */
export function localIsoDate(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** ISO text of a Date, or '' for an invalid Date (toISOString() throws on those). */
export function isoDate(d: Date): string {
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/**
 * JSON for display and comparison that never throws: BigInt becomes text and a repeated (circular)
 * reference becomes "[Circular]".
 */
export function safeJson(value: unknown, space?: number): string {
  const seen = new WeakSet<object>();
  try {
    return JSON.stringify(value, (_k, v) => {
      if (typeof v === 'bigint') return v.toString();
      if (v && typeof v === 'object') {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    }, space) ?? '';
  } catch {
    return String(value);
  }
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
export function formatDefault(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? numberFormat.format(value) : '';
  if (typeof value === 'bigint') return value.toLocaleString();
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : localIsoDate(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') return safeJson(value);
  return String(value);
}

type Attrs = Record<string, string | number | boolean | null | undefined | EventListener> & {
  class?: string;
  style?: string;
  text?: string;
};

/** Allows http(s), mailto, blob, relative and fragment URLs; rejects javascript:, data:text/html, vbscript: etc. */
export function isSafeUrl(url: string): boolean {
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const u = url.trim().replace(/[\u0000-\u0020]/g, '');
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(u);
  if (!m) return true; // relative or fragment
  const scheme = m[1].toLowerCase();
  return scheme === 'https' || scheme === 'http' || scheme === 'mailto' || scheme === 'blob' || (scheme === 'data' && /^data:image\/(png|jpe?g|gif|webp);/i.test(u));
}

const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'data', 'cite', 'background', 'ping']);

/**
 * Apply a CSS declaration string ("a: 1px; b: url(x;y)") with style.setProperty, one property at a time.
 * Unlike style.cssText or a style attribute, this is allowed under a strict CSP (style-src without
 * 'unsafe-inline') in Safari as well as Chrome, Edge and Firefox. Semicolons inside (), quotes are kept.
 */
export function setStyles(el: HTMLElement | SVGElement, css: string): void {
  let depth = 0;
  let quote = '';
  let start = 0;
  const apply = (decl: string) => {
    const i = decl.indexOf(':');
    if (i < 0) return;
    const name = decl.slice(0, i).trim();
    let value = decl.slice(i + 1).trim();
    if (!name || !value) return;
    let priority = '';
    const imp = /\s*!important\s*$/i.exec(value);
    if (imp) { priority = 'important'; value = value.slice(0, imp.index).trim(); }
    el.style.setProperty(name.startsWith('--') ? name : name.toLowerCase(), value, priority);
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && depth === 0) { apply(css.slice(start, i)); start = i + 1; }
  }
  apply(css.slice(start));
}

/** Tiny DOM builder. Text is always set via textContent (never HTML). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: Array<Node | string | null | undefined | false> = [],
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k === 'class') el.className = String(v);
    // One CSSOM property at a time: works under a strict CSP in every browser (Safari blocks style.cssText).
    else if (k === 'style') setStyles(el, String(v));
    else if (k.startsWith('on')) {
      // Event handlers are only ever attached as functions — never as inline attribute strings.
      if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (URL_ATTRS.has(k.toLowerCase()) && !isSafeUrl(String(v))) continue;
    else if (k.toLowerCase() === 'srcdoc') continue; // inline HTML documents are never built from data
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

/** Inline SVG icons drawn with DOM APIs (no HTML injection). */
const ICONS: Record<string, string> = {
  asc: 'M7 14l5-5 5 5',
  desc: 'M7 10l5 5 5-5',
  menu: 'M4 6h16M4 12h16M4 18h16',
  filter: 'M3 5h18l-7 8v6l-4-2v-4z',
  chevronRight: 'M9 6l6 6-6 6',
  chevronDown: 'M6 9l6 6 6-6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  close: 'M6 6l12 12M18 6L6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  check: 'M5 12l5 5 9-10',
  pin: 'M12 17v5M8 3h8l-1 6 3 3H6l3-3z',
  columns: 'M4 4h5v16H4zM10 4h4v16h-4zM15 4h5v16h-5z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5',
  first: 'M18 6l-6 6 6 6M8 6v12',
  last: 'M6 6l6 6-6 6M16 6v12',
  prev: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  group: 'M4 6h10M4 12h16M8 18h12',
  block: 'M5 5l14 14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  collapse: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  sparkle: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  table: 'M4 5h16v14H4zM4 10h16M10 5v14',
  sort: 'M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4',
  history: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3',
};

export function icon(name: keyof typeof ICONS | string, size = 14): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', `agr-icon agr-icon-${name}`);
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', ICONS[name] ?? '');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', name === 'grip' ? '3' : '2');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return svg;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Binary search: first index i where offsets[i+1] > y (offsets is prefix sums, length n+1). */
export function indexAtOffset(offsets: ArrayLike<number>, y: number): number {
  let lo = 0;
  let hi = offsets.length - 2;
  if (hi < 0) return 0;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/* ---------- colour / contrast (WCAG 2.x) ---------- */

export function parseColor(c: string): [number, number, number] | null {
  const s = c.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [0, 1, 2].map((i) => parseInt(m![1][i] + m![1][i], 16)) as [number, number, number];
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

export function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(fg: string, bg: string): number {
  const a = parseColor(fg);
  const b = parseColor(bg);
  if (!a || !b) return 0;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Pick black or white text for a given background. */
export function readableOn(bg: string): string {
  return contrastRatio('#000000', bg) >= contrastRatio('#ffffff', bg) ? '#111111' : '#ffffff';
}

let uidCounter = 0;
export function uid(prefix = 'agr'): string {
  uidCounter += 1;
  return `${prefix}-${uidCounter.toString(36)}`;
}

export function prefersReducedMotion(): boolean {
  try {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  } catch {
    return false;
  }
}

const ICON_TAGS = new Set(['svg', 'path', 'g', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'title', 'span', 'i', 'b', 'img', 'use', 'defs', 'symbol']);
/**
 * An icon given as markup (gridOptions.icons / colDef.icons, AG Grid style) turned into elements
 * with only harmless tags and attributes: no scripts, event handlers or javascript: URLs.
 */
export function iconFromMarkup(markup: string, allowed: Set<string> = ICON_TAGS): HTMLElement {
  const host = document.createElement('span');
  const doc = new DOMParser().parseFromString(`<body>${markup}</body>`, 'text/html');
  const copy = (src: Node, into: Node) => {
    for (const n of Array.from(src.childNodes)) {
      if (n.nodeType === 3) {
        into.appendChild(document.createTextNode(n.textContent ?? ''));
      } else if (n.nodeType === 1) {
        const el = n as Element;
        const tag = el.tagName.toLowerCase();
        if (!allowed.has(tag)) continue;
        const out = el.namespaceURI === 'http://www.w3.org/2000/svg' || tag === 'svg' || into instanceof SVGElement
          ? document.createElementNS('http://www.w3.org/2000/svg', tag)
          : document.createElement(tag);
        for (const a of Array.from(el.attributes)) {
          const name = a.name.toLowerCase();
          if (name.startsWith('on') || name === 'style') continue;
          if ((name === 'href' || name === 'xlink:href' || name === 'src') && !isSafeUrl(a.value)) continue;
          out.setAttribute(a.name, a.value);
        }
        into.appendChild(out);
        copy(el, out);
      }
    }
  };
  copy(doc.body, host);
  return host;
}

const TEMPLATE_TAGS = new Set([...ICON_TAGS, 'div', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'small', 'u', 'br', 'hr', 'ul', 'ol', 'li', 'section', 'header', 'footer', 'label']);
/** A small HTML template (detail row template) made safe: layout and text tags only, no scripts or handlers. */
export function templateFromMarkup(markup: string): HTMLElement {
  const el = iconFromMarkup(markup, TEMPLATE_TAGS);
  const div = document.createElement('div');
  div.append(...Array.from(el.childNodes));
  return div;
}

/**
 * Insert `items` into `arr` at `at`, in place. Unlike `arr.splice(at, 0, ...items)` this works for any
 * number of items: spreading hundreds of thousands of values into a call overflows the call stack.
 */
export function insertAll<T>(arr: T[], at: number, items: readonly T[]): void {
  const tail = at < arr.length ? arr.splice(at) : [];
  for (const it of items) arr.push(it);
  for (const it of tail) arr.push(it);
}
