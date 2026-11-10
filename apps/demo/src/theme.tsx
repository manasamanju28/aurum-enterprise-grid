import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { THEMES, applyThemeVars, type ThemeTokens } from '@aurum-grid/core';
import { readPref, writePref } from './prefs';

export const BRAND_FONT = `"Hanken Grotesk", "Inter", "Segoe UI", system-ui, sans-serif`;

export function baseTokens(name: string): ThemeTokens {
  const t = THEMES[name] ?? THEMES.aurum;
  return name === 'aurum' || name === 'ivory' ? { ...t, font: BRAND_FONT } : { ...t };
}

interface ThemeCtx {
  name: string;
  tokens: ThemeTokens;
  setTheme: (name: string) => void;
  /** Apply a custom token set (from Theme Studio) to the whole app. */
  setCustom: (tokens: ThemeTokens | null) => void;
  custom: boolean;
}

const Ctx = createContext<ThemeCtx | null>(null);

/** First-time visitors see the light brand theme; a theme is remembered only once someone picks one. */
export const DEFAULT_THEME = 'ivory';

function readStored(): string {
  const v = readPref<string>('theme', '', (x): x is string => typeof x === 'string');
  if (v && THEMES[v]) return v;
  // earlier versions stored the theme under another key; keep the visitor's choice
  try {
    // Older versions saved the dark default on every first visit, so only a different theme
    // proves the visitor chose it.
    const legacy = localStorage.getItem('aurum-grid-demo.theme');
    if (legacy && legacy !== 'aurum' && THEMES[legacy]) return legacy;
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_THEME;
}

const isTokens = (v: unknown): v is ThemeTokens => !!v && typeof v === 'object' && typeof (v as ThemeTokens).bg === 'string' && typeof (v as ThemeTokens).fg === 'string';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState(readStored);
  const [custom, setCustom] = useState<ThemeTokens | null>(() => readPref<ThemeTokens | null>('theme-custom', null, isTokens));
  const tokens = useMemo(() => custom ?? baseTokens(name), [custom, name]);
  useEffect(() => {
    // CSS custom properties on <html> are the single source of truth for the shell, charts and dashboards.
    applyThemeVars(document.documentElement, tokens);
    document.documentElement.dataset.scheme = tokens.scheme;
  }, [tokens]);
  const value = useMemo<ThemeCtx>(() => ({
    name, tokens, custom: !!custom,
    setTheme: (n) => {
      setCustom(null);
      setName(n);
      writePref('theme', n);
      writePref('theme-custom', null);
    },
    setCustom: (t) => {
      setCustom(t);
      writePref('theme-custom', t);
    },
  }), [name, tokens, custom]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTheme outside ThemeProvider');
  return c;
}
