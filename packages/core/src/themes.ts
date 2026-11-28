import type { ThemeTokens } from './types.js';
import { contrastRatio } from './utils.js';

const SANS = `"Inter", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif`;

export const THEMES: Record<string, ThemeTokens> = {
  aurum: {
    name: 'aurum', label: 'Aurum (brand dark)', scheme: 'dark',
    bg: '#0c0b09', fg: '#ece6d6', muted: '#a89f8a',
    rowBg: '#12110e', rowAltBg: '#17150f', rowHoverBg: '#221e14',
    headerBg: '#1a1710', headerFg: '#e8c766', border: '#2e2a1f',
    accent: '#d4af37', accentFg: '#14110a', selectedBg: '#3a3016', rangeBg: 'rgba(212,175,55,0.18)',
    focus: '#f0cf62', danger: '#ff8a7a', success: '#7ed99a', warning: '#f3c053',
    popupBg: '#1a1812', inputBg: '#0f0e0b', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
    chart: ['#d4af37', '#4fb3a5', '#e0805f', '#74a9e0', '#b394e0', '#a3c25a', '#e08aae', '#a8b0ba'],
  },
  ivory: {
    name: 'ivory', label: 'Ivory (brand light)', scheme: 'light',
    bg: '#fbf8f1', fg: '#22201a', muted: '#696254',
    rowBg: '#fffdf8', rowAltBg: '#f7f2e6', rowHoverBg: '#f1e8d2',
    headerBg: '#f3ecdb', headerFg: '#5a4510', border: '#e3d9c2',
    accent: '#7c5f10', accentFg: '#ffffff', selectedBg: '#efe0b4', rangeBg: 'rgba(138,106,18,0.14)',
    focus: '#7c5f10', danger: '#b42318', success: '#1b713e', warning: '#8a5a00',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
    chart: ['#8a6a12', '#1f7a70', '#b5532f', '#2f5f9e', '#6f4c9b', '#5b7a1f', '#a63d6b', '#6b6558'],
  },
  light: {
    name: 'light', label: 'Light', scheme: 'light',
    bg: '#ffffff', fg: '#1f2328', muted: '#5b636e',
    rowBg: '#ffffff', rowAltBg: '#f6f8fa', rowHoverBg: '#eef3f9',
    headerBg: '#f3f5f8', headerFg: '#1f2328', border: '#dde2e8',
    accent: '#2457c5', accentFg: '#ffffff', selectedBg: '#dce7fb', rangeBg: 'rgba(36,87,197,0.12)',
    focus: '#2457c5', danger: '#b42318', success: '#187633', warning: '#9a6700',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
    chart: ['#2457c5', '#0f9488', '#e0672c', '#7c4fe0', '#cc3d8f', '#1f8f4d', '#b98900', '#5b6676'],
  },
  dark: {
    name: 'dark', label: 'Dark', scheme: 'dark',
    bg: '#14171c', fg: '#e6e9ee', muted: '#9aa4b2',
    rowBg: '#181c22', rowAltBg: '#1c2128', rowHoverBg: '#232a33',
    headerBg: '#1f242c', headerFg: '#f0f3f7', border: '#2c333d',
    accent: '#6ea8fe', accentFg: '#0b1220', selectedBg: '#21324d', rangeBg: 'rgba(110,168,254,0.18)',
    focus: '#8fbcff', danger: '#ff7b72', success: '#56d364', warning: '#e3b341',
    popupBg: '#1f242c', inputBg: '#12151a', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
    chart: ['#6ea8fe', '#3dd6b6', '#ff9f6e', '#b69cff', '#ff7eb6', '#7ee081', '#ffd166', '#a3b1c2'],
  },
  material: {
    name: 'material', label: 'Material', scheme: 'light',
    bg: '#ffffff', fg: '#212121', muted: '#616161',
    rowBg: '#ffffff', rowAltBg: '#fafafa', rowHoverBg: '#f3e5f5',
    headerBg: '#ffffff', headerFg: '#4a148c', border: '#e0e0e0',
    accent: '#6a1b9a', accentFg: '#ffffff', selectedBg: '#ede7f6', rangeBg: 'rgba(106,27,154,0.12)',
    focus: '#6a1b9a', danger: '#c62828', success: '#2c7730', warning: '#8d5b00',
    popupBg: '#ffffff', inputBg: '#ffffff', font: `Roboto, ${SANS}`, fontSize: 13, rowHeight: 42, headerHeight: 48, radius: 4,
    chart: ['#6a1b9a', '#00897b', '#ef6c00', '#1e88e5', '#c2185b', '#43a047', '#f9a825', '#546e7a'],
  },
  fluent: {
    name: 'fluent', label: 'Fluent', scheme: 'light',
    bg: '#faf9f8', fg: '#201f1e', muted: '#605e5c',
    rowBg: '#ffffff', rowAltBg: '#faf9f8', rowHoverBg: '#f3f2f1',
    headerBg: '#f3f2f1', headerFg: '#201f1e', border: '#e1dfdd',
    accent: '#0f6aba', accentFg: '#ffffff', selectedBg: '#deecf9', rangeBg: 'rgba(15,108,189,0.12)',
    focus: '#0f6aba', danger: '#a4262c', success: '#107a10', warning: '#8a5300',
    popupBg: '#ffffff', inputBg: '#ffffff', font: `"Segoe UI Variable", "Segoe UI", ${SANS}`, fontSize: 13, rowHeight: 36, headerHeight: 42, radius: 4,
    chart: ['#0f6aba', '#038387', '#ca5010', '#8764b8', '#c239b3', '#498205', '#986f0b', '#69797e'],
  },
  bootstrap: {
    name: 'bootstrap', label: 'Bootstrap', scheme: 'light',
    bg: '#ffffff', fg: '#212529', muted: '#5d646b',
    rowBg: '#ffffff', rowAltBg: '#f8f9fa', rowHoverBg: '#e9ecef',
    headerBg: '#212529', headerFg: '#ffffff', border: '#dee2e6',
    accent: '#025add', accentFg: '#ffffff', selectedBg: '#cfe2ff', rangeBg: 'rgba(13,110,253,0.12)',
    focus: '#0a58ca', danger: '#b02a37', success: '#146c43', warning: '#8a6100',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 14, rowHeight: 38, headerHeight: 42, radius: 6,
    chart: ['#025add', '#198754', '#fd7e14', '#6f42c1', '#d63384', '#20a988', '#c79100', '#6c757d'],
  },
  neumorphism: {
    name: 'neumorphism', label: 'Neumorphism (soft light)', scheme: 'light',
    bg: '#e4e8ee', fg: '#1d2330', muted: '#4b5464',
    rowBg: '#e4e8ee', rowAltBg: '#e0e4eb', rowHoverBg: '#d9dee7',
    headerBg: '#e4e8ee', headerFg: '#1d2330', border: '#cdd3dc',
    accent: '#3045c4', accentFg: '#ffffff', selectedBg: '#d2d9ef', rangeBg: 'rgba(48,69,196,0.14)',
    focus: '#3045c4', danger: '#a11d17', success: '#15633a', warning: '#6f4900',
    popupBg: '#e4e8ee', inputBg: '#e9edf2', font: SANS, fontSize: 13, rowHeight: 38, headerHeight: 44, radius: 14,
    chart: ['#3045c4', '#0f7f74', '#c2552a', '#7046c9', '#b3367e', '#2f7d3e', '#9a7300', '#56606f'],
  },
  'liquid-glass': {
    name: 'liquid-glass', label: 'Liquid glass', scheme: 'light',
    bg: '#eef3fa', fg: '#0f1726', muted: '#45516a',
    rowBg: '#f5f8fc', rowAltBg: '#eef3f9', rowHoverBg: '#e3ebf6',
    headerBg: '#eaf0f8', headerFg: '#0f1726', border: '#d2dceb',
    accent: '#0a5fcf', accentFg: '#ffffff', selectedBg: '#d5e5fb', rangeBg: 'rgba(10,95,207,0.14)',
    focus: '#0a5fcf', danger: '#b42318', success: '#17703a', warning: '#875800',
    popupBg: '#f8fafd', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 36, headerHeight: 42, radius: 18,
    chart: ['#0a5fcf', '#0e8a7d', '#d9622b', '#7a4fdc', '#c9378a', '#2c8a45', '#b48700', '#5a6680'],
  },
  claymorphism: {
    name: 'claymorphism', label: 'Claymorphism (soft pastel)', scheme: 'light',
    bg: '#f3efff', fg: '#231d3a', muted: '#564e6f',
    rowBg: '#fbf9ff', rowAltBg: '#f5f1ff', rowHoverBg: '#ece5ff',
    headerBg: '#e9e1ff', headerFg: '#2b2147', border: '#ddd3fa',
    accent: '#5b3fd0', accentFg: '#ffffff', selectedBg: '#e2d8ff', rangeBg: 'rgba(91,63,208,0.14)',
    focus: '#5b3fd0', danger: '#ad2234', success: '#196b3f', warning: '#7d5000',
    popupBg: '#fbf9ff', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 38, headerHeight: 44, radius: 18,
    chart: ['#5b3fd0', '#16897a', '#e06b3d', '#d0468f', '#3a7bd5', '#4c9a3f', '#c49100', '#6e6688'],
  },
  'high-contrast': {
    name: 'high-contrast', label: 'High contrast', scheme: 'dark',
    bg: '#000000', fg: '#ffffff', muted: '#e0e0e0',
    rowBg: '#000000', rowAltBg: '#0d0d0d', rowHoverBg: '#1f1f1f',
    headerBg: '#000000', headerFg: '#ffff00', border: '#ffffff',
    accent: '#ffff00', accentFg: '#000000', selectedBg: '#00366b', rangeBg: 'rgba(0,255,255,0.25)',
    focus: '#00ffff', danger: '#ff7373', success: '#5cff5c', warning: '#ffd400',
    popupBg: '#000000', inputBg: '#000000', font: SANS, fontSize: 14, rowHeight: 38, headerHeight: 42, radius: 0,
    chart: ['#ffff00', '#00ffff', '#ff8c00', '#7cff7c', '#ff7cff', '#ffffff', '#8ab4ff', '#ffb3b3'],
  },
};

export const THEME_NAMES = Object.keys(THEMES);

export function resolveTheme(theme: string | Partial<ThemeTokens> | GridTheme | undefined): ThemeTokens {
  if (!theme) return THEMES.aurum;
  if (typeof theme === 'string') return THEMES[theme] ?? THEMES.aurum;
  if (isGridTheme(theme)) return { ...theme.tokens };
  const base = THEMES[theme.name ?? ''] ?? (theme.scheme === 'light' ? THEMES.ivory : THEMES.aurum);
  return { ...base, ...theme } as ThemeTokens;
}

const VAR_MAP: Array<[keyof ThemeTokens, string, 'px' | '']> = [
  ['bg', '--agr-bg', ''], ['fg', '--agr-fg', ''], ['muted', '--agr-muted', ''],
  ['rowBg', '--agr-row-bg', ''], ['rowAltBg', '--agr-row-alt-bg', ''], ['rowHoverBg', '--agr-row-hover-bg', ''],
  ['headerBg', '--agr-header-bg', ''], ['headerFg', '--agr-header-fg', ''], ['border', '--agr-border', ''],
  ['accent', '--agr-accent', ''], ['accentFg', '--agr-accent-fg', ''], ['selectedBg', '--agr-selected-bg', ''],
  ['rangeBg', '--agr-range-bg', ''], ['focus', '--agr-focus', ''], ['danger', '--agr-danger', ''],
  ['success', '--agr-success', ''], ['warning', '--agr-warning', ''], ['popupBg', '--agr-popup-bg', ''],
  ['inputBg', '--agr-input-bg', ''], ['font', '--agr-font', ''], ['fontSize', '--agr-font-size', 'px'],
  ['rowHeight', '--agr-row-height', 'px'], ['headerHeight', '--agr-header-height', 'px'], ['radius', '--agr-radius', 'px'],
];

/** CSS custom properties for a theme — the single source of truth for live theme values. */
const SCHEME_CHART = {
  light: ['#2457c5', '#0f9488', '#e0672c', '#7c4fe0', '#cc3d8f', '#1f8f4d', '#b98900', '#5b6676'],
  dark: ['#6ea8fe', '#3dd6b6', '#ff9f6e', '#b69cff', '#ff7eb6', '#7ee081', '#ffd166', '#a3b1c2'],
};

/** The theme's chart colours: its own palette, or one matched to its scheme that starts with its accent. */
export function chartPaletteFor(t: ThemeTokens): string[] {
  const own = Array.isArray(t.chart) ? t.chart.filter((c) => typeof c === 'string' && c.trim()) : [];
  const base = SCHEME_CHART[t.scheme === 'dark' ? 'dark' : 'light'];
  if (own.length) return Array.from({ length: 8 }, (_, i) => own[i] ?? base[i]);
  return [t.accent, ...base.filter((c) => c.toLowerCase() !== String(t.accent).toLowerCase())].slice(0, 8);
}

export function themeToCssVars(t: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v, unit] of VAR_MAP) out[v] = `${t[k]}${unit}`;
  chartPaletteFor(t).forEach((c, i) => (out[`--agr-chart-${i + 1}`] = c));
  return out;
}

export function applyThemeVars(el: HTMLElement, t: ThemeTokens): void {
  for (const [k, v] of Object.entries(themeToCssVars(t))) el.style.setProperty(k, v);
  el.dataset.agrTheme = t.name;
  el.style.colorScheme = t.scheme;
}

/** Read the live tokens back from an element's computed CSS variables. */
export function readThemeVars(el: HTMLElement): Partial<Record<string, string>> {
  const cs = getComputedStyle(el);
  const out: Record<string, string> = {};
  for (const [, v] of VAR_MAP) out[v] = cs.getPropertyValue(v).trim();
  return out;
}

export interface ContrastIssue {
  pair: string;
  ratio: number;
  required: number;
}

/** WCAG AA checks for the token pairs the grid actually draws. */
export function auditThemeContrast(t: ThemeTokens): ContrastIssue[] {
  const pairs: Array<[string, string, string, number]> = [
    ['fg / rowBg', t.fg, t.rowBg, 4.5],
    ['fg / rowAltBg', t.fg, t.rowAltBg, 4.5],
    ['fg / selectedBg', t.fg, t.selectedBg, 4.5],
    ['headerFg / headerBg', t.headerFg, t.headerBg, 4.5],
    ['accentFg / accent', t.accentFg, t.accent, 4.5],
    ['muted / bg', t.muted, t.bg, 4.5],
    ['fg / popupBg', t.fg, t.popupBg, 4.5],
    ['focus / rowBg', t.focus, t.rowBg, 3],
    // Pairs the grid and its add-ons actually draw (found missing in the 0.6 light-theme audit):
    ['muted / rowBg', t.muted, t.rowBg, 4.5],
    ['muted / selectedBg', t.muted, t.selectedBg, 4.5],
    ['accent / bg', t.accent, t.bg, 4.5],
    ['accent / rowHoverBg', t.accent, t.rowHoverBg, 4.5],
    // group rows are drawn between rowBg and rowHoverBg
    ['fg / rowHoverBg', t.fg, t.rowHoverBg, 4.5],
    ['muted / rowHoverBg', t.muted, t.rowHoverBg, 4.5],
    ['accent / selectedBg', t.accent, t.selectedBg, 4.5],
    ['success / rowBg', t.success, t.rowBg, 4.5],
    ['success / selectedBg', t.success, t.selectedBg, 4.5],
    ['danger / rowBg', t.danger, t.rowBg, 4.5],
    ['danger / selectedBg', t.danger, t.selectedBg, 4.5],
    ['warning / rowBg', t.warning, t.rowBg, 4.5],
    ['bg / danger', t.bg, t.danger, 4.5],
  ];
  const out: ContrastIssue[] = [];
  for (const [pair, fg, bg, required] of pairs) {
    const ratio = contrastRatio(fg, bg);
    if (ratio < required) out.push({ pair, ratio: Math.round(ratio * 100) / 100, required });
  }
  return out;
}

/* ---------------- Theming API: theme objects with withParams() ---------------- */

/**
 * Parameter names accepted by withParams(): our own token names, plus the names AG Grid's theming API
 * uses for the same things (accentColor, backgroundColor, headerBackgroundColor, spacing…) so themes
 * move across with little change.
 */
export interface ThemeParams extends Partial<Omit<ThemeTokens, 'name' | 'label'>> {
  accentColor?: string;
  backgroundColor?: string;
  foregroundColor?: string;
  textColor?: string;
  borderColor?: string;
  headerBackgroundColor?: string;
  headerTextColor?: string;
  oddRowBackgroundColor?: string;
  rowHoverColor?: string;
  selectedRowBackgroundColor?: string;
  rangeSelectionBackgroundColor?: string;
  fontFamily?: string | string[];
  fontSize?: number;
  rowHeight?: number;
  headerHeight?: number;
  wrapperBorderRadius?: number;
  borderRadius?: number;
  /** Row height and header height follow from the spacing (in px), as in AG Grid. */
  spacing?: number;
  /** Rows taller or shorter than the spacing would give (px). */
  rowVerticalPaddingScale?: number;
}

/** A theme part (AG Grid Theming API createPart / colorScheme… / iconSet…): parameters and CSS for one feature. */
export interface ThemePart {
  readonly kind: 'aurum-theme-part';
  /** Parts with the same feature replace each other (one colour scheme, one icon set…). */
  readonly feature: string;
  readonly params?: ThemeParams;
  /** CSS for this theme; it is scoped to grids using the theme (CSS nesting), so plain selectors are fine. */
  readonly css?: string;
  /** Colour scheme parts: the base surfaces and text colours to start from. */
  readonly scheme?: Partial<ThemeTokens>;
}

export function createPart(def: { feature?: string; params?: ThemeParams; css?: string | (() => string) } = {}): ThemePart {
  return { kind: 'aurum-theme-part', feature: def.feature ?? `custom-${++partSeq}`, params: def.params, css: typeof def.css === 'function' ? def.css() : def.css };
}
let partSeq = 0;

export interface GridTheme {
  readonly kind: 'aurum-theme';
  readonly name: string;
  readonly tokens: ThemeTokens;
  /** The parts added with withPart(), in order. */
  readonly parts: readonly ThemePart[];
  /** The CSS of the parts, scoped to this theme's grids. */
  readonly css: string;
  /** A new theme with this part (replacing any part for the same feature). */
  withPart(part: ThemePart | (() => ThemePart)): GridTheme;
  /** A new theme without the part for this feature. */
  withoutPart(feature: string): GridTheme;
  /** A new theme with these parameters changed (the original is untouched). */
  withParams(params: ThemeParams, name?: string): GridTheme;
  /** Same theme for a light or dark colour scheme: picks the matching built-in base colours. */
  withScheme(scheme: 'light' | 'dark'): GridTheme;
}

export function isGridTheme(v: unknown): v is GridTheme {
  return !!v && typeof v === 'object' && (v as GridTheme).kind === 'aurum-theme';
}

/** Turn withParams() parameters (ours or AG Grid style) into theme tokens. */
export function themeParamsToTokens(p: ThemeParams, base: ThemeTokens): Partial<ThemeTokens> {
  const out: Partial<ThemeTokens> = {};
  for (const k of Object.keys(base) as Array<keyof ThemeTokens>) {
    if (k in p && (p as Record<string, unknown>)[k] != null && k !== 'name' && k !== 'label') (out as Record<string, unknown>)[k] = (p as Record<string, unknown>)[k];
  }
  const set = <K extends keyof ThemeTokens>(k: K, v: ThemeTokens[K] | undefined) => {
    if (v != null && (v as unknown) !== '') out[k] = v;
  };
  set('accent', p.accentColor);
  set('focus', p.accentColor);
  set('bg', p.backgroundColor);
  set('rowBg', p.backgroundColor);
  set('popupBg', p.backgroundColor);
  set('inputBg', p.backgroundColor);
  set('fg', p.foregroundColor ?? p.textColor);
  set('border', p.borderColor);
  set('headerBg', p.headerBackgroundColor);
  set('headerFg', p.headerTextColor);
  set('rowAltBg', p.oddRowBackgroundColor);
  set('rowHoverBg', p.rowHoverColor);
  set('selectedBg', p.selectedRowBackgroundColor);
  set('rangeBg', p.rangeSelectionBackgroundColor);
  if (p.fontFamily != null) set('font', Array.isArray(p.fontFamily) ? p.fontFamily.map((f) => (/\s/.test(f) && !/^["']/.test(f) ? `"${f}"` : f)).join(', ') : p.fontFamily);
  set('radius', p.wrapperBorderRadius ?? p.borderRadius);
  if (p.spacing != null && p.rowHeight == null) set('rowHeight', Math.round(p.spacing * 4.25 * (p.rowVerticalPaddingScale ?? 1)));
  if (p.spacing != null && p.headerHeight == null) set('headerHeight', Math.round(p.spacing * 5));
  return out;
}

/**
 * Scope CSS to one theme's grids: each selector gets the scope in front (or in place of "&"), inside @media /
 * @supports blocks too. Plain CSS in, plain CSS out (no nesting needed in the browser).
 */
export function scopeCss(css: string, scope: string): string {
  let out = '';
  let i = 0;
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    const head = src.slice(i, open).trim();
    // the matching close brace
    let depth = 1;
    let j = open + 1;
    while (j < src.length && depth) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') depth--;
      j++;
    }
    const body = src.slice(open + 1, j - 1);
    if (/^@(media|supports|container|layer)\b/.test(head)) out += `${head} {\n${scopeCss(body, scope)}\n}\n`;
    else if (head.startsWith('@')) out += `${head} {${body}}\n`;
    else if (head) {
      const sel = head.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (x.includes('&') ? x.replace(/&/g, scope) : `${scope} ${x}`)).join(', ');
      out += `${sel} {${body}}\n`;
    }
    i = j;
  }
  return out.trim();
}

/** Make a theme object from a built-in theme name, tokens, or another theme. */
export function createTheme(base: string | ThemeTokens | GridTheme = 'light', name?: string, parts: readonly ThemePart[] = isGridTheme(base) ? base.parts : []): GridTheme {
  const tokens: ThemeTokens = isGridTheme(base) ? { ...base.tokens } : typeof base === 'string' ? { ...(THEMES[base] ?? THEMES.light) } : { ...base };
  if (name) tokens.name = name;
  const scope = `[data-agr-theme="${tokens.name.replace(/["\\]/g, '')}"]`;
  const theme: GridTheme = {
    kind: 'aurum-theme',
    name: tokens.name,
    tokens: Object.freeze(tokens) as ThemeTokens,
    parts,
    css: parts.filter((p) => p.css).map((p) => scopeCss(p.css!, scope)).join('\n'),
    withParams(params: ThemeParams, newName?: string) {
      // AG Grid's second argument is a theme mode ('light' / 'dark'): that picks the colour scheme
      if (newName === 'light' || newName === 'dark') return theme.withScheme(newName).withParams(params);
      const next = { ...tokens, ...themeParamsToTokens(params, tokens) };
      next.name = newName ?? `${tokens.name}-custom`;
      next.label = newName ?? tokens.label;
      return createTheme(next, undefined, parts);
    },
    withPart(p: ThemePart | (() => ThemePart)) {
      const part = typeof p === 'function' ? p() : p;
      let next: ThemeTokens = { ...tokens };
      if (part.scheme) next = { ...next, ...part.scheme };
      if (part.params) next = { ...next, ...themeParamsToTokens(part.params, next) };
      next.name = `${tokens.name}-${part.feature}`;
      return createTheme(next, undefined, [...parts.filter((x) => x.feature !== part.feature), part]);
    },
    withoutPart(feature: string) {
      return createTheme({ ...tokens, name: `${tokens.name}-no-${feature}` }, undefined, parts.filter((x) => x.feature !== feature));
    },
    withScheme(scheme: 'light' | 'dark') {
      if (tokens.scheme === scheme) return theme;
      const other = scheme === 'dark' ? THEMES.dark : THEMES.light;
      // keep the fonts, sizes and accent; take the other scheme's surfaces and text colours
      return createTheme({ ...other, accent: tokens.accent, font: tokens.font, fontSize: tokens.fontSize, rowHeight: tokens.rowHeight, headerHeight: tokens.headerHeight, radius: tokens.radius, name: `${tokens.name}-${scheme}`, label: tokens.label }, undefined, parts);
    },
  };
  return theme;
}

export const themeAurum = createTheme('aurum');
export const themeIvory = createTheme('ivory');
export const themeLight = createTheme('light');
export const themeDark = createTheme('dark');
export const themeMaterial = createTheme('material');
export const themeFluent = createTheme('fluent');
export const themeBootstrap = createTheme('bootstrap');
export const themeHighContrast = createTheme('high-contrast');
export const themeNeumorphism = createTheme('neumorphism');
export const themeLiquidGlass = createTheme('liquid-glass');
export const themeClaymorphism = createTheme('claymorphism');
/** For code moving from AG Grid: our nearest built-in looks (not pixel copies of AG Grid's themes). */
export const themeQuartz = createTheme('light', 'quartz');
export const themeAlpine = createTheme('light', 'alpine');
export const themeBalham = createTheme(THEMES.light, 'balham').withParams({ rowHeight: 28, headerHeight: 32, fontSize: 12 }, 'balham');

/* ---------------- AG Grid's built-in theme parts ---------------- */

const SURFACES = ['scheme', 'bg', 'fg', 'muted', 'rowBg', 'rowAltBg', 'rowHoverBg', 'headerBg', 'headerFg', 'border', 'selectedBg', 'popupBg', 'inputBg', 'danger', 'success', 'warning'] as const;
const surfacesOf = (t: ThemeTokens, over: Partial<ThemeTokens> = {}): Partial<ThemeTokens> => ({ ...Object.fromEntries(SURFACES.map((k) => [k, t[k]])), ...over });
const scheme = (feature: string, s: Partial<ThemeTokens>): ThemePart => ({ kind: 'aurum-theme-part', feature, scheme: s });

export const colorSchemeLight = scheme('colorScheme', surfacesOf(THEMES.light));
export const colorSchemeLightWarm = scheme('colorScheme', surfacesOf(THEMES.light, { bg: '#fefdfb', rowBg: '#fefdfb', rowAltBg: '#f8f5ef', rowHoverBg: '#f2ede3', headerBg: '#f6f2ea', border: '#e6dfd2', fg: '#24211d', muted: '#6a6259', popupBg: '#fefdfb', inputBg: '#ffffff' }));
export const colorSchemeLightCold = scheme('colorScheme', surfacesOf(THEMES.light, { bg: '#f9fbfd', rowBg: '#ffffff', rowAltBg: '#f2f6fa', rowHoverBg: '#e8f0f8', headerBg: '#eef3f8', border: '#d8e1ea', fg: '#1b2430', muted: '#566373', popupBg: '#ffffff', inputBg: '#ffffff' }));
export const colorSchemeDark = scheme('colorScheme', surfacesOf(THEMES.dark));
export const colorSchemeDarkWarm = scheme('colorScheme', surfacesOf(THEMES.dark, { bg: '#1d1b18', rowBg: '#211f1b', rowAltBg: '#262420', rowHoverBg: '#2f2c27', headerBg: '#2a2723', border: '#3a3630', fg: '#ece7de', muted: '#b0a898', popupBg: '#2a2723', inputBg: '#1a1916' }));
export const colorSchemeDarkBlue = scheme('colorScheme', surfacesOf(THEMES.dark, { bg: '#1f2836', rowBg: '#1f2836', rowAltBg: '#243042', rowHoverBg: '#2b394f', headerBg: '#253144', border: '#34435b', fg: '#e8eef7', muted: '#a3b1c6', popupBg: '#253144', inputBg: '#1a2230' }));
/** Light or dark following the page: prefers-color-scheme, or data-ag-theme-mode="dark" on a parent. */
export const colorSchemeVariable: ThemePart = {
  kind: 'aurum-theme-part',
  feature: 'colorScheme',
  css: (() => {
    const d = THEMES.dark;
    const vars = `--agr-bg:${d.bg}!important;--agr-fg:${d.fg}!important;--agr-muted:${d.muted}!important;--agr-row-bg:${d.rowBg}!important;--agr-row-alt-bg:${d.rowAltBg}!important;--agr-row-hover-bg:${d.rowHoverBg}!important;--agr-header-bg:${d.headerBg}!important;--agr-header-fg:${d.headerFg}!important;--agr-border:${d.border}!important;--agr-selected-bg:${d.selectedBg}!important;--agr-popup-bg:${d.popupBg}!important;--agr-input-bg:${d.inputBg}!important;color-scheme:dark;`;
    return `:where([data-ag-theme-mode="dark"]) & { ${vars} }\n@media (prefers-color-scheme: dark) { :where(:not([data-ag-theme-mode="light"])) & { ${vars} } }`;
  })(),
};
const iconSet = (strokeWidth: number, extra = ''): ThemePart => ({ kind: 'aurum-theme-part', feature: 'iconSet', css: `.agr-icon path { stroke-width: ${strokeWidth}; }${extra}` });
export const iconSetQuartzLight = iconSet(1.25);
export const iconSetQuartzRegular = iconSet(1.75);
export const iconSetQuartzBold = iconSet(2.5);
export const iconSetQuartz = (opts: { strokeWidth?: number } = {}) => iconSet(opts.strokeWidth ?? 1.75);
export const iconSetAlpine = iconSet(2.25);
export const iconSetMaterial = iconSet(2.5, ' .agr-icon path { stroke-linecap: square; stroke-linejoin: miter; }');
export const iconSetBalham = iconSet(1.5);
/**
 * Your own icons (AG Grid iconOverrides): type 'image' takes { iconName: { url } | { svg } }; type 'font' takes
 * { iconName: 'character' } with a font family. Icon names are this grid's (chevronDown, filter, menu, sortAsc…).
 */
export function iconOverrides(o: { type: 'image'; icons: Record<string, { url?: string; svg?: string }>; mask?: boolean } | { type: 'font'; family?: string; weight?: string | number; color?: string; icons: Record<string, string> }): ThemePart {
  const rules: string[] = [];
  for (const [name, v] of Object.entries(o.icons)) {
    const sel = `.agr-icon-${name.replace(/[^\w-]/g, '')}`;
    if (o.type === 'image') {
      const img = typeof v === 'object' && v ? (v.url ? `url(${JSON.stringify(v.url)})` : v.svg ? `url("data:image/svg+xml,${encodeURIComponent(v.svg)}")` : '') : '';
      if (!img) continue;
      rules.push(o.mask
        ? `${sel} path { display: none; } ${sel} { background-color: currentColor; mask: ${img} center / contain no-repeat; -webkit-mask: ${img} center / contain no-repeat; }`
        : `${sel} path { display: none; } ${sel} { background: ${img} center / contain no-repeat; }`);
    } else {
      rules.push(`${sel} path { display: none; } ${sel} { overflow: visible; } ${sel}::after { content: ${JSON.stringify(String(v))}; }`);
      rules.push(`svg${sel} { display: none; }`);
    }
  }
  const font = o.type === 'font' ? `.agr-icon { font-family: ${o.family ?? 'inherit'}; ${o.weight != null ? `font-weight: ${o.weight};` : ''} ${o.color ? `color: ${o.color};` : ''} }` : '';
  return { kind: 'aurum-theme-part', feature: `iconOverrides-${++partSeq}`, css: font + rules.join('\n') };
}
/** Input, checkbox, tab and button styles (AG Grid parts with the same names). */
export const inputStyleBase = createPart({ feature: 'inputStyle', css: '.agr-input { border-radius: 4px; }' });
export const inputStyleBordered = createPart({ feature: 'inputStyle', css: '.agr-input { border: 1px solid var(--agr-border); border-radius: 4px; }' });
export const inputStyleUnderlined = createPart({ feature: 'inputStyle', css: '.agr-input { border: 0; border-bottom: 2px solid var(--agr-border); border-radius: 0; background: transparent; } .agr-input:focus { border-bottom-color: var(--agr-accent); }' });
export const checkboxStyleDefault = createPart({ feature: 'checkboxStyle', css: 'input[type="checkbox"] { accent-color: var(--agr-accent); }' });
export const tabStyleBase = createPart({ feature: 'tabStyle', css: '' });
export const tabStyleQuartz = createPart({ feature: 'tabStyle', css: '[role="tab"][aria-selected="true"] { box-shadow: inset 0 -2px 0 var(--agr-accent); }' });
export const tabStyleMaterial = createPart({ feature: 'tabStyle', css: '[role="tab"][aria-selected="true"] { box-shadow: inset 0 -2px 0 var(--agr-accent); color: var(--agr-accent); }' });
export const tabStyleAlpine = createPart({ feature: 'tabStyle', css: '[role="tab"][aria-selected="true"] { box-shadow: inset 0 -2px 0 var(--agr-accent); background: var(--agr-bg); }' });
export const tabStyleRolodex = createPart({ feature: 'tabStyle', css: '[role="tab"] { border: 1px solid var(--agr-border); border-bottom: 0; border-radius: 6px 6px 0 0; } [role="tab"][aria-selected="true"] { background: var(--agr-bg); }' });
export const buttonStyleBase = createPart({ feature: 'buttonStyle', css: '' });
export const buttonStyleQuartz = createPart({ feature: 'buttonStyle', css: '.agr-btn { border-radius: 6px; }' });
export const buttonStyleAlpine = createPart({ feature: 'buttonStyle', css: '.agr-btn { border-radius: 3px; text-transform: none; }' });
export const buttonStyleBalham = createPart({ feature: 'buttonStyle', css: '.agr-btn { border-radius: 2px; }' });
export const columnDropStyleBordered = createPart({ feature: 'columnDropStyle', css: '.agr-group-panel { border: 1px dashed var(--agr-border); border-radius: 4px; }' });
export const columnDropStylePlain = createPart({ feature: 'columnDropStyle', css: '.agr-group-panel { border: 0; }' });
export const styleMaterial = createPart({ feature: 'style', params: { borderRadius: 4 }, css: '.agr-header-cell { font-weight: 500; }' });
