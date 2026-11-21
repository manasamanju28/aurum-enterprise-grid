import { toNumber } from './transform.js';


/** Math.min / Math.max over a list of any length (spreading a long list overflows the call stack). */
function minOf(xs: Iterable<number>): number {
  let m = Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x < m) m = x;
  }
  return m;
}
function maxOf(xs: Iterable<number>): number {
  let m = -Infinity;
  for (const x of xs) {
    if (Number.isNaN(x)) return NaN;
    if (x > m) m = x;
  }
  return m;
}

const NS = 'http://www.w3.org/2000/svg';

export interface SparklineOptions {
  /** 'line' (default), 'area', or bars: 'bar' (horizontal, as AG Grid) / 'column'. */
  type?: 'line' | 'area' | 'bar' | 'column';
  width?: number;
  height?: number;
  /** Colours (default: the theme's success / danger by trend). */
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  marker?: { enabled?: boolean; size?: number; fill?: string };
  /** Colour rising/falling lines with the theme's success/danger tokens. */
  trendColors?: boolean;
  area?: boolean;
  format?: (v: number) => string;
}

/** Tiny inline SVG line chart with an emphasised last point. */
export function createSparkline(values: unknown[], o: SparklineOptions = {}): SVGSVGElement {
  const w = o.width ?? 96;
  const h = o.height ?? 22;
  const vals = values.map(toNumber);
  const svgEl = document.createElementNS(NS, 'svg');
  svgEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svgEl.setAttribute('width', String(w));
  svgEl.setAttribute('height', String(h));
  svgEl.setAttribute('class', 'agc-spark');
  svgEl.setAttribute('role', 'img');
  if (vals.length < 2) {
    svgEl.setAttribute('aria-label', 'Not enough history');
    return svgEl;
  }
  const lo = minOf(vals);
  const hi = maxOf(vals);
  const x = (i: number) => 1 + (i / (vals.length - 1)) * (w - 4);
  const y = (v: number) => (hi === lo ? h / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (h - 4));
  const first = vals[0];
  const last = vals[vals.length - 1];
  const up = last >= first;
  const color = o.trendColors === false ? 'var(--agr-accent)' : up ? 'var(--agr-success)' : 'var(--agr-danger)';
  if (o.type === 'bar' || o.type === 'column') {
    // bars from zero (or the lowest value when every value is positive)
    const base = lo > 0 ? lo : 0;
    const top = Math.max(hi, 0);
    const bottom = Math.min(lo, 0);
    const span = top - bottom || 1;
    const n = vals.length;
    vals.forEach((v, i) => {
      const r = document.createElementNS(NS, 'rect');
      if (o.type === 'column') {
        const bw = Math.max(1, (w - 2) / n - 1);
        const y0 = 2 + ((top - Math.max(v, base)) / span) * (h - 4);
        const y1 = 2 + ((top - Math.min(v, base)) / span) * (h - 4);
        r.setAttribute('x', String(1 + i * ((w - 2) / n)));
        r.setAttribute('y', y0.toFixed(1));
        r.setAttribute('width', bw.toFixed(1));
        r.setAttribute('height', Math.max(1, y1 - y0).toFixed(1));
      } else {
        const bh = Math.max(1, (h - 2) / n - 1);
        const x0 = 1 + ((Math.min(v, base) - bottom) / span) * (w - 2);
        const x1 = 1 + ((Math.max(v, base) - bottom) / span) * (w - 2);
        r.setAttribute('x', x0.toFixed(1));
        r.setAttribute('y', String(1 + i * ((h - 2) / n)));
        r.setAttribute('width', Math.max(1, x1 - x0).toFixed(1));
        r.setAttribute('height', bh.toFixed(1));
      }
      r.setAttribute('class', 'agc-spark-bar');
      r.style.fill = o.fill ?? (v >= 0 ? 'var(--agr-success)' : 'var(--agr-danger)');
      svgEl.append(r);
    });
    const fb = o.format ?? ((v: number) => v.toFixed(2));
    svgEl.setAttribute('aria-label', `${n} values from ${fb(lo)} to ${fb(hi)}, last ${fb(last)}`);
    return svgEl;
  }
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  if (o.area !== false && o.type !== 'line' || o.type === 'area') {
    const a = document.createElementNS(NS, 'path');
    a.setAttribute('d', `${d}L${x(vals.length - 1)},${h}L${x(0)},${h}Z`);
    a.setAttribute('class', 'agc-spark-area');
    a.style.fill = o.fill ?? color;
    svgEl.append(a);
  }
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', 'agc-spark-line');
  p.style.stroke = o.stroke ?? color;
  if (o.strokeWidth != null) p.style.strokeWidth = String(o.strokeWidth);
  const c = document.createElementNS(NS, 'circle');
  c.setAttribute('cx', String(x(vals.length - 1)));
  c.setAttribute('cy', String(y(last)));
  c.setAttribute('r', String((o.marker?.size ?? 4.4) / 2));
  c.style.fill = o.marker?.fill ?? o.stroke ?? color;
  svgEl.append(p);
  if (o.marker?.enabled !== false) svgEl.append(c);
  const f = o.format ?? ((v: number) => v.toFixed(2));
  const pct = first ? ((last - first) / Math.abs(first)) * 100 : 0;
  svgEl.setAttribute('aria-label', `Trend ${up ? 'up' : 'down'} ${Math.abs(pct).toFixed(1)}%: from ${f(first)} to ${f(last)}, range ${f(lo)} to ${f(hi)}`);
  return svgEl;
}

/** Grid cell renderer: `cellRenderer: sparklineRenderer({ width: 90 })` on an array-valued column. */
export function sparklineRenderer(o: SparklineOptions = {}) {
  return (params: { value: unknown }) => {
    const wrap = document.createElement('span');
    wrap.className = 'agc-spark-cell';
    const v = Array.isArray(params.value) ? params.value : [];
    const svgEl = createSparkline(v, o);
    wrap.append(svgEl);
    wrap.title = svgEl.getAttribute('aria-label') ?? '';
    return wrap;
  };
}

/**
 * AG Grid's 'agSparklineCellRenderer': cellRendererParams.sparklineOptions { type: 'line' | 'area' | 'bar', stroke, fill,
 * strokeWidth, marker, xKey, yKey }. Values can be numbers, [x, y] pairs or objects (yKey, default 'y').
 */
export function agSparklineCellRenderer(params: { value: unknown; sparklineOptions?: Record<string, any>; eGridCell?: HTMLElement }) {
  const so = params.sparklineOptions ?? {};
  const raw = Array.isArray(params.value) ? params.value : [];
  const yKey = so.yKey ?? 'y';
  const vals = raw.map((v) => (Array.isArray(v) ? v[1] : v && typeof v === 'object' ? (v as Record<string, unknown>)[yKey] : v));
  const type = so.type === 'bar' ? (so.direction === 'vertical' ? 'column' : 'bar') : so.type === 'area' ? 'area' : so.type === 'column' ? 'column' : 'line';
  const wrap = document.createElement('span');
  wrap.className = 'agc-spark-cell';
  const svgEl = createSparkline(vals, {
    type, width: so.width ?? 96, height: so.height ?? 22, stroke: so.stroke, fill: so.fill, strokeWidth: so.strokeWidth,
    marker: so.marker ? { enabled: so.marker.enabled, size: so.marker.size, fill: so.marker.fill } : undefined,
    area: type === 'area', trendColors: !(so.stroke || so.fill),
  });
  wrap.append(svgEl);
  wrap.title = svgEl.getAttribute('aria-label') ?? '';
  return wrap;
}
