/**
 * Draws a chart's SVG straight onto a canvas, synchronously, so a PNG or JPEG of a chart is ready the
 * moment it is asked for (no image loading, no waiting). Covers what charts draw: groups with
 * transforms, rect (rounded), circle, line, path, polygon / polyline and text (with tspans), with the
 * computed fill, stroke, dashes, opacity and fonts.
 */

type Ctx = CanvasRenderingContext2D;

function applyTransform(ctx: Ctx, t: string | null): void {
  if (!t) return;
  const re = /(translate|rotate|scale|matrix|skewX|skewY)\s*\(([^)]*)\)/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const a = m[2].split(/[\s,]+/).filter(Boolean).map(Number);
    switch (m[1]) {
      case 'translate': ctx.translate(a[0] ?? 0, a[1] ?? 0); break;
      case 'scale': ctx.scale(a[0] ?? 1, a[1] ?? a[0] ?? 1); break;
      case 'rotate': {
        const r = ((a[0] ?? 0) * Math.PI) / 180;
        if (a.length >= 3) {
          ctx.translate(a[1], a[2]);
          ctx.rotate(r);
          ctx.translate(-a[1], -a[2]);
        } else ctx.rotate(r);
        break;
      }
      case 'matrix': ctx.transform(a[0], a[1], a[2], a[3], a[4], a[5]); break;
      case 'skewX': ctx.transform(1, 0, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 1, 0, 0); break;
      case 'skewY': ctx.transform(1, Math.tan(((a[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0); break;
    }
  }
}

const n = (el: Element, a: string, d = 0) => {
  const v = parseFloat(el.getAttribute(a) ?? '');
  return Number.isFinite(v) ? v : d;
};

function paint(ctx: Ctx, el: Element, cs: CSSStyleDeclaration, shape: Path2D | null, draw?: (mode: 'fill' | 'stroke') => void, opts: { alpha?: number; noFill?: boolean } = {}): void {
  const fill = opts.noFill ? 'none' : cs.getPropertyValue('fill') || el.getAttribute('fill') || '#000';
  const groupAlpha = opts.alpha ?? 1;
  const stroke = cs.getPropertyValue('stroke') || el.getAttribute('stroke') || 'none';
  const op = parseFloat(cs.getPropertyValue('opacity') || '1');
  const fop = parseFloat(cs.getPropertyValue('fill-opacity') || el.getAttribute('fill-opacity') || '1');
  const sop = parseFloat(cs.getPropertyValue('stroke-opacity') || el.getAttribute('stroke-opacity') || '1');
  const rule = (cs.getPropertyValue('fill-rule') || el.getAttribute('fill-rule') || 'nonzero') as CanvasFillRule;
  if (fill && fill !== 'none' && !fill.startsWith('url(')) {
    ctx.globalAlpha = groupAlpha * (Number.isFinite(op) ? op : 1) * (Number.isFinite(fop) ? fop : 1);
    ctx.fillStyle = fill;
    if (shape) ctx.fill(shape, rule);
    else draw?.('fill');
  }
  if (stroke && stroke !== 'none' && !stroke.startsWith('url(')) {
    const w = parseFloat(cs.getPropertyValue('stroke-width') || el.getAttribute('stroke-width') || '1');
    if (w > 0) {
      ctx.globalAlpha = groupAlpha * (Number.isFinite(op) ? op : 1) * (Number.isFinite(sop) ? sop : 1);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w;
      const dash = (cs.getPropertyValue('stroke-dasharray') || el.getAttribute('stroke-dasharray') || '').trim();
      ctx.setLineDash(dash && dash !== 'none' ? dash.split(/[\s,]+/).map(parseFloat).filter((x) => Number.isFinite(x)) : []);
      ctx.lineCap = (cs.getPropertyValue('stroke-linecap') || 'butt') as CanvasLineCap;
      ctx.lineJoin = (cs.getPropertyValue('stroke-linejoin') || 'miter') as CanvasLineJoin;
      if (shape) ctx.stroke(shape);
      else draw?.('stroke');
    }
  }
  ctx.globalAlpha = 1;
}

function roundRect(x: number, y: number, w: number, h: number, rx: number, ry: number): Path2D {
  const p = new Path2D();
  rx = Math.min(rx, w / 2);
  ry = Math.min(ry, h / 2);
  if (!rx && !ry) {
    p.rect(x, y, w, h);
    return p;
  }
  p.moveTo(x + rx, y);
  p.lineTo(x + w - rx, y);
  p.ellipse(x + w - rx, y + ry, rx, ry, 0, -Math.PI / 2, 0);
  p.lineTo(x + w, y + h - ry);
  p.ellipse(x + w - rx, y + h - ry, rx, ry, 0, 0, Math.PI / 2);
  p.lineTo(x + rx, y + h);
  p.ellipse(x + rx, y + h - ry, rx, ry, 0, Math.PI / 2, Math.PI);
  p.lineTo(x, y + ry);
  p.ellipse(x + rx, y + ry, rx, ry, 0, Math.PI, (3 * Math.PI) / 2);
  p.closePath();
  return p;
}

function points(el: Element, close: boolean): Path2D {
  const nums = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
  const p = new Path2D();
  for (let i = 0; i + 1 < nums.length; i += 2) {
    if (i === 0) p.moveTo(nums[i], nums[i + 1]);
    else p.lineTo(nums[i], nums[i + 1]);
  }
  if (close) p.closePath();
  return p;
}

function drawText(ctx: Ctx, el: Element, cs: CSSStyleDeclaration, alpha: number): void {
  const size = cs.getPropertyValue('font-size') || '12px';
  const weight = cs.getPropertyValue('font-weight') || '400';
  const family = cs.getPropertyValue('font-family') || 'sans-serif';
  const style = cs.getPropertyValue('font-style') || 'normal';
  ctx.font = `${style} ${weight} ${size} ${family}`;
  const anchor = el.getAttribute('text-anchor') || cs.getPropertyValue('text-anchor') || 'start';
  ctx.textAlign = anchor === 'middle' ? 'center' : anchor === 'end' ? 'right' : 'left';
  const base = el.getAttribute('dominant-baseline') || cs.getPropertyValue('dominant-baseline');
  ctx.textBaseline = base === 'middle' || base === 'central' ? 'middle' : base === 'hanging' ? 'hanging' : 'alphabetic';
  let x = n(el, 'x');
  let y = n(el, 'y');
  // the text's own characters, then each tspan on its own position
  const own = [...el.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent ?? '').join('');
  const runs: Array<{ s: string; x: number; y: number; el: Element }> = [];
  if (own.trim()) runs.push({ s: own, x, y, el });
  for (const t of el.querySelectorAll('tspan')) {
    if (t.hasAttribute('x')) x = n(t, 'x');
    if (t.hasAttribute('y')) y = n(t, 'y');
    x += n(t, 'dx');
    y += n(t, 'dy');
    runs.push({ s: t.textContent ?? '', x, y, el: t });
  }
  for (const r of runs) {
    const rcs = r.el === el ? cs : getComputedStyle(r.el);
    if (r.el !== el) ctx.font = `${rcs.getPropertyValue('font-style') || style} ${rcs.getPropertyValue('font-weight') || weight} ${rcs.getPropertyValue('font-size') || size} ${rcs.getPropertyValue('font-family') || family}`;
    paint(ctx, r.el, rcs, null, (mode) => (mode === 'fill' ? ctx.fillText(r.s, r.x, r.y) : ctx.strokeText(r.s, r.x, r.y)), { alpha });
  }
}

function drawNode(ctx: Ctx, el: Element, alpha = 1): void {
  const tag = el.localName;
  if (tag === 'title' || tag === 'desc' || tag === 'defs' || tag === 'style' || tag === 'tspan') return;
  const cs = getComputedStyle(el);
  if (cs.getPropertyValue('display') === 'none' || cs.getPropertyValue('visibility') === 'hidden') return;
  ctx.save();
  applyTransform(ctx, el.getAttribute('transform'));
  switch (tag) {
    case 'svg':
    case 'g': {
      // group opacity is multiplied into each child (close enough for chart marks, which rarely overlap)
      const op = parseFloat(cs.getPropertyValue('opacity') || '1');
      for (const c of el.children) drawNode(ctx, c, alpha * (Number.isFinite(op) ? op : 1));
      break;
    }
    case 'rect': {
      const w = n(el, 'width');
      const h = n(el, 'height');
      if (w > 0 && h > 0) {
        const rx = el.hasAttribute('rx') ? n(el, 'rx') : n(el, 'ry');
        const ry = el.hasAttribute('ry') ? n(el, 'ry') : rx;
        paint(ctx, el, cs, roundRect(n(el, 'x'), n(el, 'y'), w, h, rx, ry), undefined, { alpha });
      }
      break;
    }
    case 'circle': {
      const p = new Path2D();
      p.arc(n(el, 'cx'), n(el, 'cy'), n(el, 'r'), 0, Math.PI * 2);
      paint(ctx, el, cs, p, undefined, { alpha });
      break;
    }
    case 'ellipse': {
      const p = new Path2D();
      p.ellipse(n(el, 'cx'), n(el, 'cy'), n(el, 'rx'), n(el, 'ry'), 0, 0, Math.PI * 2);
      paint(ctx, el, cs, p, undefined, { alpha });
      break;
    }
    case 'line': {
      const p = new Path2D();
      p.moveTo(n(el, 'x1'), n(el, 'y1'));
      p.lineTo(n(el, 'x2'), n(el, 'y2'));
      paint(ctx, el, cs, p, undefined, { alpha, noFill: true });
      break;
    }
    case 'path': {
      const d = el.getAttribute('d');
      if (d) paint(ctx, el, cs, new Path2D(d), undefined, { alpha });
      break;
    }
    case 'polygon':
      paint(ctx, el, cs, points(el, true), undefined, { alpha });
      break;
    case 'polyline':
      paint(ctx, el, cs, points(el, false), undefined, { alpha });
      break;
    case 'text':
      drawText(ctx, el, cs, alpha);
      break;
  }
  ctx.restore();
}

/**
 * Draw an SVG element onto a new canvas: width × height in SVG units, times `scale`, on `background`.
 * Returns null where there is no 2D canvas (server-side rendering, some test environments).
 */
export function rasterizeSvg(svgEl: SVGSVGElement, width: number, height: number, scale = 1, background?: string): HTMLCanvasElement | null {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  let ctx: Ctx | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx || typeof Path2D === 'undefined') return null;
  ctx.scale(scale, scale);
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  for (const c of svgEl.children) drawNode(ctx, c);
  return canvas;
}
