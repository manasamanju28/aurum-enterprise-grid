/** Pure data transforms used by the chart renderers (unit-tested). */

export type Datum = Record<string, unknown>;

export function toNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.replace(/,/g, ''));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    if (min === 0) return [0, 1];
    const pad = Math.abs(min) * 0.1;
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const raw = span / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(Math.round(v / step) * step);
  return out;
}

export function compactNumber(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(a >= 1e10 ? 0 : 1)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${(n / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export interface Bin {
  x0: number;
  x1: number;
  count: number;
  label: string;
}

export function histogramBins(values: number[], bins = 10): Bin[] {
  const v = values.filter((x) => Number.isFinite(x));
  if (!v.length) return [];
  let min = Math.min(...v);
  let max = Math.max(...v);
  if (min === max) {
    min -= 0.5;
    max += 0.5;
  }
  const width = (max - min) / bins;
  const out: Bin[] = Array.from({ length: bins }, (_, i) => ({
    x0: min + i * width, x1: min + (i + 1) * width, count: 0, label: `${compactNumber(min + i * width)}–${compactNumber(min + (i + 1) * width)}`,
  }));
  for (const x of v) out[Math.min(bins - 1, Math.floor((x - min) / width))].count++;
  return out;
}

/** Stack series per category. Positive and negative values stack separately. */
export function stack(values: number[][]): Array<Array<[number, number]>> {
  // values[s][c]
  const cats = values[0]?.length ?? 0;
  const pos = new Array(cats).fill(0);
  const neg = new Array(cats).fill(0);
  return values.map((series) =>
    series.map((v, c) => {
      if (v >= 0) {
        const r: [number, number] = [pos[c], pos[c] + v];
        pos[c] += v;
        return r;
      }
      const r: [number, number] = [neg[c] + v, neg[c]];
      neg[c] += v;
      return r;
    }),
  );
}

export interface WaterfallStep {
  label: string;
  start: number;
  end: number;
  value: number;
  kind: 'up' | 'down' | 'total';
}

export function waterfall(labels: string[], deltas: number[], totalLabel = 'Total'): WaterfallStep[] {
  let run = 0;
  const steps: WaterfallStep[] = labels.map((label, i) => {
    const start = run;
    run += deltas[i];
    return { label, start, end: run, value: deltas[i], kind: deltas[i] >= 0 ? 'up' : 'down' };
  });
  steps.push({ label: totalLabel, start: 0, end: run, value: run, kind: 'total' });
  return steps;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Squarified treemap layout. Returns rects in input order. */
export function treemap(values: number[], box: Rect): Rect[] {
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  const out: Rect[] = new Array(values.length);
  if (!total) return values.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const items = values.map((v, i) => ({ i, a: (Math.max(0, v) / total) * box.w * box.h })).sort((a, b) => b.a - a.a);
  let rect = { ...box };
  const worst = (row: number[], side: number) => {
    const s = row.reduce((a, b) => a + b, 0);
    const mx = Math.max(...row);
    const mn = Math.min(...row);
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  let row: typeof items = [];
  const layoutRow = (r: typeof items) => {
    const s = r.reduce((a, b) => a + b.a, 0);
    if (rect.w >= rect.h) {
      const w = s / rect.h;
      let y = rect.y;
      for (const it of r) {
        const hgt = it.a / w;
        out[it.i] = { x: rect.x, y, w, h: hgt };
        y += hgt;
      }
      rect = { x: rect.x + w, y: rect.y, w: rect.w - w, h: rect.h };
    } else {
      const hgt = s / rect.w;
      let x = rect.x;
      for (const it of r) {
        const w = it.a / hgt;
        out[it.i] = { x, y: rect.y, w, h: hgt };
        x += w;
      }
      rect = { x: rect.x, y: rect.y + hgt, w: rect.w, h: rect.h - hgt };
    }
  };
  for (const it of items) {
    if (it.a <= 0) {
      out[it.i] = { x: rect.x, y: rect.y, w: 0, h: 0 };
      continue;
    }
    const side = Math.min(rect.w, rect.h);
    if (!row.length || worst([...row.map((r) => r.a), it.a], side) <= worst(row.map((r) => r.a), side)) row.push(it);
    else {
      layoutRow(row);
      row = [it];
    }
  }
  if (row.length) layoutRow(row);
  return out;
}

export type Agg = 'sum' | 'avg' | 'count' | 'min' | 'max';

/** Group rows by a category and aggregate measure fields. */
export function aggregateBy(rows: Datum[], categoryKey: string, measures: Array<{ key: string; agg: Agg }>): Datum[] {
  const groups = new Map<string, Datum[]>();
  for (const r of rows) {
    const k = String(r[categoryKey] ?? '(Blank)');
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(r);
  }
  return [...groups.entries()].map(([k, list]) => {
    const out: Datum = { [categoryKey]: k };
    for (const m of measures) {
      const nums = list.map((r) => toNumber(r[m.key]));
      out[m.key] =
        m.agg === 'count' ? list.length
          : m.agg === 'avg' ? (nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0)
            : m.agg === 'min' ? Math.min(...nums)
              : m.agg === 'max' ? Math.max(...nums)
                : nums.reduce((a, b) => a + b, 0);
    }
    return out;
  });
}
