import { StrictMode, useEffect, useRef, useState, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { registerEnterprise } from '@aurum-grid/enterprise';
import { THEMES, THEME_NAMES, setDownloadHandler } from '@aurum-grid/core';
import { LicenseManager } from '@aurum-grid/enterprise';
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';
import '@aurum-grid/charts/styles.css';
import '@aurum-grid/gantt/styles.css';
// Fonts are served from this site, not Google Fonts, so visitors' IP addresses are not sent to a third party.
import '@fontsource/cinzel/latin-500.css';
import '@fontsource/cinzel/latin-600.css';
import '@fontsource/cinzel/latin-700.css';
import '@fontsource/hanken-grotesk/latin-400.css';
import '@fontsource/hanken-grotesk/latin-500.css';
import '@fontsource/hanken-grotesk/latin-600.css';
import '@fontsource/hanken-grotesk/latin-700.css';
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
import AccessibilityPage from './pages/Accessibility';
import FinanceDashboardPage from './pages/FinanceDashboard';
import PeopleDashboardPage from './pages/PeopleDashboard';
import AiLabPage from './pages/AiLab';
import ThemeStudioPage from './pages/ThemeStudio';
import FeaturesPage from './pages/Features';
import GanttPage from './pages/Gantt';
import PricingPage from './pages/Pricing';
import SecurityPage from './pages/Security';
import PrivacyPage from './pages/Privacy';
import QualityPage from './pages/Quality';
import GovernancePage from './pages/Governance';
import ImportPage from './pages/ImportPage';
import InsightsPage from './pages/Insights';
import StudioPage from './pages/Studio';
import TourPage from './pages/Tour';
import DocsPage from './pages/Docs';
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
/** `menu`: which top-bar item lists the page (null = a top-bar link of its own). `desc`: its line in that menu. */
type Menu = 'Product' | 'Live demos' | 'Trust' | null;
const ROUTES: Array<{ path: string; label: string; Component: ComponentType; group: Group; menu: Menu; desc: string }> = [
  { path: 'features', label: 'All features', Component: FeaturesPage, group: 'Product', menu: 'Product', desc: 'Every feature, live and runnable, with its code' },
  { path: 'tour', label: 'Product tour', Component: TourPage, group: 'Product', menu: 'Product', desc: 'Short videos of the grid in action' },
  { path: 'get-started', label: 'Get started', Component: GetStartedPage, group: 'Product', menu: 'Product', desc: 'Install the free edition in a couple of minutes' },
  { path: 'docs', label: 'Docs', Component: DocsPage, group: 'Product', menu: null, desc: 'Guides and API reference for every feature' },
  { path: 'pricing', label: 'Pricing', Component: PricingPage, group: 'Product', menu: null, desc: 'Free Community edition, or Enterprise from $200' },
  { path: 'trades', label: 'Trades', Component: TradesPage, group: 'Live demos', menu: 'Live demos', desc: 'Live trade blotter: filter, chart and ask questions' },
  { path: 'dashboard', label: 'Finance', Component: FinanceDashboardPage, group: 'Live demos', menu: 'Live demos', desc: 'Finance dashboard with charts and drill-down' },
  { path: 'people', label: 'People', Component: PeopleDashboardPage, group: 'Live demos', menu: 'Live demos', desc: 'HR dashboard with an organisation tree' },
  { path: 'big-data', label: 'Big data', Component: BigDataPage, group: 'Live demos', menu: 'Live demos', desc: 'One million rows, grouped and filtered server-side' },
  { path: 'gantt', label: 'Gantt', Component: GanttPage, group: 'Live demos', menu: 'Live demos', desc: 'Project schedules with a critical path' },
  { path: 'import', label: 'Import', Component: ImportPage, group: 'Live demos', menu: 'Live demos', desc: 'Bring in CSV and Excel files' },
  { path: 'ai', label: 'AI Lab', Component: AiLabPage, group: 'AI', menu: 'Live demos', desc: 'Forecasts, chart suggestions and data-cleaning agents' },
  { path: 'studio', label: 'AI Studio', Component: StudioPage, group: 'AI', menu: 'Live demos', desc: 'Reports and dashboards built from a sentence' },
  { path: 'governance', label: 'Governance', Component: GovernancePage, group: 'Trust', menu: 'Trust', desc: 'Data masking, audit trail and change tracking' },
  { path: 'security', label: 'Security', Component: SecurityPage, group: 'Trust', menu: 'Trust', desc: 'How the grid keeps your data and users safe' },
  { path: 'quality', label: 'Quality & speed', Component: QualityPage, group: 'Trust', menu: 'Trust', desc: 'Measured speed, stability and test results' },
  { path: 'privacy', label: 'Privacy', Component: PrivacyPage, group: 'Trust', menu: 'Trust', desc: 'What this website collects, why and for how long' },
  { path: 'accessibility', label: 'Accessibility', Component: AccessibilityPage, group: 'Trust', menu: 'Trust', desc: 'Aiming for WCAG 2.2 AA: what is tested today' },
  { path: 'themes', label: 'Themes', Component: ThemeStudioPage, group: 'Tools', menu: 'Product', desc: 'Build a theme in your own brand colours' },
  { path: 'insights', label: 'Usage insights', Component: InsightsPage, group: 'Tools', menu: 'Product', desc: 'See which features your users rely on' },
];
const GROUPS: Group[] = ['Product', 'Live demos', 'AI', 'Trust', 'Tools'];

/**
 * Desktop: one header row. Docs and Pricing are links; Product, Live demos and Trust open a panel that lists
 * every page in that group with a one-line description, so nothing is tucked away under "More".
 */
const TOP: Array<{ kind: 'menu'; name: Exclude<Menu, null> } | { kind: 'link'; path: string }> = [
  { kind: 'menu', name: 'Product' },
  { kind: 'menu', name: 'Live demos' },
  { kind: 'link', path: 'docs' },
  { kind: 'link', path: 'pricing' },
  { kind: 'menu', name: 'Trust' },
];

function TopNav({ current }: { current: (typeof ROUTES)[number] }) {
  const [open, setOpen] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => setOpen(null), [current]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const btn = ref.current?.querySelector<HTMLButtonElement>(`[data-menu="${open}"]`);
      setOpen(null);
      btn?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <nav ref={ref} className="top-nav" aria-label="Main">
      {TOP.map((item) => {
        if (item.kind === 'link') {
          const r = ROUTES.find((x) => x.path === item.path)!;
          return <a key={r.path} className="top-nav-item" href={`#/${r.path}`} aria-current={r === current ? 'page' : undefined}>{r.label}</a>;
        }
        const items = ROUTES.filter((r) => r.menu === item.name);
        const here = items.includes(current);
        const id = `menu-${item.name.replace(/\s+/g, '-').toLowerCase()}`;
        return (
          <div key={item.name} className={`top-nav-menu ${open === item.name ? 'is-open' : ''}`}>
            <button type="button" className={`top-nav-item ${here ? 'is-here' : ''}`} data-menu={item.name} aria-expanded={open === item.name} aria-controls={id}
              onClick={() => setOpen((o) => (o === item.name ? null : item.name))}>
              {item.name}<span className="top-nav-caret" aria-hidden="true">▾</span>
            </button>
            <div id={id} className={`top-nav-panel ${items.length > 5 ? 'two-col' : ''}`} role="group" aria-label={item.name} hidden={open !== item.name}>
              {items.map((r) => (
                <a key={r.path} href={`#/${r.path}`} aria-current={r === current ? 'page' : undefined}>
                  <span className="tnp-label">{r.label}</span>
                  <span className="tnp-desc">{r.desc}</span>
                </a>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );
}

/** Phones: every page behind one clearly labelled "All pages" button, in labelled groups. */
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
        <TopNav current={current} />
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
        <span>Aurum Grid Enterprise Data Grid · v0.8.1</span>
        <PageHelpful page={current.path} />
        <nav className="footer-links" aria-label="Footer">
          <a href="#/docs">Docs</a>
          <a href="#/pricing">Pricing</a>
          <a href="#/pricing" onClick={() => setTimeout(() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' }), 50)}>Contact</a>
          <a href={`mailto:${SITE.salesEmail}`} data-testid="footer-email">{SITE.salesEmail}</a>
          <a href="#/security">Security</a>
          <a href="#/privacy" data-testid="footer-privacy">Privacy</a>
          <a href="#/quality">Quality &amp; speed</a>
          <a href={SITE.npmUrl} target="_blank" rel="noopener noreferrer">npm</a>
          <button type="button" className="link-btn" data-testid="reset-prefs" title="Forget your theme, grid layouts, dismissed tips and saved reports in this browser"
            onClick={() => {
              if (!window.confirm('Reset the demo? Your theme, grid layouts, dismissed tips and saved reports in this browser will be cleared.')) return;
              resetAllPrefs();
              location.reload();
            }}>Reset demo settings</button>
        </nav>
        <span>Community: free, MIT licence. Enterprise: {SITE.trialDays}-day free trial, then ${SITE.pricePerDeveloper} per developer per year.</span>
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
