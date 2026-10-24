import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { registerEnterprise } from '@a-grid/enterprise';
import { LicenseManager, THEMES, THEME_NAMES } from '@a-grid/core';
import '@a-grid/core/styles.css';
import '@a-grid/enterprise/styles.css';
import '@a-grid/charts/styles.css';
import '@a-grid/gantt/styles.css';
import './styles.css';
import emblem from './assets/emblem.png';
import { ThemeProvider, useTheme } from './theme';
import { Field } from './components';
import TradesPage from './pages/Trades';
import DashboardPage from './pages/Dashboard';
import PeoplePage from './pages/People';
import AiLabPage from './pages/AiLab';
import ThemeStudioPage from './pages/ThemeStudio';
import FeaturesPage from './pages/Features';
import GanttPage from './pages/Gantt';
import LicensePage from './pages/License';

registerEnterprise();
// The hosted single-file preview runs in a sandbox that blocks print dialogs.
if (import.meta.env.MODE === 'single') document.documentElement.dataset.preview = '1';

const ROUTES: Array<{ path: string; label: string; Component: ComponentType }> = [
  { path: 'trades', label: 'Trades', Component: TradesPage },
  { path: 'dashboard', label: 'Dashboard', Component: DashboardPage },
  { path: 'people', label: 'People', Component: PeoplePage },
  { path: 'ai', label: 'AI Lab', Component: AiLabPage },
  { path: 'themes', label: 'Theme Studio', Component: ThemeStudioPage },
  { path: 'features', label: 'Features', Component: FeaturesPage },
  { path: 'gantt', label: 'Gantt', Component: GanttPage },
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
        <a className="brand" href="#/trades" aria-label="A Grid home">
          <img src={emblem} alt="" width={40} height={40} />
          <span className="brand-word">A&nbsp;Grid</span>
        </a>
        <nav className="app-nav" aria-label="Demo pages">
          {ROUTES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} aria-current={r === current ? 'page' : undefined}>{r.label}</a>
          ))}
        </nav>
        <div className="app-header-tools">
          <Field label="Theme:" className="theme-field">
            {(id) => (
              <select id={id} className="control" value={custom ? '__custom' : name} onChange={(e) => setTheme(e.target.value)} data-testid="app-theme">
                {custom && <option value="__custom">Custom (Theme Studio)</option>}
                {THEME_NAMES.map((t) => <option key={t} value={t}>{THEMES[t].label}</option>)}
              </select>
            )}
          </Field>
          <LicenseBadge />
        </div>
      </header>
      <div className="gilt-rule" aria-hidden="true"><span /></div>
      <main id="main" tabIndex={-1} className="app-main">
        <current.Component key={current.path} />
      </main>
      <footer className="app-footer">
        <span>A Grid Enterprise Data Grid · v0.1.0</span>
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
      <Shell />
    </ThemeProvider>
  </StrictMode>,
);
