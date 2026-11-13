import { useEffect, useState } from 'react';
import { LicenseManager, TRIAL_DAYS, type LicenseStatus } from '@aurum-grid/enterprise';
import { PageHeader, Panel, StatusPill, Icon } from '../components';
import { CodeBlock } from '../playground';
import { FrameworkTabs } from '../frameworks';
import { SITE } from '../site-config';

type Track = 'community' | 'enterprise';

const COMMUNITY_STEPS: Array<{ title: string; text: string; code: string; label: string }> = [
  {
    title: 'Install',
    text: 'The core grid, plus the wrapper for your framework if you use one. Free under the MIT licence.',
    code: `npm install @aurum-grid/core
# React:   npm install @aurum-grid/react
# Angular: npm install @aurum-grid/angular
# Vue:     npm install @aurum-grid/vue`,
    label: 'Community install command',
  },
  {
    title: 'Create a grid',
    text: 'Columns and rows are plain objects, in the same shape as AG Grid.',
    code: `import { createGrid } from '@aurum-grid/core';
import '@aurum-grid/core/styles.css';

createGrid(document.querySelector('#grid'), {
  columnDefs: [
    { field: 'name', filter: 'text' },
    { field: 'price', type: 'numericColumn', editable: true },
  ],
  rowData: [{ name: 'Widget', price: 12 }, { name: 'Gadget', price: 30 }],
  pagination: true,
});`,
    label: 'Community grid code',
  },
  {
    title: 'Coming from AG Grid?',
    text: 'The codemod rewrites imports, options and API calls, and lists anything it will not guess.',
    code: 'npx @aurum-grid/migrate src/',
    label: 'Migration command',
  },
];

const ENTERPRISE_STEPS: Array<{ title: string; text: string; code?: string; label?: string }> = [
  {
    title: 'Start the free trial',
    text: `Add the Enterprise package and register it once, before you create grids. Every Enterprise feature works for ${TRIAL_DAYS} days; no sign-up or card.`,
    code: `npm install @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise();`,
    label: 'Enterprise trial code',
  },
  {
    title: 'Use Enterprise features',
    text: 'Your Community code stays the same; options such as row grouping now switch on.',
    code: `createGrid(el, {
  columnDefs: [
    { field: 'region', rowGroup: true, hide: true },
    { field: 'amount', aggFunc: 'sum' },
  ],
  rowData,
});`,
    label: 'Enterprise feature example',
  },
  {
    title: 'Buy licences',
    text: `$${SITE.pricePerDeveloper} per developer per year. Pay by card or invoice; the signed licence key (AGRID1…) is emailed to you.`,
  },
  {
    title: 'Add your key',
    text: 'Keep the key in an environment variable or your secrets store, and pass it when you register. Keys are checked offline, so this works behind firewalls.',
    code: `registerEnterprise({ licenseKey: import.meta.env.VITE_AURUM_KEY });
// Angular / webpack: process.env.AURUM_KEY · or LicenseManager.setLicenseKey(key)`,
    label: 'Licence key code',
  },
  {
    title: 'Renew each year',
    text: 'A key lasts a year. When it expires, Enterprise grids show the small notice again (they keep working) until you add the renewed key, so renew before the date in your key.',
  },
];

export default function GetStartedPage() {
  const initial = new URLSearchParams(location.hash.split('?')[1] ?? '').get('track') === 'enterprise' ? 'enterprise' : 'community';
  const [track, setTrack] = useState<Track>(initial);
  const [status, setStatus] = useState<LicenseStatus>(LicenseManager.getStatus());
  useEffect(() => {
    void LicenseManager.ready().then(setStatus);
    return LicenseManager.subscribe(setStatus);
  }, []);
  const choose = (t: Track) => {
    setTrack(t);
    history.replaceState(null, '', `#/get-started${t === 'enterprise' ? '?track=enterprise' : ''}`);
  };
  const tone = status.state === 'valid' ? 'ok' : status.state === 'trial' ? 'warn' : status.state === 'checking' ? 'off' : 'error';

  return (
    <div className="stack">
      <PageHeader title="Get started">
        Start with the free Community edition in a couple of minutes. Add Enterprise when you need grouping, pivoting,
        server-side data, Excel, charts or governance.
      </PageHeader>

      <div className="track-pick" role="radiogroup" aria-label="Edition">
        {(['community', 'enterprise'] as const).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={track === t} className={`track-card${track === t ? ' is-active' : ''}`} onClick={() => choose(t)} data-testid={`track-${t}`}>
            <strong>{t === 'community' ? 'Community' : 'Enterprise'}</strong>
            <span>{t === 'community' ? 'Free forever · MIT licence · on npm' : `${TRIAL_DAYS}-day free trial, then $${SITE.pricePerDeveloper} per developer per year`}</span>
          </button>
        ))}
      </div>

      {track === 'community' ? (
        <>
          <ol className="onboard-steps" data-testid="community-steps">
            {COMMUNITY_STEPS.map((s, i) => (
              <li key={s.title}>
                <div className="onboard-num" aria-hidden="true">{i + 1}</div>
                <div className="onboard-body">
                  <h2>{s.title}</h2>
                  <p>{s.text}</p>
                  <CodeBlock code={s.code} label={s.label} />
                </div>
              </li>
            ))}
          </ol>
          <Panel title="See the free edition running">
            <p className="hint">Open this website as Community only: no Enterprise modules, exactly what <code>npm install @aurum-grid/core</code> gives you.</p>
            <div className="toolbar"><a className="btn" href={`${location.pathname}?edition=community#/trades`} data-testid="open-community-preview">Open the Community preview</a></div>
          </Panel>
          <Panel title="Using React, Angular, Vue or a web component?"><FrameworkTabs /></Panel>
          <Panel title="Need more?" description="Grouping, tree data, master/detail, pivoting, server-side rows, the set filter, Excel and governance are in Enterprise. If your code asks for one of them on Community, the grid keeps working and the browser console names the package to add.">
            <div className="toolbar">
              <button type="button" className="btn btn-primary" onClick={() => choose('enterprise')}>Try Enterprise free</button>
              <a className="btn" href="#/pricing#compare">Compare editions</a>
            </div>
          </Panel>
        </>
      ) : (
        <>
          <ol className="onboard-steps" data-testid="enterprise-steps">
            {ENTERPRISE_STEPS.map((s, i) => (
              <li key={s.title}>
                <div className="onboard-num" aria-hidden="true">{i + 1}</div>
                <div className="onboard-body">
                  <h2>{s.title}</h2>
                  <p>{s.text}</p>
                  {s.code && <CodeBlock code={s.code} label={s.label ?? s.title} />}
                  {s.title === 'Buy licences' && (
                    <div className="toolbar">
                      <a className="btn btn-primary" href="#/pricing"><Icon name="cart" />Buy licences</a>
                      <a className="btn" href="#/pricing#contact"><Icon name="mail" />Ask for an invoice</a>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <Panel title="Your licence in this browser" actions={<StatusPill tone={tone}>{status.message}</StatusPill>}>
            <p className="hint">This website runs Enterprise, so it shows the same trial and key status your app will. Paste a key on the <a href="#/pricing#key">Pricing page</a> to try it.</p>
          </Panel>
        </>
      )}
    </div>
  );
}
