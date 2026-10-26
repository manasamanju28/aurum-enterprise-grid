import { toNumber } from './transform.js';

const NS = 'http://www.w3.org/2000/svg';

export interface SparklineOptions {
  width?: number;
  height?: number;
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
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x = (i: number) => 1 + (i / (vals.length - 1)) * (w - 4);
  const y = (v: number) => (hi === lo ? h / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (h - 4));
  const first = vals[0];
  const last = vals[vals.length - 1];
  const up = last >= first;
  const color = o.trendColors === false ? 'var(--agr-accent)' : up ? 'var(--agr-success)' : 'var(--agr-danger)';
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  if (o.area !== false) {
    const a = document.createElementNS(NS, 'path');
    a.setAttribute('d', `${d}L${x(vals.length - 1)},${h}L${x(0)},${h}Z`);
    a.setAttribute('class', 'agc-spark-area');
    a.style.fill = color;
    svgEl.append(a);
  }
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  p.setAttribute('class', 'agc-spark-line');
  p.style.stroke = color;
  const c = document.createElementNS(NS, 'circle');
  c.setAttribute('cx', String(x(vals.length - 1)));
  c.setAttribute('cy', String(y(last)));
  c.setAttribute('r', '2.2');
  c.style.fill = color;
  svgEl.append(p, c);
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
