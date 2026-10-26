import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { registerEnterprise } from '@a-grid/enterprise';
import { LicenseManager, THEMES, THEME_NAMES, setDownloadHandler } from '@a-grid/core';
import '@a-grid/core/styles.css';
import '@a-grid/enterprise/styles.css';
import '@a-grid/charts/styles.css';
import '@a-grid/gantt/styles.css';
import './styles.css';
import emblem from './assets/emblem.png';
import { ThemeProvider, useTheme } from './theme';
import { Field } from './components';
import { Brand } from './brand';
import { AiProvider } from './ai-context';
import { ToastProvider } from './toast';
import { AiOptionsMenu } from './ai-options';
import TradesPage from './pages/Trades';
import FinanceDashboardPage from './pages/FinanceDashboard';
import PeopleDashboardPage from './pages/PeopleDashboard';
import AiLabPage from './pages/AiLab';
import ThemeStudioPage from './pages/ThemeStudio';
import FeaturesPage from './pages/Features';
import GanttPage from './pages/Gantt';
import LicensePage from './pages/License';

registerEnterprise();
// The hosted single-file preview runs in a sandbox that blocks print dialogs.
if (import.meta.env.MODE === 'single') document.documentElement.dataset.preview = '1';

/*
 * Inside a hosted preview, plain <a download> links are blocked. When the host offers a downloads
 * capability, route every grid/chart export through it (the viewer confirms each save).
 */
type HostDownloads = { save(r: { filename: string; data: Blob }): Promise<unknown> };
const host = (window as unknown as { claude?: { use?: (n: string) => Promise<HostDownloads | null> } }).claude;
const ALLOWED = /\.(csv|json|xlsx|svg|png|txt|md|html|pdf|zip)$/i;
void host?.use?.('downloads').then((dl) => {
  if (!dl) return;
  setDownloadHandler(async (name, blob) => {
    // .js / .xml aren't accepted by the host, so they are offered as text files.
    const filename = ALLOWED.test(name) ? name : `${name}.txt`;
    try {
      await dl.save({ filename, data: blob });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'declined') window.dispatchEvent(new CustomEvent('a-grid-demo:toast', { detail: { text: `Download unavailable here (${code ?? 'error'}).`, tone: 'error' } }));
    }
  });
}).catch(() => {});

const ROUTES: Array<{ path: string; label: string; Component: ComponentType }> = [
  { path: 'trades', label: 'Trade blotter', Component: TradesPage },
  { path: 'dashboard', label: 'Finance dashboard', Component: FinanceDashboardPage },
  { path: 'people', label: 'People dashboard', Component: PeopleDashboardPage },
  { path: 'ai', label: 'AI Lab', Component: AiLabPage },
  { path: 'features', label: 'Feature catalog', Component: FeaturesPage },
  { path: 'gantt', label: 'Gantt', Component: GanttPage },
  { path: 'themes', label: 'Theme builder', Component: ThemeStudioPage },
  { path: 'license', label: 'License', Component: LicensePage },
];

function useRoute(): string {
  const read = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || 'trades');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

function LicenseBadge() {
  const [status, setStatus] = useState(LicenseManager.getStatus());
  useEffect(() => {
    void LicenseManager.ready().then(setStatus);
    return LicenseManager.subscribe(setStatus);
  }, []);
  const text = status.state === 'valid' ? 'Licensed' : status.state === 'trial' ? `Trial · ${status.daysLeft} days left` : status.state === 'checking' ? 'Checking license' : 'License needed';
  return <a className={`license-badge lb-${status.state}`} href="#/license">{text}</a>;
}

function Shell() {
  const route = useRoute();
  const { name, setTheme, custom } = useTheme();
  const current = ROUTES.find((r) => r.path === route) ?? ROUTES[0];
  useEffect(() => {
    document.title = `${current.label} · A Grid`;
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [current]);
  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="app-header">
        <div className="app-header-top">
          <Brand />
          <div className="app-header-tools">
            <Field label="Theme:" className="theme-field">
              {(id) => (
                <select id={id} className="control" value={custom ? '__custom' : name} onChange={(e) => setTheme(e.target.value)} data-testid="app-theme">
                  {custom && <option value="__custom">Custom (Theme builder)</option>}
                  {THEME_NAMES.map((t) => <option key={t} value={t}>{THEMES[t].label}</option>)}
                </select>
              )}
            </Field>
            <AiOptionsMenu pageName={current.label} />
            <LicenseBadge />
          </div>
        </div>
        <nav className="app-nav" aria-label="Demo pages">
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} aria-current={r === current ? 'page' : undefined}>{r.label}</a>
          ))}
        </nav>
      </header>
      <div className="gilt-rule" aria-hidden="true"><span /></div>
      <main id="main" tabIndex={-1} className="app-main">
        <current.Component key={current.path} />
      </main>
      <footer className="app-footer">
        <span>A Grid Enterprise Data Grid · v0.2.0</span>
        <span>30-day evaluation, then $50 per developer per year.</span>
      </footer>
    </>
  );
}

// favicon from the bundled emblem (works in the single-file build too)
const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]') ?? document.head.appendChild(Object.assign(document.createElement('link'), { rel: 'icon' }));
link.href = emblem;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <ToastProvider>
        <AiProvider>
          <Shell />
        </AiProvider>
      </ToastProvider>
    </ThemeProvider>
  </StrictMode>,
);
