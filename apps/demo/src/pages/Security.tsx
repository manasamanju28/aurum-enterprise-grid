import { PageHeader, Panel, Icon } from '../components';
import { SITE } from '../site-config';

const CARDS = [
  { icon: 'shield', title: 'Zero runtime dependencies', text: 'The published packages depend only on each other. No third-party code runs in your app, so there is no transitive supply chain to audit.' },
  { icon: 'x', title: 'No HTML injection paths', text: 'The library never uses innerHTML, eval or new Function. Cell text is always set as text. A lint rule blocks these APIs in CI.' },
  { icon: 'check', title: 'Strict CSP and Trusted Types', text: 'Works under script-src \'self\', style-src \'self\' (no unsafe-inline) and require-trusted-types-for \'script\'. An automated browser test enforces this.' },
  { icon: 'live', title: 'No phone-home, no telemetry', text: 'Licence keys are verified offline with an Ed25519 signature. The library makes no network calls unless you configure an AI gateway or sync endpoint.' },
  { icon: 'mask', title: 'PII masking built in', text: 'Mask columns such as names, emails and IBANs in cells, copy, every export format, charts and search. Reveal per column for authorised roles.' },
  { icon: 'history', title: 'Tamper-evident audit trail', text: 'Every change records who, when and old → new, chained with SHA-256. Any later alteration of the log is detected by verification.' },
];

const CONTROLS: Array<[string, string, string, 'ok' | 'note']> = [
  ['Cross-site scripting (XSS)', 'DOM built with createElement/textContent only; URLs in generated links restricted to http(s), mailto and blob; inline event-handler attributes refused.', 'Built in', 'ok'],
  ['CSV / formula injection', 'Exported cells starting with = + − @ tab or CR are prefixed so spreadsheets treat them as text.', 'Built in', 'ok'],
  ['Prototype pollution', 'Field paths containing __proto__, prototype or constructor are rejected on read and write; imported headers are sanitised.', 'Built in', 'ok'],
  ['Malicious uploads', 'Excel/CSV import checks type and size (10 MB), caps rows and columns, and limits decompressed size to stop zip bombs. Files are read in the browser.', 'Built in', 'ok'],
  ['Regular-expression DoS', 'User text is escaped before it is used in any pattern; quick filter uses plain substring matching.', 'Built in', 'ok'],
  ['Data leaving the browser', 'AI runs on local rules by default. Optional gateways must be https, never follow redirects and send a redacted summary, not raw rows.', 'Built in', 'ok'],
  ['Sensitive data on screen and in exports', 'Column masking covers display, copy, CSV/JSON/XML/Excel, charts and the quick filter. Sorting, filtering and editing are disabled while masked.', 'Built in', 'ok'],
  ['Who changed what', 'Hash-chained audit trail with per-cell history; stream records to your SIEM with onRecord.', 'Built in', 'ok'],
  ['Dependency vulnerabilities', 'npm audit runs on every build and release; Dependabot opens weekly update PRs; lockfile is frozen in CI.', 'Automated', 'ok'],
  ['Secrets in the browser', 'Never put AI provider keys in front-end code: point the gateway at your own backend, which holds the key.', 'Your responsibility', 'note'],
  ['Masked data in memory', 'Masking is a presentation control. If a user must never receive a value, mask or omit it on your server before it reaches the browser.', 'Your responsibility', 'note'],
];

export default function SecurityPage() {
  return (
    <div className="stack">
      <PageHeader title="Security">
        How Aurum Grid protects your users and data — written for security reviewers and procurement teams.
      </PageHeader>

      <div className="trust-grid">
        {CARDS.map((c) => (
          <section key={c.title} className="trust-card">
            <h3><Icon name={c.icon} />{c.title}</h3>
            <p>{c.text}</p>
          </section>
        ))}
      </div>

      <Panel id="controls" title="Threats and controls" description="What the library does for you, and the two things only your application can do.">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="control-table">
            <thead><tr><th>Threat</th><th>Control</th><th>Status</th></tr></thead>
            <tbody>
              {CONTROLS.map(([t, c, s, tone]) => <tr key={t}><td>{t}</td><td>{c}</td><td className={tone === 'ok' ? 'tag-ok' : 'tag-note'}>{s}</td></tr>)}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="cols-2">
        <Panel id="csp" title="Recommended Content-Security-Policy" description="Aurum Grid needs nothing beyond your own origin.">
          <pre className="pre" tabIndex={0} aria-label="Recommended Content-Security-Policy">{`Content-Security-Policy:
  default-src 'self';
  script-src 'self';
  style-src 'self';
  img-src 'self' data: blob:;
  connect-src 'self';
  object-src 'none';
  base-uri 'none';
  frame-ancestors 'none';
  require-trusted-types-for 'script';`}</pre>
          <p className="hint">Only if you turn on PDF text shaping for scripts such as Hindi, Kannada, Tamil or Thai (it runs HarfBuzz as WebAssembly): add <code>'wasm-unsafe-eval'</code> to <code>script-src</code>. It allows WebAssembly only, not JavaScript eval.</p>
        </Panel>
        <Panel id="report" title={<><Icon name="shield" />Report a vulnerability</>} description="We welcome responsible disclosure and reply within two business days.">
          <ul className="check-list">
            <li>{SITE.securityEmail ? <>Email <a href={`mailto:${SITE.securityEmail}`}>{SITE.securityEmail}</a> with steps to reproduce.</> : <>Use the <a href="#/pricing">contact form</a> and choose "Security review / procurement".</>}</li>
            <li>Please don't test against other customers or publish details before a fix ships.</li>
            <li>Security fixes are released as patch versions and announced in the changelog.</li>
            <li>Need a security questionnaire, SBOM or architecture overview for procurement? Ask through <a href="#/pricing">Contact sales</a>.</li>
          </ul>
        </Panel>
      </div>
    </div>
  );
}
