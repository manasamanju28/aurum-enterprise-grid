import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { THEMES, applyThemeVars, type ThemeTokens } from '@aurum-grid/core';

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

function readStored(): string {
  try {
    const v = localStorage.getItem('aurum-grid-demo.theme');
    return v && THEMES[v] ? v : 'aurum';
  } catch {
    return 'aurum';
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState(readStored);
  const [custom, setCustom] = useState<ThemeTokens | null>(null);
  const tokens = useMemo(() => custom ?? baseTokens(name), [custom, name]);
  useEffect(() => {
    // CSS custom properties on <html> are the single source of truth for the shell, charts and dashboards.
    applyThemeVars(document.documentElement, tokens);
    document.documentElement.dataset.scheme = tokens.scheme;
    try {
      localStorage.setItem('aurum-grid-demo.theme', name);
    } catch {
      /* storage unavailable */
    }
  }, [tokens, name]);
  const value = useMemo<ThemeCtx>(() => ({
    name, tokens, custom: !!custom,
    setTheme: (n) => {
      setCustom(null);
      setName(n);
    },
    setCustom,
  }), [name, tokens, custom]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useTheme outside ThemeProvider');
  return c;
}
