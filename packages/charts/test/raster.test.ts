import { describe, it, expect, vi, afterEach } from 'vitest';
import { rasterizeSvg } from '../src/raster';

const NS = 'http://www.w3.org/2000/svg';
function el(tag: string, attrs: Record<string, string | number>, parent?: Element): Element {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}

class FakePath {
  ops: string[] = [];
  constructor(public d?: string) {}
  moveTo() { this.ops.push('M'); }
  lineTo() { this.ops.push('L'); }
  rect() { this.ops.push('R'); }
  arc() { this.ops.push('A'); }
  ellipse() { this.ops.push('E'); }
  closePath() { this.ops.push('Z'); }
}

afterEach(() => vi.unstubAllGlobals());

describe('synchronous chart rasterising', () => {
  it('draws rects, paths, lines and text with their colours and transforms', () => {
    const calls: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => calls.push(`${k}(${a.map((x) => (x instanceof FakePath ? `path:${x.d ?? x.ops.join('')}` : typeof x === 'number' ? Math.round(x) : String(x))).join(',')})`)),
      set: (t, k: string, v) => {
        t[k] = v;
        if (['fillStyle', 'strokeStyle', 'font', 'textAlign'].includes(k)) calls.push(`${k}=${v}`);
        return true;
      },
    });
    vi.stubGlobal('Path2D', FakePath);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    const svg = el('svg', { viewBox: '0 0 100 50' }) as SVGSVGElement;
    document.body.append(svg);
    const g = el('g', { transform: 'translate(10,5)' }, svg);
    el('rect', { x: 0, y: 0, width: 20, height: 10, fill: '#ff0000', rx: 2 }, g);
    el('path', { d: 'M0 0L5 5', fill: 'none', stroke: '#00ff00' }, g);
    el('line', { x1: 0, y1: 0, x2: 10, y2: 0, stroke: '#0000ff' }, g);
    const t = el('text', { x: 4, y: 8, 'text-anchor': 'middle', fill: '#111111' }, g);
    t.textContent = 'Q1';
    const canvas = rasterizeSvg(svg, 100, 50, 2, '#ffffff');
    expect(canvas).not.toBeNull();
    expect(canvas!.width).toBe(200);
    const log = calls.join(' ');
    expect(log).toContain('scale(2,2)');
    expect(log).toContain('fillRect(0,0,100,50)');
    expect(log).toContain('translate(10,5)');
    expect(log).toMatch(/fillStyle=#ff0000 fill\(path:M/);
    expect(log).toMatch(/strokeStyle=#00ff00 .*stroke\(path:M0 0L5 5\)/);
    expect(log).toMatch(/strokeStyle=#0000ff .*stroke\(path:ML\)/);
    expect(log).toContain('textAlign=center');
    expect(log).toContain('fillText(Q1,4,8)');
    svg.remove();
  });

  it('returns null where there is no 2D canvas', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const svg = el('svg', {}) as SVGSVGElement;
    expect(rasterizeSvg(svg, 10, 10)).toBeNull();
  });
});
