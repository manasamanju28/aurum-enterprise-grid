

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
  let min = minOf(v);
  let max = maxOf(v);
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
    const mx = maxOf(row);
    const mn = minOf(row);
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
            : m.agg === 'min' ? minOf(nums)
              : m.agg === 'max' ? maxOf(nums)
                : nums.reduce((a, b) => a + b, 0);
    }
    return out;
  });
}

/* ---------------- statistics for smart charts ---------------- */

export interface Regression {
  slope: number;
  intercept: number;
  r2: number;
  at: (x: number) => number;
}

/** Ordinary least squares over x = 0..n-1 (or the supplied xs). */
export function linearRegression(ys: number[], xs?: number[]): Regression {
  const n = ys.length;
  const X = xs ?? ys.map((_, i) => i);
  if (n < 2) return { slope: 0, intercept: ys[0] ?? 0, r2: 0, at: () => ys[0] ?? 0 };
  const mx = X.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (X[i] - mx) * (ys[i] - my);
    sxx += (X[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  const slope = sxx ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const r2 = sxx && syy ? (sxy * sxy) / (sxx * syy) : 0;
  return { slope, intercept, r2, at: (x) => intercept + slope * x };
}

export interface ForecastPoint {
  value: number;
  low: number;
  high: number;
}

/**
 * Holt's linear (double exponential) smoothing forecast with an approximate
 * 95% interval that widens with the horizon. Deterministic and dependency-free.
 */
export function holtForecast(ys: number[], periods: number, alpha = 0.5, beta = 0.3): ForecastPoint[] {
  const clean = ys.filter((v) => Number.isFinite(v));
  if (!clean.length || periods <= 0) return [];
  if (clean.length === 1) return Array.from({ length: periods }, () => ({ value: clean[0], low: clean[0], high: clean[0] }));
  let level = clean[0];
  let trend = clean[1] - clean[0];
  const residuals: number[] = [];
  for (let i = 1; i < clean.length; i++) {
    const predicted = level + trend;
    residuals.push(clean[i] - predicted);
    const prevLevel = level;
    level = alpha * clean[i] + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
  }
  const sigma = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / Math.max(1, residuals.length));
  return Array.from({ length: periods }, (_, i) => {
    const h = i + 1;
    const value = level + h * trend;
    const spread = 1.96 * sigma * Math.sqrt(h);
    return { value, low: value - spread, high: value + spread };
  });
}

/** Labels for future periods: continues YYYY-MM, YYYY-MM-DD, YYYY and Qn sequences; falls back to "+1". */
export function nextLabels(labels: string[], periods: number): string[] {
  const last = labels[labels.length - 1] ?? '';
  const out: string[] = [];
  let m = /^(\d{4})-(\d{2})$/.exec(last);
  if (m) {
    let y = Number(m[1]);
    let mo = Number(m[2]);
    for (let i = 0; i < periods; i++) {
      mo++;
      if (mo > 12) {
        mo = 1;
        y++;
      }
      out.push(`${y}-${String(mo).padStart(2, '0')}`);
    }
    return out;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(last);
  if (m) {
    const step = labels.length > 1 ? Date.parse(last) - Date.parse(labels[labels.length - 2]) : 86_400_000;
    for (let i = 1; i <= periods; i++) out.push(new Date(Date.parse(last) + i * (step || 86_400_000)).toISOString().slice(0, 10));
    return out;
  }
  if (/^\d{4}$/.test(last)) return Array.from({ length: periods }, (_, i) => String(Number(last) + i + 1));
  m = /^Q([1-4])\s*(\d{4})$/.exec(last);
  if (m) {
    let q = Number(m[1]);
    let y = Number(m[2]);
    for (let i = 0; i < periods; i++) {
      q++;
      if (q > 4) {
        q = 1;
        y++;
      }
      out.push(`Q${q} ${y}`);
    }
    return out;
  }
  return Array.from({ length: periods }, (_, i) => `+${i + 1}`);
}

/** Index of the max and min values (ignores non-finite). */
export function extremes(values: number[]): { maxIndex: number; minIndex: number } {
  let maxIndex = -1;
  let minIndex = -1;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return;
    if (maxIndex < 0 || v > values[maxIndex]) maxIndex = i;
    if (minIndex < 0 || v < values[minIndex]) minIndex = i;
  });
  return { maxIndex, minIndex };
}
