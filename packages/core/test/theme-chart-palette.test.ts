import { describe, it, expect } from 'vitest';
import { THEMES, themeToCssVars, chartPaletteFor } from '../src/index';

describe('chart colours follow the theme', () => {
  it('every built-in theme has its own 8-colour chart palette, emitted as --agr-chart-1..8', () => {
    const firsts = new Set<string>();
    for (const t of Object.values(THEMES)) {
      const vars = themeToCssVars(t);
      for (let i = 1; i <= 8; i++) expect(vars[`--agr-chart-${i}`], `${t.name} ${i}`).toMatch(/^#[0-9a-f]{6}$/i);
      firsts.add(vars['--agr-chart-1']);
    }
    expect(firsts.size).toBeGreaterThanOrEqual(6); // themes really differ
  });
  it('a custom theme without a palette gets one that starts with its accent and suits its scheme', () => {
    const custom = { ...THEMES.dark, name: 'mine', chart: undefined, accent: '#ff00aa' };
    const p = chartPaletteFor(custom);
    expect(p).toHaveLength(8);
    expect(p[0]).toBe('#ff00aa');
    expect(new Set(p).size).toBe(8);
  });
  it('a partial palette is completed from the scheme defaults', () => {
    const p = chartPaletteFor({ ...THEMES.light, chart: ['#111111', '#222222'] });
    expect(p.slice(0, 2)).toEqual(['#111111', '#222222']);
    expect(p).toHaveLength(8);
  });
});
