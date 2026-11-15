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
  },
  ivory: {
    name: 'ivory', label: 'Ivory (brand light)', scheme: 'light',
    bg: '#fbf8f1', fg: '#22201a', muted: '#696254',
    rowBg: '#fffdf8', rowAltBg: '#f7f2e6', rowHoverBg: '#f1e8d2',
    headerBg: '#f3ecdb', headerFg: '#5a4510', border: '#e3d9c2',
    accent: '#7c5f10', accentFg: '#ffffff', selectedBg: '#efe0b4', rangeBg: 'rgba(138,106,18,0.14)',
    focus: '#7c5f10', danger: '#b42318', success: '#1b713e', warning: '#8a5a00',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
  },
  light: {
    name: 'light', label: 'Light', scheme: 'light',
    bg: '#ffffff', fg: '#1f2328', muted: '#5b636e',
    rowBg: '#ffffff', rowAltBg: '#f6f8fa', rowHoverBg: '#eef3f9',
    headerBg: '#f3f5f8', headerFg: '#1f2328', border: '#dde2e8',
    accent: '#2457c5', accentFg: '#ffffff', selectedBg: '#dce7fb', rangeBg: 'rgba(36,87,197,0.12)',
    focus: '#2457c5', danger: '#b42318', success: '#187633', warning: '#9a6700',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
  },
  dark: {
    name: 'dark', label: 'Dark', scheme: 'dark',
    bg: '#14171c', fg: '#e6e9ee', muted: '#9aa4b2',
    rowBg: '#181c22', rowAltBg: '#1c2128', rowHoverBg: '#232a33',
    headerBg: '#1f242c', headerFg: '#f0f3f7', border: '#2c333d',
    accent: '#6ea8fe', accentFg: '#0b1220', selectedBg: '#21324d', rangeBg: 'rgba(110,168,254,0.18)',
    focus: '#8fbcff', danger: '#ff7b72', success: '#56d364', warning: '#e3b341',
    popupBg: '#1f242c', inputBg: '#12151a', font: SANS, fontSize: 13, rowHeight: 34, headerHeight: 40, radius: 6,
  },
  material: {
    name: 'material', label: 'Material', scheme: 'light',
    bg: '#ffffff', fg: '#212121', muted: '#616161',
    rowBg: '#ffffff', rowAltBg: '#fafafa', rowHoverBg: '#f3e5f5',
    headerBg: '#ffffff', headerFg: '#4a148c', border: '#e0e0e0',
    accent: '#6a1b9a', accentFg: '#ffffff', selectedBg: '#ede7f6', rangeBg: 'rgba(106,27,154,0.12)',
    focus: '#6a1b9a', danger: '#c62828', success: '#2c7730', warning: '#8d5b00',
    popupBg: '#ffffff', inputBg: '#ffffff', font: `Roboto, ${SANS}`, fontSize: 13, rowHeight: 42, headerHeight: 48, radius: 4,
  },
  fluent: {
    name: 'fluent', label: 'Fluent', scheme: 'light',
    bg: '#faf9f8', fg: '#201f1e', muted: '#605e5c',
    rowBg: '#ffffff', rowAltBg: '#faf9f8', rowHoverBg: '#f3f2f1',
    headerBg: '#f3f2f1', headerFg: '#201f1e', border: '#e1dfdd',
    accent: '#0f6aba', accentFg: '#ffffff', selectedBg: '#deecf9', rangeBg: 'rgba(15,108,189,0.12)',
    focus: '#0f6aba', danger: '#a4262c', success: '#107a10', warning: '#8a5300',
    popupBg: '#ffffff', inputBg: '#ffffff', font: `"Segoe UI Variable", "Segoe UI", ${SANS}`, fontSize: 13, rowHeight: 36, headerHeight: 42, radius: 4,
  },
  bootstrap: {
    name: 'bootstrap', label: 'Bootstrap', scheme: 'light',
    bg: '#ffffff', fg: '#212529', muted: '#5d646b',
    rowBg: '#ffffff', rowAltBg: '#f8f9fa', rowHoverBg: '#e9ecef',
    headerBg: '#212529', headerFg: '#ffffff', border: '#dee2e6',
    accent: '#025add', accentFg: '#ffffff', selectedBg: '#cfe2ff', rangeBg: 'rgba(13,110,253,0.12)',
    focus: '#0a58ca', danger: '#b02a37', success: '#146c43', warning: '#8a6100',
    popupBg: '#ffffff', inputBg: '#ffffff', font: SANS, fontSize: 14, rowHeight: 38, headerHeight: 42, radius: 6,
  },
  'high-contrast': {
    name: 'high-contrast', label: 'High contrast', scheme: 'dark',
    bg: '#000000', fg: '#ffffff', muted: '#e0e0e0',
    rowBg: '#000000', rowAltBg: '#0d0d0d', rowHoverBg: '#1f1f1f',
    headerBg: '#000000', headerFg: '#ffff00', border: '#ffffff',
    accent: '#ffff00', accentFg: '#000000', selectedBg: '#00366b', rangeBg: 'rgba(0,255,255,0.25)',
    focus: '#00ffff', danger: '#ff7373', success: '#5cff5c', warning: '#ffd400',
    popupBg: '#000000', inputBg: '#000000', font: SANS, fontSize: 14, rowHeight: 38, headerHeight: 42, radius: 0,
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
export function themeToCssVars(t: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v, unit] of VAR_MAP) out[v] = `${t[k]}${unit}`;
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

export interface GridTheme {
  readonly kind: 'aurum-theme';
  readonly name: string;
  readonly tokens: ThemeTokens;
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

/** Make a theme object from a built-in theme name, tokens, or another theme. */
export function createTheme(base: string | ThemeTokens | GridTheme = 'light', name?: string): GridTheme {
  const tokens: ThemeTokens = isGridTheme(base) ? { ...base.tokens } : typeof base === 'string' ? { ...(THEMES[base] ?? THEMES.light) } : { ...base };
  if (name) tokens.name = name;
  const theme: GridTheme = {
    kind: 'aurum-theme',
    name: tokens.name,
    tokens: Object.freeze(tokens) as ThemeTokens,
    withParams(params: ThemeParams, newName?: string) {
      const next = { ...tokens, ...themeParamsToTokens(params, tokens) };
      next.name = newName ?? `${tokens.name}-custom`;
      next.label = newName ?? tokens.label;
      return createTheme(next);
    },
    withScheme(scheme: 'light' | 'dark') {
      if (tokens.scheme === scheme) return theme;
      const other = scheme === 'dark' ? THEMES.dark : THEMES.light;
      // keep the fonts, sizes and accent; take the other scheme's surfaces and text colours
      return createTheme({ ...other, accent: tokens.accent, font: tokens.font, fontSize: tokens.fontSize, rowHeight: tokens.rowHeight, headerHeight: tokens.headerHeight, radius: tokens.radius, name: `${tokens.name}-${scheme}`, label: tokens.label });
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
/** For code moving from AG Grid: our nearest built-in looks (not pixel copies of AG Grid's themes). */
export const themeQuartz = createTheme('light', 'quartz');
export const themeAlpine = createTheme('light', 'alpine');
export const themeBalham = createTheme(THEMES.light, 'balham').withParams({ rowHeight: 28, headerHeight: 32, fontSize: 12 }, 'balham');
