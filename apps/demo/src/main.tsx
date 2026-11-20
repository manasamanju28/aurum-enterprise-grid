import { StrictMode, useEffect, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { THEMES, THEME_NAMES, setDownloadHandler } from '@aurum-grid/core';
import { LicenseManager } from '@aurum-grid/enterprise';
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';
import '@aurum-grid/charts/styles.css';
import '@aurum-grid/gantt/styles.css';
import './styles.css';
import emblem from './assets/emblem.png';
import { ThemeProvider, useTheme } from './theme';
import { Field, Icon } from './components';
import { resetAllPrefs } from './prefs';
import { Brand } from './brand';
import { AiProvider } from './ai-context';
import { ToastProvider } from './toast';
import { AiOptionsMenu } from './ai-options';
import TradesPage from './pages/Trades';
import BigDataPage from './pages/BigData';
import GetStartedPage from './pages/GetStarted';
import CompatibilityPage from './pages/Compatibility';
import AccessibilityPage from './pages/Accessibility';
import FinanceDashboardPage from './pages/FinanceDashboard';
import PeopleDashboardPage from './pages/PeopleDashboard';
import AiLabPage from './pages/AiLab';
import ThemeStudioPage from './pages/ThemeStudio';
import FeaturesPage from './pages/Features';
import GanttPage from './pages/Gantt';
import PricingPage from './pages/Pricing';
import SecurityPage from './pages/Security';
import GovernancePage from './pages/Governance';
import ImportPage from './pages/ImportPage';
import InsightsPage from './pages/Insights';
import StudioPage from './pages/Studio';
import TourPage from './pages/Tour';
import { FeedbackWidget, PageHelpful } from './feedback';
import { ConsentBanner, trackPage } from './analytics';
import { SITE } from './site-config';

// `?edition=community` runs the whole site as Aurum Grid Community (no Enterprise modules), so visitors
// can see exactly what the free edition does. Not remembered: reload without it to get Enterprise back.
const COMMUNITY_PREVIEW = new URLSearchParams(location.search).get('edition') === 'community';
if (!COMMUNITY_PREVIEW) registerEnterprise();
// The evaluation watermark links to checkout (or to the pricing page when no checkout is configured).
LicenseManager.setPurchaseUrl(SITE.checkoutUrl ?? (location.protocol === 'https:' ? `${location.origin}${location.pathname}#/pricing` : null));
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
      if (code !== 'declined') window.dispatchEvent(new CustomEvent('aurum-grid-demo:toast', { detail: { text: `Download unavailable here (${code ?? 'error'}).`, tone: 'error' } }));
    }
  });
}).catch(() => {});

type Group = 'Product' | 'Live demos' | 'AI' | 'Trust' | 'Tools';
const ROUTES: Array<{ path: string; label: string; Component: ComponentType; group: Group }> = [
  { path: 'features', label: 'All features', Component: FeaturesPage, group: 'Product' },
  { path: 'tour', label: 'Product tour', Component: TourPage, group: 'Product' },
  { path: 'compatibility', label: 'Compatibility', Component: CompatibilityPage, group: 'Product' },
  { path: 'get-started', label: 'Get started', Component: GetStartedPage, group: 'Product' },
  { path: 'pricing', label: 'Pricing', Component: PricingPage, group: 'Product' },
  { path: 'trades', label: 'Trades', Component: TradesPage, group: 'Live demos' },
  { path: 'dashboard', label: 'Finance', Component: FinanceDashboardPage, group: 'Live demos' },
  { path: 'people', label: 'People', Component: PeopleDashboardPage, group: 'Live demos' },
  { path: 'big-data', label: 'Big data', Component: BigDataPage, group: 'Live demos' },
  { path: 'gantt', label: 'Gantt', Component: GanttPage, group: 'Live demos' },
  { path: 'import', label: 'Import', Component: ImportPage, group: 'Live demos' },
  { path: 'ai', label: 'AI Lab', Component: AiLabPage, group: 'AI' },
  { path: 'studio', label: 'AI Studio', Component: StudioPage, group: 'AI' },
  { path: 'governance', label: 'Governance', Component: GovernancePage, group: 'Trust' },
  { path: 'security', label: 'Security', Component: SecurityPage, group: 'Trust' },
  { path: 'accessibility', label: 'Accessibility', Component: AccessibilityPage, group: 'Trust' },
  { path: 'themes', label: 'Themes', Component: ThemeStudioPage, group: 'Tools' },
  { path: 'insights', label: 'Usage insights', Component: InsightsPage, group: 'Tools' },
];
const GROUPS: Group[] = ['Product', 'Live demos', 'AI', 'Trust', 'Tools'];

/**
 * Every page is always visible: a second header row lists them all, in labelled groups, and wraps
 * instead of scrolling. On phones the same list sits behind a clearly labelled "All pages" button.
 */
function SiteNav({ current }: { current: (typeof ROUTES)[number] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [current]);
  return (
    <div className={`site-nav ${open ? 'is-open' : ''}`}>
      <button type="button" className="site-nav-toggle" aria-expanded={open} aria-controls="site-nav-list" onClick={() => setOpen((o) => !o)} data-testid="nav-toggle">
        <span aria-hidden="true">☰</span> All pages ({ROUTES.length}) <span className="site-nav-current">· {current.label}</span>
      </button>
      <nav id="site-nav-list" className="app-nav" aria-label="Demo pages">
        {GROUPS.map((g) => (
          <div key={g} className="nav-group" role="group" aria-label={g}>
            <span className="nav-group-label" aria-hidden="true">{g}</span>
            {ROUTES.filter((r) => r.group === g).map((r) => (
              <a key={r.path} href={`#/${r.path}`} aria-current={r === current ? 'page' : undefined}>{r.label}</a>
            ))}
          </div>
        ))}
      </nav>
    </div>
  );
}

function useRoute(): string {
  const read = () => { const r = location.hash.replace(/^#\/?/, '').split('?')[0] || 'trades'; return r === 'license' ? 'pricing' : r; };
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

function LicenseBadge() {
  if (COMMUNITY_PREVIEW) {
    return <a className="license-badge lb-valid" href={`${location.pathname}#/get-started`} title="You are viewing the Community edition. Click to return to the full site." data-testid="community-preview">Community edition · free</a>;
  }
  return <EnterpriseBadge />;
}

function EnterpriseBadge() {
  const [status, setStatus] = useState(LicenseManager.getStatus());
  useEffect(() => {
    void LicenseManager.ready().then(setStatus);
    return LicenseManager.subscribe(setStatus);
  }, []);
  const text = status.state === 'valid' ? 'Enterprise licensed' : status.state === 'trial' ? `Enterprise trial · ${status.daysLeft}d` : status.state === 'checking' ? 'Checking licence' : 'Licence needed';
  return <a className={`license-badge lb-${status.state}`} href="#/pricing" title="Enterprise licence status, pricing and keys">{status.state === 'valid' ? text : `${text} · Buy`}</a>;
}

function Shell() {
  const route = useRoute();
  const { name, setTheme, custom } = useTheme();
  const current = ROUTES.find((r) => r.path === route) ?? ROUTES.find((r) => r.path === 'trades')!;
  useEffect(() => {
    document.title = `${current.label} · Aurum Grid`;
    trackPage(current.path);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [current]);
  return (
    <>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
      <header className="app-header">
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
          <a className="btn watch-demo" href="#/tour" aria-current={current.path === 'tour' ? 'page' : undefined} data-testid="watch-demo"><Icon name="play" /><span className="watch-demo-text">Watch demo</span></a>
          <AiOptionsMenu pageName={current.label} />
          <LicenseBadge />
        </div>
      </header>
      <SiteNav current={current} />
      <div className="gilt-rule" aria-hidden="true"><span /></div>
      <main id="main" tabIndex={-1} className="app-main">
        <current.Component key={current.path} />
      </main>
      <FeedbackWidget page={current.label} />
      <ConsentBanner />
      <footer className="app-footer">
        <span>Aurum Grid Enterprise Data Grid · v0.7.0</span>
        <PageHelpful page={current.path} />
        <nav className="footer-links" aria-label="Footer">
          <a href="#/pricing">Pricing</a>
          <a href="#/pricing" onClick={() => setTimeout(() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' }), 50)}>Contact</a>
          <a href="#/security">Security</a>
          <a href={SITE.npmUrl} target="_blank" rel="noopener noreferrer">npm</a>
          <button type="button" className="link-btn" data-testid="reset-prefs" title="Forget your theme, grid layouts, dismissed tips and saved reports in this browser"
            onClick={() => {
              if (!window.confirm('Reset the demo? Your theme, grid layouts, dismissed tips and saved reports in this browser will be cleared.')) return;
              resetAllPrefs();
              location.reload();
            }}>Reset demo settings</button>
        </nav>
        <span>Community: free, MIT licence. Enterprise: {SITE.trialDays}-day free trial, then ${SITE.pricePerDeveloper} per developer per year.</span>
        <p className="footer-legal">AG Grid is a trademark of AG Grid Ltd. Aurum Grid is an independent product and is not affiliated with, endorsed by or sponsored by AG Grid Ltd.</p>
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
