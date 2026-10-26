import { Chart, CHART_TYPES, PALETTES, type ChartOptions, type ChartType } from './chart.js';
import { explainChart, recommendCharts } from './smart.js';

export type StudioTool = 'customize' | 'data' | 'svg' | 'png' | 'explain' | 'trend' | 'forecast' | 'highlights' | 'bestFit' | 'labels';

export interface ChartStudioOptions {
  chart: ChartOptions;
  /** Chart types offered in the "Chart:" selector. */
  types?: ChartType[];
  tools?: StudioTool[];
  /** Base file name for SVG/PNG exports. */
  fileName?: string;
  /** How to hand a file to the user. Defaults to an <a download> click. */
  download?: (fileName: string, blob: Blob) => void | Promise<void>;
  /** Called whenever the user changes the chart through the studio. */
  onChange?: (options: ChartOptions) => void;
  forecastPeriods?: number;
  idPrefix?: string;
}

const DEFAULT_TOOLS: StudioTool[] = ['customize', 'data', 'svg', 'png', 'explain', 'trend', 'forecast', 'highlights', 'bestFit'];

function defaultDownload(fileName: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

let seq = 0;

/**
 * A chart with an aligned toolbar ("Chart: [type]" + actions) and smart tools:
 * Customize, Show data, SVG/PNG export, Explain, Trend, Forecast, Highlights and Best fit.
 */
export class ChartStudio {
  readonly root: HTMLDivElement;
  readonly chart: Chart;
  private note: HTMLDivElement;
  private dataWrap: HTMLDivElement;
  private customize: HTMLFormElement;
  private typeSelect: HTMLSelectElement;
  private toggles = new Map<StudioTool, HTMLButtonElement>();
  private o: ChartStudioOptions;
  private id: string;
  private chartHost: HTMLDivElement;

  constructor(container: HTMLElement, opts: ChartStudioOptions) {
    this.o = { ...opts };
    this.id = opts.idPrefix ?? `agc-studio-${++seq}`;
    const tools = new Set(opts.tools ?? DEFAULT_TOOLS);
    this.root = document.createElement('div');
    this.root.className = 'agc-studio';
    // toolbar row 1: Chart: [type] … primary actions
    const bar = el('div', 'agc-toolbar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Chart controls');
    const field = el('span', 'agc-field');
    const label = document.createElement('label');
    label.className = 'agc-field-label';
    label.htmlFor = `${this.id}-type`;
    label.textContent = 'Chart:';
    this.typeSelect = document.createElement('select');
    this.typeSelect.id = `${this.id}-type`;
    this.typeSelect.className = 'agc-control';
    for (const t of CHART_TYPES.filter((x) => !opts.types || opts.types.includes(x.value))) {
      const op = document.createElement('option');
      op.value = t.value;
      op.textContent = t.label;
      this.typeSelect.append(op);
    }
    this.typeSelect.value = opts.chart.type;
    this.typeSelect.addEventListener('change', () => this.apply({ type: this.typeSelect.value as ChartType }));
    field.append(label, this.typeSelect);
    const g1 = el('div', 'agc-toolbar-group');
    g1.append(field);
    const g2 = el('div', 'agc-toolbar-group');
    if (tools.has('customize')) g2.append(this.toggle('customize', 'Customize', (on) => (this.customize.hidden = !on)));
    if (tools.has('data')) g2.append(this.toggle('data', 'Show data', (on) => this.showData(on)));
    if (tools.has('svg')) g2.append(this.button('SVG', 'Download as SVG', () => this.exportSvg()));
    if (tools.has('png')) g2.append(this.button('PNG', 'Download as PNG', () => void this.exportPng()));
    bar.append(g1, g2);
    // toolbar row 2: smart tools
    const bar2 = el('div', 'agc-toolbar agc-toolbar-smart');
    bar2.setAttribute('role', 'toolbar');
    bar2.setAttribute('aria-label', 'Chart insights');
    const g3 = el('div', 'agc-toolbar-group');
    if (tools.has('explain')) g3.append(this.button('Explain', 'Describe this chart in words', () => this.explain()));
    if (tools.has('trend')) g3.append(this.toggle('trend', 'Trend', (on) => this.apply({ trendline: on })));
    if (tools.has('forecast')) g3.append(this.toggle('forecast', 'Forecast', (on) => this.apply({ forecast: on ? (this.o.forecastPeriods ?? 3) : 0 })));
    if (tools.has('highlights')) g3.append(this.toggle('highlights', 'Highlights', (on) => this.apply({ highlights: on })));
    if (tools.has('labels')) g3.append(this.toggle('labels', 'Data labels', (on) => this.apply({ dataLabels: on })));
    if (tools.has('bestFit')) g3.append(this.button('Best fit', 'Switch to the recommended chart type', () => this.bestFit()));
    if (g3.childElementCount) bar2.append(g3);
    this.customize = this.buildCustomize();
    this.customize.hidden = true;
    this.note = el('div', 'agc-note');
    this.note.setAttribute('role', 'status');
    this.note.setAttribute('aria-live', 'polite');
    this.note.hidden = true;
    this.chartHost = el('div', 'agc-studio-chart');
    this.dataWrap = el('div', 'agc-data-wrap');
    this.dataWrap.hidden = true;
    this.root.append(bar, ...(bar2.childElementCount ? [bar2] : []), this.customize, this.note, this.chartHost, this.dataWrap);
    container.append(this.root);
    if (opts.chart.height === 'fill') this.root.classList.add('agc-studio-fill');
    this.chart = new Chart(this.chartHost, opts.chart);
    this.syncToggles();
  }

  get options(): ChartOptions {
    return this.chart.options;
  }

  /** Replace data/options from outside (e.g. when the grid selection changes). */
  update(patch: Partial<ChartOptions>): void {
    this.chart.update(patch);
    if (patch.type) this.typeSelect.value = patch.type;
    this.syncToggles();
    if (!this.dataWrap.hidden) this.showData(true);
    if (!this.note.hidden && this.note.dataset.kind === 'explain') this.explain();
  }

  destroy(): void {
    this.chart.destroy();
    this.root.remove();
  }

  private apply(patch: Partial<ChartOptions>): void {
    this.update(patch);
    this.o.onChange?.(this.chart.options);
  }

  private syncToggles(): void {
    const c = this.chart.options;
    this.toggles.get('trend')?.setAttribute('aria-pressed', String(!!c.trendline));
    this.toggles.get('forecast')?.setAttribute('aria-pressed', String(!!c.forecast));
    this.toggles.get('highlights')?.setAttribute('aria-pressed', String(!!c.highlights));
    this.toggles.get('labels')?.setAttribute('aria-pressed', String(!!c.dataLabels));
    const timeOnly = ['line', 'area', 'column', 'combo'].includes(c.type);
    const f = this.toggles.get('forecast');
    if (f) {
      f.disabled = !timeOnly;
      f.title = timeOnly ? 'Project the next periods' : 'Forecast is available for line, area, column and combo charts';
    }
  }

  private button(text: string, title: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'agc-control agc-btn';
    b.textContent = text;
    b.title = title;
    b.addEventListener('click', fn);
    return b;
  }

  private toggle(tool: StudioTool, text: string, fn: (on: boolean) => void): HTMLButtonElement {
    const b = this.button(text, text, () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', String(on));
      fn(on);
    });
    b.classList.add('agc-toggle');
    b.setAttribute('aria-pressed', 'false');
    this.toggles.set(tool, b);
    return b;
  }

  private say(text: string, kind: string): void {
    this.note.textContent = text;
    this.note.dataset.kind = kind;
    this.note.hidden = false;
  }

  explain(): void {
    this.say(explainChart(this.chart.options, this.chart.options.valueFormat), 'explain');
  }

  bestFit(): void {
    const c = this.chart.options;
    const recs = recommendCharts(c.data, c.categoryKey, c.series.map((s) => s.key)).filter((r) => !this.o.types || this.o.types.includes(r.type));
    const best = recs[0];
    if (!best) return this.say('No better chart type found for this data.', 'bestfit');
    const patch: Partial<ChartOptions> = { type: best.type };
    if (best.type === 'combo' && c.series.length > 1) patch.secondaryAxis = c.series.slice(1).map((s) => s.key);
    this.apply(patch);
    this.say(`Best fit: ${best.label} (score ${best.score}). ${best.reason}`, 'bestfit');
  }

  private showData(on: boolean): void {
    this.dataWrap.hidden = !on;
    this.dataWrap.replaceChildren(...(on ? [this.chart.getDataTable()] : []));
    const b = this.toggles.get('data');
    if (b) {
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'Hide data' : 'Show data';
    }
  }

  private fileBase(): string {
    return (this.o.fileName ?? this.chart.options.title ?? 'chart').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'chart';
  }

  exportSvg(): void {
    const blob = new Blob([this.chart.toSvgString()], { type: 'image/svg+xml' });
    void (this.o.download ?? defaultDownload)(`${this.fileBase()}.svg`, blob);
    this.say('SVG ready.', 'export');
  }

  async exportPng(): Promise<void> {
    try {
      const blob = await this.chart.toPngBlob(2);
      await (this.o.download ?? defaultDownload)(`${this.fileBase()}.png`, blob);
      this.say('PNG ready.', 'export');
    } catch (err) {
      this.say(`Couldn't create the PNG: ${(err as Error).message}. Try SVG instead.`, 'error');
    }
  }

  private buildCustomize(): HTMLFormElement {
    const f = document.createElement('form');
    f.className = 'agc-customize';
    f.setAttribute('aria-label', 'Customize chart');
    f.addEventListener('submit', (e) => e.preventDefault());
    const c = this.chart?.options ?? this.o.chart;
    const row = (labelText: string, input: HTMLElement) => {
      const lab = document.createElement('label');
      lab.className = 'agc-field';
      const span = document.createElement('span');
      span.className = 'agc-field-label';
      span.textContent = labelText;
      lab.append(span, input);
      return lab;
    };
    const title = document.createElement('input');
    title.className = 'agc-control';
    title.value = c.title ?? '';
    title.maxLength = 80;
    title.placeholder = 'Chart title';
    title.addEventListener('input', () => this.apply({ title: title.value || undefined }));
    const palette = document.createElement('select');
    palette.className = 'agc-control';
    for (const [k, label] of [['theme', 'Theme colours'], ['ocean', 'Ocean'], ['vivid', 'Vivid'], ['mono', 'Monochrome']]) {
      const op = document.createElement('option');
      op.value = k;
      op.textContent = label;
      palette.append(op);
    }
    palette.addEventListener('change', () => this.apply({ palette: PALETTES[palette.value] }));
    const check = (text: string, init: boolean, fn: (v: boolean) => void) => {
      const lab = document.createElement('label');
      lab.className = 'agc-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = init;
      cb.addEventListener('change', () => fn(cb.checked));
      lab.append(cb, document.createTextNode(` ${text}`));
      return lab;
    };
    const periods = document.createElement('input');
    periods.type = 'number';
    periods.min = '1';
    periods.max = '12';
    periods.value = String(this.o.forecastPeriods ?? 3);
    periods.className = 'agc-control agc-control-narrow';
    periods.addEventListener('change', () => {
      const n = Math.max(1, Math.min(12, Number(periods.value) || 3));
      this.o.forecastPeriods = n;
      if (this.chart.options.forecast) this.apply({ forecast: n });
    });
    f.append(
      row('Title:', title),
      row('Colours:', palette),
      row('Forecast periods:', periods),
      check('Legend', c.legend !== false, (v) => this.apply({ legend: v })),
      check('Data labels', !!c.dataLabels, (v) => this.apply({ dataLabels: v })),
    );
    return f;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}

export function createChartStudio(container: HTMLElement, opts: ChartStudioOptions): ChartStudio {
  return new ChartStudio(container, opts);
}
