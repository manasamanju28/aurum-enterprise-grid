import {
  type Datum, toNumber, niceTicks, compactNumber, histogramBins, stack, waterfall, treemap, aggregateBy,
} from './transform.js';

export * from './transform.js';

export type ChartType =
  | 'column' | 'bar' | 'stackedColumn' | 'stackedBar' | 'line' | 'area' | 'pie' | 'donut' | 'scatter' | 'bubble'
  | 'histogram' | 'heatmap' | 'waterfall' | 'funnel' | 'gauge' | 'radar' | 'treemap' | 'combo';

export const CHART_TYPES: Array<{ value: ChartType; label: string }> = [
  { value: 'column', label: 'Column' }, { value: 'bar', label: 'Bar' },
  { value: 'stackedColumn', label: 'Stacked column' }, { value: 'stackedBar', label: 'Stacked bar' },
  { value: 'line', label: 'Line' }, { value: 'area', label: 'Area' }, { value: 'combo', label: 'Combo (column + line)' },
  { value: 'pie', label: 'Pie' }, { value: 'donut', label: 'Donut' },
  { value: 'scatter', label: 'Scatter' }, { value: 'bubble', label: 'Bubble' }, { value: 'histogram', label: 'Histogram' },
  { value: 'heatmap', label: 'Heatmap' }, { value: 'waterfall', label: 'Waterfall' }, { value: 'funnel', label: 'Funnel' },
  { value: 'gauge', label: 'Gauge' }, { value: 'radar', label: 'Radar' }, { value: 'treemap', label: 'Treemap' },
];

export interface SeriesDef {
  key: string;
  name?: string;
  /** CSS colour; defaults to the theme palette (--agc-1..8). */
  color?: string;
}

export interface PointEvent {
  category: string;
  seriesKey: string;
  value: number;
  datum: Datum | null;
}

export interface ChartOptions {
  type: ChartType;
  data: Datum[];
  categoryKey: string;
  series: SeriesDef[];
  title?: string;
  subtitle?: string;
  height?: number;
  width?: number;
  legend?: boolean;
  valueFormat?: (v: number) => string;
  onPointClick?: (p: PointEvent) => void;
  /** Highlight one category (others are dimmed) — used for cross-filter feedback. */
  selectedCategory?: string | null;
  xKey?: string;
  yKey?: string;
  sizeKey?: string;
  bins?: number;
  max?: number;
  ariaLabel?: string;
  emptyText?: string;
}

const NS = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number | undefined> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined) el.setAttribute(k, String(v));
  parent?.append(el);
  return el;
}

function div(cls: string, text?: string): HTMLDivElement {
  const d = document.createElement('div');
  d.className = cls;
  if (text != null) d.textContent = text;
  return d;
}

export const paletteVar = (i: number) => `var(--agc-${(i % 8) + 1})`;

export class Chart {
  readonly root: HTMLDivElement;
  private svgEl: SVGSVGElement;
  private legendEl: HTMLDivElement;
  private tooltip: HTMLDivElement;
  private titleEl: HTMLDivElement;
  private tableEl: HTMLTableElement;
  private emptyEl: HTMLDivElement;
  private hidden = new Set<string>();
  private ro: ResizeObserver | null = null;
  private lastWidth = 0;
  private destroyed = false;
  options: ChartOptions;

  constructor(private container: HTMLElement, options: ChartOptions) {
    this.options = { ...options };
    this.root = div('agc-root');
    this.root.setAttribute('role', 'figure');
    this.titleEl = div('agc-title');
    this.svgEl = svg('svg', { class: 'agc-svg', role: 'img' });
    this.legendEl = div('agc-legend');
    this.tooltip = div('agc-tooltip');
    this.tooltip.setAttribute('role', 'tooltip');
    this.tooltip.hidden = true;
    this.emptyEl = div('agc-empty');
    this.tableEl = document.createElement('table');
    this.tableEl.className = 'agc-sr-only';
    this.root.append(this.titleEl, this.svgEl, this.emptyEl, this.legendEl, this.tooltip, this.tableEl);
    container.append(this.root);
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => {
        const w = this.root.clientWidth;
        if (w && Math.abs(w - this.lastWidth) > 2) this.render();
      });
      this.ro.observe(this.root);
    }
    this.render();
  }

  update(patch: Partial<ChartOptions>): void {
    Object.assign(this.options, patch);
    if (patch.series) for (const k of [...this.hidden]) if (!patch.series.some((s) => s.key === k)) this.hidden.delete(k);
    this.render();
  }

  setType(type: ChartType): void {
    this.update({ type });
  }

  getSvg(): SVGSVGElement {
    return this.svgEl;
  }

  /** Serialise the current chart as a standalone SVG string (computed colours inlined). */
  toSvgString(): string {
    const clone = this.svgEl.cloneNode(true) as SVGSVGElement;
    const cs = getComputedStyle(this.root);
    clone.setAttribute('xmlns', NS);
    clone.querySelectorAll<SVGElement>('[style]').forEach((el) => {
      const s = el.getAttribute('style') ?? '';
      el.setAttribute('style', s.replace(/var\((--[\w-]+)\)/g, (_, name) => cs.getPropertyValue(name).trim() || '#888'));
    });
    clone.querySelectorAll<SVGElement>('.agc-text, .agc-axis-text').forEach((el) => el.setAttribute('fill', cs.getPropertyValue('--agr-fg').trim() || '#222'));
    return new XMLSerializer().serializeToString(clone);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ro?.disconnect();
    this.root.remove();
  }

  private fmt = (v: number) => (this.options.valueFormat ? this.options.valueFormat(v) : compactNumber(v));

  private visibleSeries(): SeriesDef[] {
    return this.options.series.filter((s) => !this.hidden.has(s.key));
  }

  private color(s: SeriesDef): string {
    return s.color ?? paletteVar(this.options.series.indexOf(s));
  }

  private render(): void {
    if (this.destroyed) return;
    const o = this.options;
    const width = o.width ?? (this.root.clientWidth || this.container.clientWidth || 600);
    this.lastWidth = width;
    const height = o.height ?? 300;
    this.titleEl.textContent = o.title ?? '';
    this.titleEl.hidden = !o.title;
    this.root.setAttribute('aria-label', o.ariaLabel ?? o.title ?? 'Chart');
    this.svgEl.replaceChildren();
    this.svgEl.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.svgEl.setAttribute('width', String(width));
    this.svgEl.setAttribute('height', String(height));
    this.svgEl.setAttribute('aria-label', this.summary());
    this.tooltip.hidden = true;
    const hasData = o.data.length > 0 && o.series.length > 0;
    this.emptyEl.textContent = hasData ? '' : o.emptyText ?? 'No data to display';
    this.emptyEl.hidden = hasData;
    this.svgEl.style.display = hasData ? '' : 'none';
    this.renderLegend();
    this.renderTable();
    if (!hasData) return;
    const box = { w: width, h: height };
    switch (o.type) {
      case 'pie':
      case 'donut':
        return this.renderPie(box, o.type === 'donut');
      case 'funnel':
        return this.renderFunnel(box);
      case 'treemap':
        return this.renderTreemap(box);
      case 'heatmap':
        return this.renderHeatmap(box);
      case 'gauge':
        return this.renderGauge(box);
      case 'radar':
        return this.renderRadar(box);
      case 'scatter':
      case 'bubble':
        return this.renderScatter(box, o.type === 'bubble');
      default:
        return this.renderCartesian(box);
    }
  }

  private summary(): string {
    const o = this.options;
    const label = CHART_TYPES.find((t) => t.value === o.type)?.label ?? o.type;
    return `${o.title ?? 'Chart'}: ${label} chart with ${o.data.length} categories and ${o.series.length} series`;
  }

  private renderLegend(): void {
    const o = this.options;
    const show = o.legend !== false && !['gauge', 'histogram', 'waterfall', 'treemap', 'funnel', 'scatter', 'bubble'].includes(o.type);
    this.legendEl.replaceChildren();
    this.legendEl.hidden = !show;
    if (!show) return;
    const items = o.type === 'pie' || o.type === 'donut'
      ? o.data.map((d, i) => ({ key: String(d[o.categoryKey]), name: String(d[o.categoryKey]), color: paletteVar(i), toggle: false }))
      : o.series.map((s) => ({ key: s.key, name: s.name ?? s.key, color: this.color(s), toggle: o.series.length > 1 }));
    for (const it of items) {
      const b = document.createElement(it.toggle ? 'button' : 'span');
      b.className = 'agc-legend-item';
      if (it.toggle) {
        (b as HTMLButtonElement).type = 'button';
        b.setAttribute('aria-pressed', String(!this.hidden.has(it.key)));
        b.title = `Show or hide ${it.name}`;
        b.addEventListener('click', () => {
          if (this.hidden.has(it.key)) this.hidden.delete(it.key);
          else if (this.visibleSeries().length > 1) this.hidden.add(it.key);
          this.render();
        });
      }
      const sw = document.createElement('span');
      sw.className = 'agc-swatch';
      sw.style.background = it.color;
      const t = document.createElement('span');
      t.textContent = it.name;
      b.append(sw, t);
      if (this.hidden.has(it.key)) b.classList.add('agc-legend-off');
      this.legendEl.append(b);
    }
  }

  private renderTable(): void {
    const o = this.options;
    this.tableEl.replaceChildren();
    const cap = document.createElement('caption');
    cap.textContent = o.title ?? 'Chart data';
    const head = document.createElement('tr');
    for (const name of [o.categoryKey, ...o.series.map((s) => s.name ?? s.key)]) {
      const th = document.createElement('th');
      th.textContent = name;
      head.append(th);
    }
    const tb = document.createElement('tbody');
    for (const d of o.data.slice(0, 200)) {
      const tr = document.createElement('tr');
      for (const v of [d[o.categoryKey], ...o.series.map((s) => d[s.key])]) {
        const td = document.createElement('td');
        td.textContent = typeof v === 'number' ? this.fmt(v) : String(v ?? '');
        tr.append(td);
      }
      tb.append(tr);
    }
    this.tableEl.append(cap, head, tb);
  }

  /* ---------- interaction ---------- */

  private bindMark(el: SVGElement, p: PointEvent, label: string): void {
    const o = this.options;
    el.classList.add('agc-mark');
    if (o.selectedCategory != null && o.selectedCategory !== p.category) el.classList.add('agc-dim');
    if (o.selectedCategory != null && o.selectedCategory === p.category) el.classList.add('agc-selected');
    const show = (x: number, y: number) => {
      this.tooltip.textContent = label;
      this.tooltip.hidden = false;
      const rb = this.root.getBoundingClientRect();
      const tw = this.tooltip.offsetWidth || 120;
      this.tooltip.style.left = `${Math.min(Math.max(4, x - rb.left + 12), rb.width - tw - 4)}px`;
      this.tooltip.style.top = `${Math.max(4, y - rb.top - 36)}px`;
    };
    el.addEventListener('mousemove', (e) => show((e as MouseEvent).clientX, (e as MouseEvent).clientY));
    el.addEventListener('mouseleave', () => (this.tooltip.hidden = true));
    if (o.onPointClick) {
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', label);
      el.style.cursor = 'pointer';
      el.addEventListener('click', () => o.onPointClick?.(p));
      el.addEventListener('keydown', (e) => {
        const k = (e as KeyboardEvent).key;
        if (k === 'Enter' || k === ' ') {
          e.preventDefault();
          o.onPointClick?.(p);
        }
      });
      el.addEventListener('focus', () => {
        const r = el.getBoundingClientRect();
        show(r.left + r.width / 2, r.top);
      });
      el.addEventListener('blur', () => (this.tooltip.hidden = true));
    } else {
      const t = svg('title', {}, el);
      t.textContent = label;
    }
  }

  private text(parent: Element, x: number, y: number, s: string, attrs: Record<string, string | number> = {}): SVGTextElement {
    const t = svg('text', { x, y, class: 'agc-text', ...attrs }, parent);
    t.textContent = s;
    return t;
  }

  /* ---------- cartesian ---------- */

  private renderCartesian(box: { w: number; h: number }): void {
    const o = this.options;
    let categories = o.data.map((d) => String(d[o.categoryKey] ?? ''));
    let series = this.visibleSeries();
    let values = series.map((s) => o.data.map((d) => toNumber(d[s.key])));
    let type = o.type;
    let wf: ReturnType<typeof waterfall> | null = null;
    if (type === 'histogram') {
      const bins = histogramBins(o.data.map((d) => toNumber(d[series[0]?.key ?? ''])), o.bins ?? 10);
      categories = bins.map((b) => b.label);
      series = [{ key: 'count', name: 'Count', color: this.color(o.series[0]) }];
      values = [bins.map((b) => b.count)];
      type = 'column';
    }
    if (type === 'waterfall') {
      wf = waterfall(categories, values[0] ?? []);
      categories = wf.map((s) => s.label);
    }
    const horizontal = type === 'bar' || type === 'stackedBar';
    const stacked = type === 'stackedColumn' || type === 'stackedBar';
    const stacks = stacked ? stack(values) : null;
    let lo = 0;
    let hi = 0;
    if (wf) {
      for (const s of wf) {
        lo = Math.min(lo, s.start, s.end);
        hi = Math.max(hi, s.start, s.end);
      }
    } else if (stacks) {
      for (const s of stacks) for (const [a, b] of s) {
        lo = Math.min(lo, a);
        hi = Math.max(hi, b);
      }
    } else {
      const all = values.flat();
      lo = Math.min(...all);
      hi = Math.max(...all);
      if (type !== 'line') {
        lo = Math.min(0, lo);
        hi = Math.max(0, hi);
      }
    }
    const ticks = niceTicks(lo, hi, 5);
    const vMin = ticks[0];
    const vMax = ticks[ticks.length - 1];
    const tickLabels = ticks.map((t) => this.fmt(t));
    const maxCatLen = Math.max(...categories.map((c) => c.length), 1);
    const valLabelW = Math.max(...tickLabels.map((t) => t.length)) * 7 + 14;
    const m = { top: 14, right: 16, bottom: 30, left: horizontal ? Math.min(160, maxCatLen * 7 + 16) : valLabelW };
    const plotW = Math.max(20, box.w - m.left - m.right);
    const band0 = (horizontal ? box.h - m.top - m.bottom : plotW) / Math.max(1, categories.length);
    const rotate = !horizontal && maxCatLen * 6.5 > band0;
    if (rotate) m.bottom = Math.min(90, 18 + Math.min(maxCatLen, 16) * 5);
    if (horizontal) m.bottom = 26;
    const plotH = Math.max(20, box.h - m.top - m.bottom);
    const g = svg('g', { transform: `translate(${m.left},${m.top})` }, this.svgEl);
    const vScale = (v: number) => (horizontal ? ((v - vMin) / (vMax - vMin || 1)) * plotW : plotH - ((v - vMin) / (vMax - vMin || 1)) * plotH);
    const bandLen = (horizontal ? plotH : plotW) / Math.max(1, categories.length);
    const catPos = (i: number) => i * bandLen;

    // grid + value axis
    for (let i = 0; i < ticks.length; i++) {
      const p = vScale(ticks[i]);
      if (horizontal) {
        svg('line', { x1: p, x2: p, y1: 0, y2: plotH, class: ticks[i] === 0 ? 'agc-zero' : 'agc-grid' }, g);
        this.text(g, p, plotH + 16, tickLabels[i], { 'text-anchor': 'middle', class: 'agc-axis-text' });
      } else {
        svg('line', { x1: 0, x2: plotW, y1: p, y2: p, class: ticks[i] === 0 ? 'agc-zero' : 'agc-grid' }, g);
        this.text(g, -8, p + 4, tickLabels[i], { 'text-anchor': 'end', class: 'agc-axis-text' });
      }
    }
    // category axis
    const every = Math.max(1, Math.ceil(categories.length / Math.max(1, Math.floor((horizontal ? plotH : plotW) / (horizontal ? 15 : rotate ? 16 : 54)))));
    categories.forEach((c, i) => {
      if (i % every) return;
      const mid = catPos(i) + bandLen / 2;
      const label = c.length > 18 ? c.slice(0, 17) + '…' : c;
      if (horizontal) this.text(g, -8, mid + 4, label, { 'text-anchor': 'end', class: 'agc-axis-text' });
      else if (rotate) this.text(g, mid, plotH + 12, label, { 'text-anchor': 'end', class: 'agc-axis-text', transform: `rotate(-38 ${mid} ${plotH + 12})` });
      else this.text(g, mid, plotH + 18, label, { 'text-anchor': 'middle', class: 'agc-axis-text' });
    });

    const pad = Math.min(14, bandLen * 0.18);
    if (wf) {
      wf.forEach((s, i) => {
        const a = vScale(s.start);
        const b = vScale(s.end);
        const fill = s.kind === 'total' ? 'var(--agr-accent)' : s.kind === 'up' ? 'var(--agr-success)' : 'var(--agr-danger)';
        const r = svg('rect', { x: catPos(i) + pad, y: Math.min(a, b), width: Math.max(1, bandLen - pad * 2), height: Math.max(1, Math.abs(a - b)), rx: 2 }, g);
        r.style.fill = fill;
        this.bindMark(r, { category: s.label, seriesKey: o.series[0].key, value: s.value, datum: o.data[i] ?? null }, `${s.label}: ${s.value >= 0 && s.kind !== 'total' ? '+' : ''}${this.fmt(s.value)}`);
      });
      return;
    }
    const barSeries = type === 'combo' ? series.slice(0, 1) : ['line', 'area'].includes(type) ? [] : series;
    const lineSeries = type === 'combo' ? series.slice(1) : ['line', 'area'].includes(type) ? series : [];
    const nb = stacked ? 1 : Math.max(1, barSeries.length);
    const inner = Math.max(1, bandLen - pad * 2);
    const bw = inner / nb;
    barSeries.forEach((s, si) => {
      const idx = series.indexOf(s);
      categories.forEach((c, ci) => {
        const v = values[idx][ci];
        let a: number;
        let b: number;
        if (stacks) {
          a = vScale(stacks[idx][ci][0]);
          b = vScale(stacks[idx][ci][1]);
        } else {
          a = vScale(0 < vMin ? vMin : 0);
          b = vScale(v);
        }
        const off = catPos(ci) + pad + (stacked ? 0 : si * bw);
        const thickness = Math.max(1, (stacked ? inner : bw) - (nb > 1 && !stacked ? 2 : 0));
        const rect = horizontal
          ? svg('rect', { x: Math.min(a, b), y: off, width: Math.max(1, Math.abs(b - a)), height: thickness, rx: 2 }, g)
          : svg('rect', { x: off, y: Math.min(a, b), width: thickness, height: Math.max(1, Math.abs(a - b)), rx: 2 }, g);
        rect.style.fill = this.color(s);
        this.bindMark(rect, { category: c, seriesKey: s.key, value: v, datum: o.data[ci] ?? null }, `${c} · ${s.name ?? s.key}: ${this.fmt(v)}`);
      });
    });
    lineSeries.forEach((s) => {
      const idx = series.indexOf(s);
      const pts = categories.map((_, ci) => [catPos(ci) + bandLen / 2, vScale(values[idx][ci])] as [number, number]);
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
      if (type === 'area') {
        const base = vScale(Math.max(vMin, 0));
        const area = svg('path', { d: `${d}L${pts[pts.length - 1][0]},${base}L${pts[0][0]},${base}Z`, class: 'agc-area' }, g);
        area.style.fill = this.color(s);
      }
      const path = svg('path', { d, class: 'agc-line' }, g);
      path.style.stroke = this.color(s);
      pts.forEach((p, ci) => {
        const dot = svg('circle', { cx: p[0], cy: p[1], r: categories.length > 60 ? 2 : 3.5, class: 'agc-dot' }, g);
        dot.style.fill = this.color(s);
        this.bindMark(dot, { category: categories[ci], seriesKey: s.key, value: values[idx][ci], datum: o.data[ci] ?? null }, `${categories[ci]} · ${s.name ?? s.key}: ${this.fmt(values[idx][ci])}`);
      });
    });
  }

  /* ---------- pie / donut ---------- */

  private renderPie(box: { w: number; h: number }, donut: boolean): void {
    const o = this.options;
    const s = o.series[0];
    const vals = o.data.map((d) => Math.max(0, toNumber(d[s.key])));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = box.w / 2;
    const cy = box.h / 2;
    const r = Math.max(10, Math.min(box.w * 0.32, box.h / 2 - 18));
    const ir = donut ? r * 0.58 : 0;
    let a0 = -Math.PI / 2;
    const g = svg('g', {}, this.svgEl);
    o.data.forEach((d, i) => {
      const frac = vals[i] / total;
      const a1 = a0 + frac * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad: number, a: number) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
      const path = frac >= 0.9999
        ? `M${cx - r},${cy}a${r},${r} 0 1,0 ${r * 2},0a${r},${r} 0 1,0 ${-r * 2},0` + (ir ? `M${cx - ir},${cy}a${ir},${ir} 0 1,1 ${ir * 2},0a${ir},${ir} 0 1,1 ${-ir * 2},0` : '')
        : ir
          ? `M${p(r, a0)}A${r},${r} 0 ${large} 1 ${p(r, a1)}L${p(ir, a1)}A${ir},${ir} 0 ${large} 0 ${p(ir, a0)}Z`
          : `M${cx},${cy}L${p(r, a0)}A${r},${r} 0 ${large} 1 ${p(r, a1)}Z`;
      const el = svg('path', { d: path, class: 'agc-slice', 'fill-rule': 'evenodd' }, g);
      el.style.fill = paletteVar(i);
      const cat = String(d[o.categoryKey]);
      this.bindMark(el, { category: cat, seriesKey: s.key, value: vals[i], datum: d }, `${cat}: ${this.fmt(vals[i])} (${(frac * 100).toFixed(1)}%)`);
      if (frac > 0.06) {
        const mid = (a0 + a1) / 2;
        const lr = r + 14;
        const x = cx + lr * Math.cos(mid);
        this.text(g, x, cy + lr * Math.sin(mid) + 4, `${(frac * 100).toFixed(0)}%`, { 'text-anchor': x < cx - 2 ? 'end' : x > cx + 2 ? 'start' : 'middle', class: 'agc-axis-text' });
      }
      a0 = a1;
    });
    if (donut) {
      this.text(g, cx, cy - 2, this.fmt(total), { 'text-anchor': 'middle', class: 'agc-big' });
      this.text(g, cx, cy + 16, s.name ?? s.key, { 'text-anchor': 'middle', class: 'agc-axis-text' });
    }
  }

  private renderFunnel(box: { w: number; h: number }): void {
    const o = this.options;
    const s = o.series[0];
    const rows = o.data.map((d) => ({ d, c: String(d[o.categoryKey]), v: Math.max(0, toNumber(d[s.key])) })).sort((a, b) => b.v - a.v);
    const max = rows[0]?.v || 1;
    const rowH = Math.min(46, (box.h - 10) / rows.length);
    const g = svg('g', { transform: 'translate(0,5)' }, this.svgEl);
    rows.forEach((r, i) => {
      const w = Math.max(4, (r.v / max) * (box.w - 180));
      const x = (box.w - w) / 2;
      const rect = svg('rect', { x, y: i * rowH + 2, width: w, height: rowH - 4, rx: 3 }, g);
      rect.style.fill = paletteVar(i);
      this.bindMark(rect, { category: r.c, seriesKey: s.key, value: r.v, datum: r.d }, `${r.c}: ${this.fmt(r.v)} (${((r.v / max) * 100).toFixed(0)}% of top)`);
      this.text(g, x - 8, i * rowH + rowH / 2 + 4, r.c, { 'text-anchor': 'end', class: 'agc-axis-text' });
      this.text(g, x + w + 8, i * rowH + rowH / 2 + 4, this.fmt(r.v), { class: 'agc-axis-text' });
    });
  }

  private renderTreemap(box: { w: number; h: number }): void {
    const o = this.options;
    const s = o.series[0];
    const vals = o.data.map((d) => toNumber(d[s.key]));
    const rects = treemap(vals, { x: 2, y: 2, w: box.w - 4, h: box.h - 4 });
    const g = svg('g', {}, this.svgEl);
    rects.forEach((r, i) => {
      if (!r.w || !r.h) return;
      const el = svg('rect', { x: r.x + 1, y: r.y + 1, width: Math.max(0, r.w - 2), height: Math.max(0, r.h - 2), rx: 3 }, g);
      el.style.fill = paletteVar(i);
      const cat = String(o.data[i][o.categoryKey]);
      this.bindMark(el, { category: cat, seriesKey: s.key, value: vals[i], datum: o.data[i] }, `${cat}: ${this.fmt(vals[i])}`);
      if (r.w > 60 && r.h > 30) {
        this.text(g, r.x + 8, r.y + 18, cat.length * 7 > r.w - 12 ? cat.slice(0, Math.max(1, Math.floor((r.w - 16) / 7))) + '…' : cat, { class: 'agc-on-mark' });
        if (r.h > 44) this.text(g, r.x + 8, r.y + 34, this.fmt(vals[i]), { class: 'agc-on-mark agc-on-mark-sub' });
      }
    });
  }

  private renderHeatmap(box: { w: number; h: number }): void {
    const o = this.options;
    const series = this.visibleSeries();
    const cats = o.data.map((d) => String(d[o.categoryKey]));
    const vals = o.data.map((d) => series.map((s) => toNumber(d[s.key])));
    const flat = vals.flat();
    const lo = Math.min(...flat);
    const hi = Math.max(...flat);
    const m = { top: 26, left: Math.min(150, Math.max(...cats.map((c) => c.length)) * 7 + 14), right: 8, bottom: 6 };
    const cw = (box.w - m.left - m.right) / Math.max(1, series.length);
    const ch = (box.h - m.top - m.bottom) / Math.max(1, cats.length);
    const g = svg('g', { transform: `translate(${m.left},${m.top})` }, this.svgEl);
    series.forEach((s, si) => this.text(g, si * cw + cw / 2, -9, s.name ?? s.key, { 'text-anchor': 'middle', class: 'agc-axis-text' }));
    cats.forEach((c, ci) => {
      this.text(g, -8, ci * ch + ch / 2 + 4, c, { 'text-anchor': 'end', class: 'agc-axis-text' });
      series.forEach((s, si) => {
        const v = vals[ci][si];
        const t = hi === lo ? 0.6 : (v - lo) / (hi - lo);
        const rect = svg('rect', { x: si * cw + 1, y: ci * ch + 1, width: Math.max(0, cw - 2), height: Math.max(0, ch - 2), rx: 2 }, g);
        rect.style.fill = `color-mix(in srgb, var(--agr-accent) ${Math.round(12 + t * 88)}%, var(--agr-bg))`;
        this.bindMark(rect, { category: c, seriesKey: s.key, value: v, datum: o.data[ci] }, `${c} · ${s.name ?? s.key}: ${this.fmt(v)}`);
        if (cw > 44 && ch > 18) this.text(g, si * cw + cw / 2, ci * ch + ch / 2 + 4, this.fmt(v), { 'text-anchor': 'middle', class: t > 0.55 ? 'agc-on-accent' : 'agc-axis-text' });
      });
    });
  }

  private renderGauge(box: { w: number; h: number }): void {
    const o = this.options;
    const s = o.series[0];
    const v = toNumber(o.data[0]?.[s.key]);
    const max = o.max ?? niceTicks(0, Math.max(v, 1), 4).pop()!;
    const frac = Math.max(0, Math.min(1, v / (max || 1)));
    const cx = box.w / 2;
    const cy = box.h * 0.72;
    const r = Math.min(box.w / 2 - 20, box.h * 0.62);
    const arc = (f0: number, f1: number) => {
      const a0 = Math.PI * (1 + f0);
      const a1 = Math.PI * (1 + f1);
      return `M${cx + r * Math.cos(a0)},${cy + r * Math.sin(a0)}A${r},${r} 0 0 1 ${cx + r * Math.cos(a1)},${cy + r * Math.sin(a1)}`;
    };
    svg('path', { d: arc(0, 1), class: 'agc-gauge-track' }, this.svgEl);
    const val = svg('path', { d: arc(0, Math.max(0.001, frac)), class: 'agc-gauge-value' }, this.svgEl);
    val.style.stroke = this.color(s);
    this.bindMark(val, { category: String(o.data[0]?.[o.categoryKey] ?? ''), seriesKey: s.key, value: v, datum: o.data[0] ?? null }, `${s.name ?? s.key}: ${this.fmt(v)} of ${this.fmt(max)}`);
    this.text(this.svgEl, cx, cy - 8, this.fmt(v), { 'text-anchor': 'middle', class: 'agc-big' });
    this.text(this.svgEl, cx, cy + 14, `${(frac * 100).toFixed(0)}% of ${this.fmt(max)}`, { 'text-anchor': 'middle', class: 'agc-axis-text' });
    this.text(this.svgEl, cx - r, cy + 18, '0', { 'text-anchor': 'middle', class: 'agc-axis-text' });
    this.text(this.svgEl, cx + r, cy + 18, this.fmt(max), { 'text-anchor': 'middle', class: 'agc-axis-text' });
  }

  private renderRadar(box: { w: number; h: number }): void {
    const o = this.options;
    const series = this.visibleSeries();
    const cats = o.data.map((d) => String(d[o.categoryKey]));
    const max = niceTicks(0, Math.max(...o.data.flatMap((d) => series.map((s) => toNumber(d[s.key]))), 1), 4).pop()!;
    const cx = box.w / 2;
    const cy = box.h / 2;
    const r = Math.min(box.w, box.h) / 2 - 34;
    const n = Math.max(3, cats.length);
    const pt = (i: number, f: number) => [cx + r * f * Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n), cy + r * f * Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / n)];
    for (const f of [0.25, 0.5, 0.75, 1]) {
      svg('polygon', { points: cats.map((_, i) => pt(i, f).join(',')).join(' '), class: 'agc-grid agc-radar-ring' }, this.svgEl);
    }
    cats.forEach((c, i) => {
      const [x, y] = pt(i, 1);
      svg('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'agc-grid' }, this.svgEl);
      const [lx, ly] = pt(i, 1.12);
      this.text(this.svgEl, lx, ly + 4, c, { 'text-anchor': lx < cx - 4 ? 'end' : lx > cx + 4 ? 'start' : 'middle', class: 'agc-axis-text' });
    });
    series.forEach((s) => {
      const pts = o.data.map((d, i) => pt(i, toNumber(d[s.key]) / max));
      const poly = svg('polygon', { points: pts.map((p) => p.join(',')).join(' '), class: 'agc-radar-area' }, this.svgEl);
      poly.style.fill = this.color(s);
      poly.style.stroke = this.color(s);
      pts.forEach((p, i) => {
        const dot = svg('circle', { cx: p[0], cy: p[1], r: 3.5, class: 'agc-dot' }, this.svgEl);
        dot.style.fill = this.color(s);
        this.bindMark(dot, { category: cats[i], seriesKey: s.key, value: toNumber(o.data[i][s.key]), datum: o.data[i] }, `${cats[i]} · ${s.name ?? s.key}: ${this.fmt(toNumber(o.data[i][s.key]))}`);
      });
    });
  }

  private renderScatter(box: { w: number; h: number }, bubble: boolean): void {
    const o = this.options;
    const xKey = o.xKey ?? o.series[0]?.key;
    const yKey = o.yKey ?? o.series[1]?.key ?? o.series[0]?.key;
    const sKey = o.sizeKey ?? o.series[2]?.key;
    const xs = o.data.map((d) => toNumber(d[xKey]));
    const ys = o.data.map((d) => toNumber(d[yKey]));
    const ss = o.data.map((d) => (sKey ? Math.abs(toNumber(d[sKey])) : 1));
    const xt = niceTicks(Math.min(...xs), Math.max(...xs), 5);
    const yt = niceTicks(Math.min(...ys), Math.max(...ys), 5);
    const m = { top: 14, right: 18, bottom: 40, left: Math.max(...yt.map((t) => this.fmt(t).length)) * 7 + 16 };
    const pw = box.w - m.left - m.right;
    const ph = box.h - m.top - m.bottom;
    const g = svg('g', { transform: `translate(${m.left},${m.top})` }, this.svgEl);
    const sx = (v: number) => ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * pw;
    const sy = (v: number) => ph - ((v - yt[0]) / (yt[yt.length - 1] - yt[0] || 1)) * ph;
    for (const t of yt) {
      svg('line', { x1: 0, x2: pw, y1: sy(t), y2: sy(t), class: 'agc-grid' }, g);
      this.text(g, -8, sy(t) + 4, this.fmt(t), { 'text-anchor': 'end', class: 'agc-axis-text' });
    }
    for (const t of xt) {
      svg('line', { x1: sx(t), x2: sx(t), y1: 0, y2: ph, class: 'agc-grid' }, g);
      this.text(g, sx(t), ph + 16, this.fmt(t), { 'text-anchor': 'middle', class: 'agc-axis-text' });
    }
    const name = (k: string) => o.series.find((s) => s.key === k)?.name ?? k;
    this.text(g, pw / 2, ph + 34, name(xKey), { 'text-anchor': 'middle', class: 'agc-axis-title' });
    const smax = Math.max(...ss, 1);
    o.data.forEach((d, i) => {
      const r = bubble ? 4 + Math.sqrt(ss[i] / smax) * 18 : 4.5;
      const c = svg('circle', { cx: sx(xs[i]), cy: sy(ys[i]), r, class: 'agc-scatter-dot' }, g);
      c.style.fill = this.color(o.series[0]);
      const cat = String(d[o.categoryKey] ?? '');
      this.bindMark(c, { category: cat, seriesKey: yKey, value: ys[i], datum: d }, `${cat}: ${name(xKey)} ${this.fmt(xs[i])}, ${name(yKey)} ${this.fmt(ys[i])}${bubble && sKey ? `, ${name(sKey)} ${this.fmt(ss[i])}` : ''}`);
    });
  }
}

export function createChart(container: HTMLElement, options: ChartOptions): Chart {
  return new Chart(container, options);
}

/* ------------------------------------------------------------------ *
 * Toolbar: "Chart: [type]" + actions, aligned and wrapping cleanly.
 * ------------------------------------------------------------------ */

export interface ChartToolbarOptions {
  types?: ChartType[];
  value: ChartType;
  onTypeChange: (t: ChartType) => void;
  actions?: Array<{ label: string; onClick: () => void; primary?: boolean; disabled?: boolean }>;
  id?: string;
}

export function createChartToolbar(container: HTMLElement, opts: ChartToolbarOptions): { el: HTMLElement; setValue: (t: ChartType) => void; destroy: () => void } {
  const bar = div('agc-toolbar');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Chart controls');
  const label = document.createElement('label');
  label.className = 'agc-field';
  const id = opts.id ?? `agc-type-${Math.random().toString(36).slice(2, 8)}`;
  label.htmlFor = id;
  const span = document.createElement('span');
  span.className = 'agc-field-label';
  span.textContent = 'Chart:';
  const sel = document.createElement('select');
  sel.id = id;
  sel.className = 'agc-control';
  for (const t of CHART_TYPES.filter((x) => !opts.types || opts.types.includes(x.value))) {
    const op = document.createElement('option');
    op.value = t.value;
    op.textContent = t.label;
    op.selected = t.value === opts.value;
    sel.append(op);
  }
  sel.addEventListener('change', () => opts.onTypeChange(sel.value as ChartType));
  label.append(span, sel);
  const group = div('agc-toolbar-group');
  group.append(label);
  const actions = div('agc-toolbar-group');
  for (const a of opts.actions ?? []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `agc-control agc-btn${a.primary ? ' agc-btn-primary' : ''}`;
    b.textContent = a.label;
    b.disabled = !!a.disabled;
    b.addEventListener('click', a.onClick);
    actions.append(b);
  }
  bar.append(group, actions);
  container.append(bar);
  return { el: bar, setValue: (t) => (sel.value = t), destroy: () => bar.remove() };
}

/* ------------------------------------------------------------------ *
 * Grid integration (structural typing — no hard dependency on core)
 * ------------------------------------------------------------------ */

interface GridLike {
  getSelectedNodes(): Array<{ data?: unknown }>;
  forEachNodeAfterFilterAndSort(cb: (n: { data?: unknown }) => void): void;
  getCellValue(node: any, colId: string): unknown;
  getColumn(colId: string): { headerName: string } | undefined;
  addEventListener(type: any, fn: () => void): () => void;
}

export interface GridChartOptions {
  categoryColId: string;
  valueColIds: string[];
  type?: ChartType;
  agg?: 'sum' | 'avg' | 'count' | 'min' | 'max';
  /** 'selection' charts selected rows if any, else all filtered rows. */
  source?: 'filtered' | 'selection';
  title?: string;
  height?: number;
  onPointClick?: (p: PointEvent) => void;
  limit?: number;
}

/** A chart that stays in sync with a grid's filtered / selected rows. */
export function createGridChart(grid: GridLike, container: HTMLElement, opts: GridChartOptions): Chart & { refresh: () => void; setOptions: (o: Partial<GridChartOptions>) => void } {
  let cfg = { ...opts };
  const build = () => {
    const nodes: any[] = [];
    const selected = cfg.source === 'selection' ? grid.getSelectedNodes() : [];
    if (selected.length) nodes.push(...selected);
    else grid.forEachNodeAfterFilterAndSort((n) => nodes.push(n));
    const rows = nodes.map((n) => {
      const r: Datum = { [cfg.categoryColId]: grid.getCellValue(n, cfg.categoryColId) };
      for (const c of cfg.valueColIds) r[c] = grid.getCellValue(n, c);
      return r;
    });
    let data = aggregateBy(rows, cfg.categoryColId, cfg.valueColIds.map((k) => ({ key: k, agg: cfg.agg ?? 'sum' })));
    data.sort((a, b) => toNumber(b[cfg.valueColIds[0]]) - toNumber(a[cfg.valueColIds[0]]));
    if (cfg.limit) data = data.slice(0, cfg.limit);
    return {
      type: cfg.type ?? 'column', data, categoryKey: cfg.categoryColId, title: cfg.title, height: cfg.height, onPointClick: cfg.onPointClick,
      series: cfg.valueColIds.map((k) => ({ key: k, name: grid.getColumn(k)?.headerName ?? k })),
      emptyText: selected.length === 0 && cfg.source === 'selection' ? 'Select rows to chart them' : undefined,
    } satisfies ChartOptions;
  };
  const chart = createChart(container, build()) as Chart & { refresh: () => void; setOptions: (o: Partial<GridChartOptions>) => void };
  let raf: number | null = null;
  const refresh = () => {
    if (raf != null) return;
    raf = requestAnimationFrame(() => {
      raf = null;
      chart.update(build());
    });
  };
  const offs = ['modelUpdated', 'selectionChanged', 'cellValueChanged'].map((t) => grid.addEventListener(t, refresh));
  const destroy = chart.destroy.bind(chart);
  chart.refresh = () => chart.update(build());
  chart.setOptions = (o) => {
    cfg = { ...cfg, ...o };
    chart.update(build());
  };
  chart.destroy = () => {
    offs.forEach((f) => f());
    if (raf != null) cancelAnimationFrame(raf);
    destroy();
  };
  return chart;
}
