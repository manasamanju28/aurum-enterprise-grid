import { PageHeader, Panel } from '../components';
import { SITE } from '../site-config';

/** Privacy notice (UK GDPR Articles 13 and 14). Keep it in step with what the site really does: analytics.ts,
 *  feedback.tsx, Pricing.tsx (contact form and Buy button), prefs.ts and ai-context.tsx. */
const UPDATED = '28 November 2026';

const ROWS: Array<[string, string, string, string]> = [
  ['Visiting the site', 'Your IP address, browser type and the pages requested, in the hosting provider\'s server logs.', 'Legitimate interests: keeping the site running and secure.', 'Kept by Netlify for a short period under its own retention policy.'],
  ['Usage statistics, only if you accept', 'Page names, feature names and button ids, with a random id for this browser tab. Never what you type, search for or put in a grid. No cookies.', 'Your consent. Turned off automatically if your browser sends Global Privacy Control or Do Not Track.', 'Up to 13 months.'],
  ['Contact and sales messages', 'Your name, work email, company, team size and message.', 'Legitimate interests: answering you. If you are asking to buy, steps before a contract.', 'Up to 2 years after our last message.'],
  ['Feedback button', 'Your rating, topic and message, the page you were on, and your email only if you give it.', 'Legitimate interests: improving the product.', 'Up to 2 years.'],
  ['Buying Enterprise', 'Stripe takes your card details on its own page; we never see them. We receive your name, email, billing address and what you bought, and email you a licence key.', 'Contract, and legal obligation for tax records.', '6 years after the purchase, as UK tax law requires.'],
];

const PROCESSORS: Array<[string, string]> = [
  ['Netlify', 'Hosts this website.'],
  ['Stripe', 'Takes payments on its own checkout page.'],
  ['Our form provider', 'Receives contact and feedback messages and passes them to us.'],
  ['Google (Gmail)', 'Our email: replies, receipts and licence keys.'],
];

export default function PrivacyPage() {
  return (
    <div className="stack">
      <PageHeader title="Privacy">
        What this website collects, why, and how long we keep it. Last updated {UPDATED}.
      </PageHeader>

      <Panel id="who" title="Who we are">
        <p>
          This website and Aurum Grid are run by A2 Labs, London, United Kingdom. We decide how your personal data is used, so we are its
          controller under UK data protection law. Questions or requests: <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a>.
        </p>
      </Panel>

      <Panel id="what" title="What we collect and why">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="control-table" data-testid="privacy-table">
            <thead><tr><th>When</th><th>What</th><th>Why we may use it</th><th>How long</th></tr></thead>
            <tbody>
              {ROWS.map(([when, what, why, keep]) => <tr key={when}><td>{when}</td><td>{what}</td><td>{why}</td><td>{keep}</td></tr>)}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="cols-2">
        <Panel id="browser" title="Kept only in your browser">
          <p>
            Your theme, grid layouts, saved views and reports, dismissed tips, a copy of feedback you sent and any AI settings are saved in
            your browser's local storage. They never reach us. "Reset demo settings" at the foot of every page clears them.
          </p>
          <p>
            The demos' AI features run in your browser. If you connect your own AI gateway, questions go to the address you enter, not to us.
            Fonts are served from this site, so no font provider sees your visit.
          </p>
        </Panel>
        <Panel id="library" title="The Aurum Grid library">
          <p>
            The npm packages you install send nothing to us. Licence keys are checked offline, and the grid makes no network requests
            unless you set up an AI gateway or a sync address yourself. Data in your grids stays in your systems.
          </p>
        </Panel>
      </div>

      <Panel id="share" title="Who else sees it">
        <p>We don't sell your data or use it for advertising. These suppliers process it for us under contract:</p>
        <ul>
          {PROCESSORS.map(([name, role]) => <li key={name}><strong>{name}</strong>: {role}</li>)}
        </ul>
        <p>
          Some of them store data in the United States. Transfers are protected by the UK–US data bridge or the UK International Data
          Transfer Addendum.
        </p>
      </Panel>

      <Panel id="rights" title="Your rights">
        <p>
          You can ask for a copy of your data, or ask us to correct it, delete it, stop or limit using it, or send it to you in a
          portable form. You can withdraw consent to usage statistics at any time from the banner or by clearing this site's data.
          Email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a> and we will reply within one month.
        </p>
        <p>
          If you are unhappy with how we handle your data, you can complain to the Information Commissioner's Office
          at <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noopener noreferrer">ico.org.uk</a>.
        </p>
      </Panel>
    </div>
  );
}
