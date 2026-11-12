import type { ChartType } from './chart.js';

const NS = 'http://www.w3.org/2000/svg';

type Shape = [tag: 'rect' | 'path' | 'circle' | 'polygon' | 'line', attrs: Record<string, string | number>, tone?: 1 | 2 | 3];

const r = (x: number, y: number, w: number, h: number, tone: 1 | 2 | 3 = 1): Shape => ['rect', { x, y, width: w, height: h, rx: 0.6 }, tone];
const p = (d: string, tone: 1 | 2 | 3 = 1, fill = true): Shape => ['path', fill ? { d } : { d, fill: 'none', 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, tone];
const c = (cx: number, cy: number, rad: number, tone: 1 | 2 | 3 = 1): Shape => ['circle', { cx, cy, r: rad }, tone];

/** Tiny glyphs for the chart gallery (24×24, currentColor + accent tones). */
const ICONS: Record<ChartType, Shape[]> = {
  column: [r(3, 11, 4, 10), r(10, 5, 4, 16, 2), r(17, 8, 4, 13)],
  stackedColumn: [r(3, 13, 4, 8), r(3, 8, 4, 5, 2), r(10, 10, 4, 11), r(10, 4, 4, 6, 2), r(17, 14, 4, 7), r(17, 9, 4, 5, 2)],
  normalizedColumn: [r(3, 11, 4, 10), r(3, 3, 4, 8, 2), r(10, 8, 4, 13), r(10, 3, 4, 5, 2), r(17, 13, 4, 8), r(17, 3, 4, 10, 2)],
  bar: [r(3, 3, 12, 4), r(3, 10, 18, 4, 2), r(3, 17, 8, 4)],
  stackedBar: [r(3, 3, 8, 4), r(11, 3, 5, 4, 2), r(3, 10, 11, 4), r(14, 10, 6, 4, 2), r(3, 17, 6, 4), r(9, 17, 4, 4, 2)],
  normalizedBar: [r(3, 3, 10, 4), r(13, 3, 8, 4, 2), r(3, 10, 6, 4), r(9, 10, 12, 4, 2), r(3, 17, 13, 4), r(16, 17, 5, 4, 2)],
  pie: [p('M12 12V3a9 9 0 1 1-8.5 6z'), p('M12 12 3.5 9A9 9 0 0 1 12 3z', 2)],
  donut: [p('M12 3a9 9 0 1 1-8.5 6l4.2 1.4A4.5 4.5 0 1 0 12 7.5z'), p('M3.5 9A9 9 0 0 1 12 3v4.5a4.5 4.5 0 0 0-4.3 2.9z', 2)],
  nightingale: [p('M12 12V2a10 10 0 0 1 8 4z'), p('M12 12l8-6a10 10 0 0 1 0 8z', 2), p('M12 12l5 4a6 6 0 0 1-5 2z'), p('M12 12v6a6 6 0 0 1-6-6z', 2), p('M12 12H4a8 8 0 0 1 8-8z', 3)],
  line: [p('M3 18l5-6 4 3 4-7 5 4', 1, false)],
  area: [p('M3 21V15l5-6 4 3 4-6 5 4v11z', 2), p('M3 15l5-6 4 3 4-6 5 4', 1, false)],
  stackedArea: [p('M3 21v-5l6-3 6 2 6-4v10z'), p('M3 16l6-3 6 2 6-4V7l-6 3-6-3-6 4z', 2)],
  normalizedArea: [p('M3 21v-8l6 2 6-4 6 3v7z'), p('M3 13l6 2 6-4 6 3V3H3z', 2)],
  scatter: [c(6, 16, 1.8), c(9, 11, 1.8, 2), c(13, 14, 1.8), c(15, 7, 1.8, 2), c(19, 9, 1.8), c(18, 15, 1.8, 2)],
  bubble: [c(7, 15, 3.5), c(15, 9, 4.5, 2), c(18, 17, 2.2)],
  radar: [['polygon', { points: '12,3 21,10 17.5,20 6.5,20 3,10', fill: 'none', 'stroke-width': 1.2 }, 3], p('M12 6l6 5-2 6H8l-2-6z', 1, false)],
  radarArea: [['polygon', { points: '12,3 21,10 17.5,20 6.5,20 3,10', fill: 'none', 'stroke-width': 1.2 }, 3], p('M12 6l6 5-2 6H8l-2-6z', 2)],
  radialBar: [p('M12 3a9 9 0 1 1-9 9', 1, false), p('M12 7a5 5 0 1 1-5 5', 2, false)],
  histogram: [r(2, 15, 4, 6), r(6, 9, 4, 12, 2), r(10, 4, 4, 17), r(14, 8, 4, 13, 2), r(18, 14, 4, 7)],
  boxPlot: [['line', { x1: 7, y1: 3, x2: 7, y2: 21, 'stroke-width': 1.4 }, 3], r(4, 7, 6, 9), ['line', { x1: 17, y1: 5, x2: 17, y2: 19, 'stroke-width': 1.4 }, 3], r(14, 9, 6, 6, 2)],
  rangeBar: [r(5, 3, 10, 4), r(9, 10, 12, 4, 2), r(3, 17, 9, 4)],
  treemap: [r(3, 3, 10, 11), r(14, 3, 7, 6, 2), r(14, 10, 7, 4), r(3, 15, 6, 6, 2), r(10, 15, 11, 6)],
  sunburst: [p('M12 7a5 5 0 1 1-5 5h-4a9 9 0 1 0 9-9z', 2), p('M12 12V7a5 5 0 0 0-5 5z')],
  sankey: [r(2, 3, 3, 8), r(2, 13, 3, 8, 2), r(19, 3, 3, 11, 3), r(19, 16, 3, 5), p('M5 4c7 0 7 0 14 0v6c-7 0-7 0-14 0z', 1), p('M5 14c7 0 7-3 14-3v3c-7 0-7 4-14 4z', 2)],
  heatmap: [r(3, 3, 5, 5), r(9.5, 3, 5, 5, 2), r(16, 3, 5, 5, 3), r(3, 9.5, 5, 5, 2), r(9.5, 9.5, 5, 5, 3), r(16, 9.5, 5, 5), r(3, 16, 5, 5, 3), r(9.5, 16, 5, 5), r(16, 16, 5, 5, 2)],
  waterfall: [r(3, 8, 4, 13), r(8, 4, 4, 4, 2), r(13, 4, 4, 7, 3), r(18, 11, 4, 10)],
  gauge: [p('M3 17a9 9 0 0 1 18 0', 3, false), p('M3 17a9 9 0 0 1 12-8.5', 1, false), p('M12 17l4-6', 2, false)],
  funnel: [r(3, 3, 18, 4), r(6, 10, 12, 4, 2), r(9, 17, 6, 4)],
  pyramid: [p('M12 3l3 6H9z', 2), p('M8.5 10h7l3 5h-13z'), p('M5 16h14l2.5 5h-19z', 2)],
  combo: [r(3, 12, 4, 9), r(10, 8, 4, 13), r(17, 14, 4, 7), p('M3 9l7-4 7 5 4-2', 2, false)],
};

export function chartTypeIcon(type: ChartType): SVGSVGElement {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '28');
  s.setAttribute('height', '28');
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', 'agc-type-icon');
  for (const [tag, attrs, tone = 1] of ICONS[type] ?? ICONS.column) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    const hasFill = attrs.fill === 'none';
    e.setAttribute('class', `agc-ti-${tone} ${hasFill || tag === 'line' ? 'agc-ti-stroke' : 'agc-ti-fill'}`);
    s.append(e);
  }
  return s;
}
