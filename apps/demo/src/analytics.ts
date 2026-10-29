/**
 * Privacy-first product analytics for the website.
 *  · Nothing is sent unless VITE_ANALYTICS_ENDPOINT is set AND the visitor accepts the consent banner.
 *  · Browser "Global Privacy Control" / Do Not Track are honoured as a refusal.
 *  · Only page names, feature names and element ids are recorded — never cell values, search text,
 *    prompts, emails or anything typed by the visitor. A random per-tab id groups a visit; no cookies.
 *  · Events are also kept in memory for this tab so the "Usage insights" page can show them live.
 */
import { createElement as h, useEffect, useState } from 'react';
import { safeHttpsUrl } from './site-config';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const ANALYTICS_ENDPOINT = safeHttpsUrl(env.VITE_ANALYTICS_ENDPOINT);
const CONSENT_KEY = 'aurum-demo.analytics-consent';

export interface AnalyticsEvent { name: string; at: number; page: string; props?: Record<string, string | number | boolean> }
type Consent = 'granted' | 'denied' | null;

const local: AnalyticsEvent[] = [];
const listeners = new Set<(e: AnalyticsEvent[]) => void>();
let queue: AnalyticsEvent[] = [];
let page = 'trades';

const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
};
const privacySignal = () => {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean; doNotTrack?: string };
  return n.globalPrivacyControl === true || n.doNotTrack === '1';
};
export function getConsent(): Consent {
  if (privacySignal()) return 'denied';
  const v = store.get(CONSENT_KEY);
  return v === 'granted' || v === 'denied' ? v : null;
}
export function setConsent(v: 'granted' | 'denied') {
  store.set(CONSENT_KEY, v);
  window.dispatchEvent(new CustomEvent('aurum-demo:consent'));
  if (v === 'denied') queue = [];
}

const session = (() => {
  try {
    const k = 'aurum-demo.session';
    const v = sessionStorage.getItem(k) ?? crypto.getRandomValues(new Uint32Array(2)).join('');
    sessionStorage.setItem(k, v);
    return v;
  } catch {
    return 'anon';
  }
})();

function flush() {
  if (!queue.length || !ANALYTICS_ENDPOINT || getConsent() !== 'granted') return;
  const body = JSON.stringify({ session, events: queue.splice(0, 50) });
  const ok = navigator.sendBeacon?.(ANALYTICS_ENDPOINT, new Blob([body], { type: 'application/json' }));
  if (!ok) void fetch(ANALYTICS_ENDPOINT, { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: true, credentials: 'omit' }).catch(() => {});
}
setInterval(flush, 5000);
addEventListener('pagehide', flush);

/** Record an event. Props must be small, non-personal values (names, counts, ids). */
export function track(name: string, props?: AnalyticsEvent['props']) {
  const e: AnalyticsEvent = { name: name.slice(0, 60), at: Date.now(), page, props };
  local.push(e);
  if (local.length > 1000) local.shift();
  listeners.forEach((l) => l(local));
  if (ANALYTICS_ENDPOINT && getConsent() === 'granted') queue.push(e);
}
export function trackPage(path: string) {
  page = path;
  track('page_view', { page: path });
}

/** Clicks on elements that carry a data-testid are tracked by id only (never by their text). */
document.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-testid]');
  if (el) track('ui_click', { id: el.dataset.testid!.slice(0, 40) });
}, true);

export function useAnalyticsEvents(): AnalyticsEvent[] {
  const [events, setEvents] = useState<AnalyticsEvent[]>(() => local.slice());
  useEffect(() => {
    const on = (e: AnalyticsEvent[]) => setEvents(e.slice());
    listeners.add(on);
    return () => void listeners.delete(on);
  }, []);
  return events;
}

/** Shown only when an analytics endpoint is configured and the visitor hasn't chosen yet. */
export function ConsentBanner() {
  const [consent, setC] = useState<Consent>(getConsent);
  useEffect(() => {
    const on = () => setC(getConsent());
    window.addEventListener('aurum-demo:consent', on);
    return () => window.removeEventListener('aurum-demo:consent', on);
  }, []);
  if (!ANALYTICS_ENDPOINT || consent !== null) return null;
  return h('div', { className: 'consent', role: 'region', 'aria-label': 'Analytics consent', 'data-testid': 'consent' },
    h('p', null, h('strong', null, 'Help us improve Aurum Grid. '),
      'May we record which pages and features you use? We never record your data, what you type or who you are, and use no cookies.'),
    h('div', { className: 'toolbar' },
      h('button', { type: 'button', className: 'btn btn-ghost', onClick: () => setConsent('denied') }, 'No thanks'),
      h('button', { type: 'button', className: 'btn btn-primary', onClick: () => setConsent('granted') }, 'Allow analytics')),
  );
}
