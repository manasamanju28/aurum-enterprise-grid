import { type Datum, toNumber, linearRegression, holtForecast, nextLabels, compactNumber, extremes } from './transform.js';
import { CHART_TYPES, looksLikeTime, type ChartOptions, type ChartType } from './chart.js';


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

export interface ChartRecommendation {
  type: ChartType;
  label: string;
  /** 0–100 */
  score: number;
  reason: string;
}

/**
 * Rank chart types for a category × measures dataset. Scores are transparent heuristics:
 * time axis, number of categories and series, negative values, scale difference between
 * measures, and whether a part-to-whole reading makes sense.
 */
export function recommendCharts(data: Datum[], categoryKey: string, seriesKeys: string[]): ChartRecommendation[] {
  const labels = data.map((d) => String(d[categoryKey] ?? ''));
  const n = labels.length;
  const s = seriesKeys.length;
  const values = seriesKeys.map((k) => data.map((d) => toNumber(d[k])));
  const all = values.flat();
  const hasNeg = all.some((v) => v < 0);
  const allPos = all.every((v) => v >= 0);
  const time = looksLikeTime(labels);
  const longLabels = Math.max(0, ...labels.map((l) => l.length)) > 12;
  const maxes = values.map((v) => Math.max(maxOf(v.map(Math.abs)), 1e-9));
  const ratio = s >= 2 ? maxOf(maxes) / minOf(maxes) : 1;
  const out: Array<Omit<ChartRecommendation, 'label'>> = [];
  const add = (type: ChartType, score: number, reason: string) => score > 0 && out.push({ type, score: Math.round(Math.min(99, score)), reason });

  if (time) {
    add('line', 92, `${n} time periods — a line shows the trend and supports forecasting.`);
    add('area', allPos && s <= 3 ? 76 : 40, 'Emphasises volume over time; best with positive values.');
    add('column', 70, 'Columns also work for periods when you compare individual months.');
  } else {
    add('column', n <= 12 ? (s === 1 ? 88 : 86) : 62, s === 1 ? `Compares one measure across ${n} categories.` : 'Grouped columns compare several measures per category.');
    add('bar', n > 8 || longLabels ? 87 : 68, n > 8 || longLabels ? 'Many categories or long labels read better horizontally.' : 'Horizontal bars sort cleanly by size.');
  }
  if (s >= 2) {
    add('combo', ratio > 8 ? 91 : 66, ratio > 8 ? `The measures differ about ${Math.round(ratio)}× in scale — bars plus a line on a second axis keep both readable.` : 'Bars for one measure, a line for another.');
    if (allPos) {
      add('stackedColumn', 80, 'Stacked columns show the total and its parts.');
      add('normalizedColumn', 64, '100% stacks compare the mix across categories.');
    }
    if (n >= 3 && n <= 8) add('radar', 52, 'Compares a profile of measures; normalise when units differ.');
    add('scatter', s >= 2 && n >= 8 ? 50 : 30, 'Shows the relationship between two measures.');
  }
  if (s === 1) {
    if (allPos && n <= 6) {
      add('donut', 84, `Part-to-whole with ${n} categories.`);
      add('pie', 80, `Part-to-whole with ${n} categories.`);
    } else if (allPos && n <= 10) add('donut', 52, 'Part-to-whole works, but more than six slices are hard to compare.');
    if (hasNeg) add('waterfall', 78, 'Positive and negative contributions add up to a total.');
    if (allPos && n >= 6) add('treemap', 68, 'Shows relative size across many categories.');
    if (allPos && !time) add('funnel', 30, 'Only meaningful when categories are ordered stages.');
  }
  if (hasNeg) {
    for (const r of out) if (r.type === 'pie' || r.type === 'donut' || r.type === 'treemap') r.score = 0;
  }
  return out
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => ({ ...r, label: CHART_TYPES.find((t) => t.value === r.type)?.label ?? r.type }));
}

/** Plain-language description of what a chart shows (deterministic). */
export function explainChart(o: ChartOptions, fmt: (v: number) => string = compactNumber): string {
  if (!o.data.length || !o.series.length) return 'There is no data in this chart yet.';
  const s = o.series[0];
  const name = s.name ?? s.key;
  const labels = o.data.map((d) => String(d[o.categoryKey] ?? ''));
  const vals = o.data.map((d) => toNumber(d[s.key]));
  const parts: string[] = [];
  const typeLabel = CHART_TYPES.find((t) => t.value === o.type)?.label ?? o.type;
  if (o.type === 'gauge') {
    const v = vals[0];
    parts.push(`${name} is ${fmt(v)}${o.max ? ` out of ${fmt(o.max)}` : ''}.`);
    if (o.target != null) parts.push(v >= o.target ? `That meets the ${fmt(o.target)} target.` : `That is ${fmt(o.target - v)} below the ${fmt(o.target)} target.`);
    return parts.join(' ');
  }
  if (o.type === 'funnel') {
    const first = vals[0] || 1;
    const last = vals[vals.length - 1];
    let worst = 1;
    for (let i = 1; i < vals.length; i++) if (vals[i] / (vals[i - 1] || 1) < vals[worst] / (vals[worst - 1] || 1)) worst = i;
    parts.push(`${labels[0]} to ${labels[labels.length - 1]} converts ${((last / first) * 100).toFixed(0)}% overall.`);
    if (vals.length > 1) parts.push(`The biggest drop is ${labels[worst - 1]} → ${labels[worst]} (${((vals[worst] / (vals[worst - 1] || 1)) * 100).toFixed(0)}% carried through).`);
    return parts.join(' ');
  }
  const total = vals.reduce((a, b) => a + b, 0);
  const { maxIndex, minIndex } = extremes(vals);
  parts.push(`${typeLabel} chart of ${name} across ${labels.length} ${looksLikeTime(labels) ? 'periods' : 'categories'}.`);
  if (maxIndex >= 0) parts.push(`Highest: ${labels[maxIndex]} at ${fmt(vals[maxIndex])}. Lowest: ${labels[minIndex]} at ${fmt(vals[minIndex])}.`);
  if (['pie', 'donut', 'treemap', 'column', 'bar'].includes(o.type) && vals.every((v) => v >= 0) && total > 0 && maxIndex >= 0) {
    parts.push(`${labels[maxIndex]} is ${((vals[maxIndex] / total) * 100).toFixed(0)}% of the total ${fmt(total)}.`);
  } else if (vals.some((v) => v < 0)) {
    parts.push(`${vals.filter((v) => v < 0).length} of ${vals.length} values are negative; the net total is ${fmt(total)}.`);
  }
  if (looksLikeTime(labels) && vals.length >= 3) {
    const reg = linearRegression(vals);
    const dir = Math.abs(reg.slope) < Math.abs(total / vals.length) * 0.01 ? 'is roughly flat' : reg.slope > 0 ? `is rising by about ${fmt(reg.slope)} per period` : `is falling by about ${fmt(Math.abs(reg.slope))} per period`;
    parts.push(`The trend ${dir} (R² ${reg.r2.toFixed(2)}${reg.r2 < 0.3 ? ', a weak fit' : ''}).`);
    if (o.forecast) {
      const fc = holtForecast(vals, o.forecast);
      const fl = nextLabels(labels, fc.length);
      parts.push(`Forecast: ${fc.map((p, i) => `${fl[i]} ${fmt(p.value)}`).join(', ')} (shaded band is an approximate 95% range).`);
    }
  }
  if (o.series.length > 1) parts.push(`Also shows ${o.series.slice(1).map((x) => x.name ?? x.key).join(', ')}.`);
  if (o.referenceLines?.length) parts.push(`Reference line${o.referenceLines.length > 1 ? 's' : ''}: ${o.referenceLines.map((r) => `${r.label ?? 'line'} at ${fmt(r.value)}`).join(', ')}.`);
  return parts.join(' ');
}
