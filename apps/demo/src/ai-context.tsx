import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createGatewayProvider, validateEndpoint, type LlmProvider, type ContextPolicy } from '@aurum-grid/ai';

/** A secure gateway the user configured: their own server that holds model keys. */
export interface GatewayEntry {
  id: string;
  name: string;
  endpoint: string;
  /** Share up to 3 redacted sample values per text field (off by default). */
  shareSamples: boolean;
}

interface AiState {
  activeId: string; // 'local' or a gateway id
  gateways: GatewayEntry[];
  provider: LlmProvider | null;
  policy: ContextPolicy;
  activeLabel: string;
  setActive: (id: string) => void;
  addGateway: (g: Omit<GatewayEntry, 'id'>) => { ok: true } | { ok: false; error: string };
  removeGateway: (id: string) => void;
  /** Markdown for the current page (used by Copy Markdown / Open in Claude). */
  getPageMarkdown: () => string;
  registerPageMarkdown: (fn: (() => string) | null) => void;
}

const Ctx = createContext<AiState | null>(null);
const KEY = 'aurum-grid-demo.ai';

function load(): { activeId: string; gateways: GatewayEntry[] } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.gateways)) {
      const gateways = (v.gateways as GatewayEntry[]).filter((g) => g && typeof g.endpoint === 'string' && validateEndpoint(g.endpoint).ok).slice(0, 5);
      return { activeId: gateways.some((g) => g.id === v.activeId) ? v.activeId : 'local', gateways };
    }
  } catch {
    /* storage unavailable */
  }
  return { activeId: 'local', gateways: [] };
}

/** Generic page → Markdown (headings, paragraphs, lists, small tables, status text). */
export function domToMarkdown(root: HTMLElement | null): string {
  if (!root) return '';
  const out: string[] = [];
  const walk = (el: Element) => {
    if ((el as HTMLElement).hidden || el.getAttribute('aria-hidden') === 'true') return;
    const tag = el.tagName.toLowerCase();
    if (el.classList.contains('agr-root')) {
      const rows = el.querySelector('.agr-status-bar')?.textContent?.trim();
      const heads = [...el.querySelectorAll('.agr-header-cell .agr-header-label')].map((h) => h.textContent?.trim()).filter(Boolean);
      out.push(`_Grid with columns: ${heads.slice(0, 16).join(', ')}${rows ? ` — ${rows}` : ''}_`);
      return;
    }
    if (el.classList.contains('agc-root')) {
      const label = el.querySelector('svg')?.getAttribute('aria-label');
      if (label) out.push(`_${label}_`);
      return;
    }
    if (/^h[1-4]$/.test(tag)) {
      out.push(`${'#'.repeat(Number(tag[1]))} ${el.textContent?.trim()}`);
      return;
    }
    if (tag === 'p' || el.getAttribute('role') === 'status') {
      const t = el.textContent?.trim();
      if (t) out.push(t);
      return;
    }
    if (tag === 'li') {
      out.push(`- ${el.textContent?.trim()}`);
      return;
    }
    if (tag === 'table') {
      const rows = [...el.querySelectorAll('tr')].slice(0, 12).map((tr) => [...tr.children].map((c) => c.textContent?.trim().replace(/\|/g, '/') ?? ''));
      if (rows.length) {
        out.push(`| ${rows[0].join(' | ')} |`, `| ${rows[0].map(() => '---').join(' | ')} |`, ...rows.slice(1).map((r) => `| ${r.join(' | ')} |`));
      }
      return;
    }
    if (['script', 'style', 'button', 'select', 'input', 'textarea', 'svg', 'nav'].includes(tag)) return;
    for (const c of el.children) walk(c);
  };
  walk(root);
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').slice(0, 20_000);
}

export function AiProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(load);
  const pageMd = useRef<(() => string) | null>(null);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage unavailable */
    }
  }, [state]);
  const active = state.gateways.find((g) => g.id === state.activeId) ?? null;
  const policy = useMemo<ContextPolicy>(() => ({ samplesPerField: active?.shareSamples ? 3 : 0 }), [active]);
  const provider = useMemo<LlmProvider | null>(() => {
    if (!active) return null;
    try {
      return createGatewayProvider({ name: active.name, endpoint: active.endpoint, timeoutMs: 25_000 }, policy);
    } catch {
      return null;
    }
  }, [active, policy]);
  const getPageMarkdown = useCallback(() => {
    const main = document.getElementById('main');
    const custom = pageMd.current?.();
    const generic = domToMarkdown(main);
    return [custom, generic].filter(Boolean).join('\n\n');
  }, []);
  const value = useMemo<AiState>(() => ({
    activeId: active ? active.id : 'local',
    gateways: state.gateways,
    provider,
    policy,
    activeLabel: active ? `${active.name} (secure gateway)` : 'Local rules',
    setActive: (id) => setState((s) => ({ ...s, activeId: id })),
    addGateway: (g) => {
      const v = validateEndpoint(g.endpoint);
      if (!v.ok) return v;
      const name = g.name.trim().slice(0, 40) || v.url.hostname;
      const id = `gw-${Date.now().toString(36)}`;
      setState((s) => ({ activeId: id, gateways: [...s.gateways, { id, name, endpoint: v.url.toString(), shareSamples: g.shareSamples }].slice(-5) }));
      return { ok: true };
    },
    removeGateway: (id) => setState((s) => ({ activeId: s.activeId === id ? 'local' : s.activeId, gateways: s.gateways.filter((g) => g.id !== id) })),
    getPageMarkdown,
    registerPageMarkdown: (fn) => {
      pageMd.current = fn;
    },
  }), [active, state.gateways, provider, policy, getPageMarkdown]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAi(): AiState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAi outside AiProvider');
  return c;
}

/** Let a page add its own Markdown summary (grid state, chart data) for the AI Options actions. */
export function usePageMarkdown(fn: () => string): void {
  const { registerPageMarkdown } = useAi();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    registerPageMarkdown(() => ref.current());
    return () => registerPageMarkdown(null);
  }, [registerPageMarkdown]);
}
