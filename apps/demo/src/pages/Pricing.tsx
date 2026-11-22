import { ProofStrip } from '../proof';
import { useEffect, useRef, useState } from 'react';
import { LicenseManager, TRIAL_DAYS, type LicenseStatus } from '@aurum-grid/enterprise';
import { PageHeader, Panel, Btn, StatusPill, Ctl, Icon } from '../components';
import { SITE, isEmail, canContact } from '../site-config';
import { useToast } from '../toast';
import { EDITION_ROWS } from '../editions';

const INSTALL_COMMUNITY = `npm install @aurum-grid/core

import { createGrid } from '@aurum-grid/core';
import '@aurum-grid/core/styles.css';

createGrid(document.getElementById('grid'), {
  columnDefs: [{ field: 'make' }, { field: 'price', type: 'numericColumn' }],
  rowData: [{ make: 'Tesla', price: 64950 }],
});`;

const INSTALL_ENTERPRISE = `npm install @aurum-grid/core @aurum-grid/enterprise

import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise({ licenseKey: 'AGRID1.…' });   // leave the key out during your ${TRIAL_DAYS}-day trial`;

type Topic = 'sales' | 'enterprise' | 'security' | 'support';
const TOPICS: Array<{ value: Topic; label: string }> = [
  { value: 'sales', label: 'Buying licences' },
  { value: 'enterprise', label: 'Enterprise / volume pricing' },
  { value: 'security', label: 'Security review / procurement' },
  { value: 'support', label: 'Technical support' },
];
const LIMITS = { name: 100, company: 120, message: 2000 };
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const clean = (s: string, n: number) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);

function ContactForm({ preset }: { preset: { topic: Topic; message: string; seq: number } | null }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', company: '', teamSize: '1–5', topic: 'sales' as Topic, message: '', website: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const lastSent = useRef(0);
  const box = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!preset) return;
    setForm((f) => ({ ...f, topic: preset.topic, message: preset.message }));
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    (box.current?.querySelector('input') as HTMLInputElement | null)?.focus({ preventScroll: true });
  }, [preset]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async () => {
    const v = { name: clean(form.name, LIMITS.name), email: form.email.trim(), company: clean(form.company, LIMITS.company), message: clean(form.message, LIMITS.message) };
    const errs: Record<string, string> = {};
    if (!v.name) errs.name = 'Please enter your name.';
    if (!isEmail(v.email)) errs.email = 'Please enter a valid work email.';
    if (v.message.length < 10) errs.message = 'Please tell us a little more (at least 10 characters).';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    if (form.website) { setState('sent'); return; } // honeypot: bots fill hidden fields
    if (Date.now() - lastSent.current < 30_000) { toast('Please wait a few seconds before sending again.', 'error'); return; }
    lastSent.current = Date.now();
    const topic = TOPICS.find((t) => t.value === form.topic)?.label ?? form.topic;
    if (SITE.contactEndpoint) {
      setState('sending');
      try {
        const res = await fetch(SITE.contactEndpoint, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin',
          body: JSON.stringify({ ...v, teamSize: form.teamSize, topic, _subject: `[Aurum Grid] ${topic} — ${v.company || v.name}` }),
        });
        if (!res.ok) throw new Error(String(res.status));
        setState('sent');
      } catch {
        setState('error');
      }
      return;
    }
    if (SITE.salesEmail) {
      const body = `Name: ${v.name}\nEmail: ${v.email}\nCompany: ${v.company}\nTeam size: ${form.teamSize}\n\n${v.message}`;
      location.href = `mailto:${SITE.salesEmail}?subject=${encodeURIComponent(`[Aurum Grid] ${topic}`)}&body=${encodeURIComponent(body)}`;
      setState('sent');
    }
  };

  if (state === 'sent') {
    return (
      <div className="empty-state" role="status" data-testid="contact-sent">
        <strong><Icon name="check" /> Thanks — we've got your message.</strong>
        <span>We reply within one business day. {SITE.salesEmail && <>You can also email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a>.</>}</span>
        <Btn variant="ghost" onClick={() => setState('idle')}>Send another message</Btn>
      </div>
    );
  }
  return (
    <form ref={box} className="contact-form" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} aria-label="Contact us">
      <div className="form-grid">
        <Ctl label="Your name">{(id) => <input id={id} className="control" autoComplete="name" maxLength={LIMITS.name} value={form.name} onChange={set('name')} aria-invalid={!!errors.name} aria-describedby={errors.name ? `${id}-e` : undefined} />}</Ctl>
        <Ctl label="Work email">{(id) => <input id={id} className="control" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={set('email')} aria-invalid={!!errors.email} />}</Ctl>
        <Ctl label="Company">{(id) => <input id={id} className="control" autoComplete="organization" maxLength={LIMITS.company} value={form.company} onChange={set('company')} />}</Ctl>
        <Ctl label="Developers">{(id) => (
          <select id={id} className="control" value={form.teamSize} onChange={set('teamSize')}>
            {['1–5', '6–20', '21–100', '100+'].map((o) => <option key={o}>{o}</option>)}
          </select>
        )}</Ctl>
        <Ctl label="Topic" className="span-2">{(id) => (
          <select id={id} className="control" value={form.topic} onChange={set('topic')} data-testid="contact-topic">
            {TOPICS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        )}</Ctl>
        <Ctl label="Message" className="span-2">{(id) => <textarea id={id} className="control" rows={5} maxLength={LIMITS.message} value={form.message} onChange={set('message')} aria-invalid={!!errors.message} />}</Ctl>
        {/* honeypot — hidden from people and assistive tech */}
        <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={form.website} onChange={set('website')} name="website" />
      </div>
      {Object.values(errors).length > 0 && <ul className="field-error" role="alert">{Object.values(errors).map((e) => <li key={e}>{e}</li>)}</ul>}
      {state === 'error' && <p className="field-error" role="alert">We couldn't send that. Please try again{SITE.salesEmail ? <> or email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a></> : ''}.</p>}
      <div className="form-actions">
        <Btn type="submit" variant="primary" disabled={state === 'sending' || !canContact()}><Icon name="mail" />{state === 'sending' ? 'Sending…' : 'Send message'}</Btn>
        <span className="hint-line">We only use your details to reply. No newsletters.</span>
      </div>
      {!canContact() && <p className="notice" role="note">Our message form is being set up. To buy now, use <em>Buy now</em> above — Stripe emails your receipt and we follow up with your key.</p>}
    </form>
  );
}

export default function PricingPage() {
  const [status, setStatus] = useState<LicenseStatus>(LicenseManager.getStatus());
  const [key, setKey] = useState('');
  const [devs, setDevs] = useState(5);
  const [preset, setPreset] = useState<{ topic: Topic; message: string; seq: number } | null>(null);
  useEffect(() => {
    void LicenseManager.ready().then(setStatus);
    return LicenseManager.subscribe(setStatus);
  }, []);
  const tone = status.state === 'valid' ? 'ok' : status.state === 'trial' ? 'warn' : status.state === 'checking' ? 'off' : 'error';
  const total = devs * SITE.pricePerDeveloper;
  const contact = (topic: Topic, message: string) => setPreset({ topic, message, seq: Date.now() });
  const buy = () => {
    if (SITE.checkoutUrl) window.open(SITE.checkoutUrl, '_blank', 'noopener,noreferrer');
    else contact('sales', `We'd like to buy ${devs} developer licence${devs === 1 ? '' : 's'} ($${total.toLocaleString()} per year).`);
  };

  return (
    <div className="stack">
      <PageHeader title="Pricing" actions={<StatusPill tone={tone}>{status.message}</StatusPill>}>
        Aurum Grid Community is free for everyone. Aurum Grid Enterprise adds the features large teams need, with a
        {' '}{TRIAL_DAYS}-day free trial and one simple price per developer.
      </PageHeader>
      <ProofStrip />

      <div className="plans">
        <section className="plan" aria-labelledby="plan-community">
          <h2 id="plan-community">Community</h2>
          <div className="plan-price">Free <small>forever · MIT licence</small></div>
          <ul className="check-list">
            <li>Sorting, filtering, editing, selection, CSV, pinning, pagination, infinite scrolling</li>
            <li>React, Angular, Vue, web component and plain JavaScript</li>
            <li>Use it anywhere, commercially too. No key, no watermark</li>
          </ul>
          <a className="btn plan-cta" href="#/get-started" data-testid="plan-community-cta"><Icon name="download" />Get started free</a>
          <p className="hint-line"><code>npm install @aurum-grid/core</code></p>
        </section>

        <section className="plan plan-featured" aria-labelledby="plan-dev">
          <span className="plan-badge">Most popular</span>
          <h2 id="plan-dev">Enterprise</h2>
          <div className="plan-price">${SITE.pricePerDeveloper} <small>per developer / year</small></div>
          <ul className="check-list">
            <li>Everything in Community, plus grouping, pivoting, server-side rows, Excel, tool panels and governance</li>
            <li>Charts, dashboards, Gantt, AI and MCP</li>
            <li>{TRIAL_DAYS}-day free trial · unlimited end users · updates and email support for a year</li>
          </ul>
          <div className="plan-calc">
            <Ctl label="Developers">{(id) => (
              <input id={id} className="control" type="number" min={1} max={500} value={devs} onChange={(e) => setDevs(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} style={{ width: 96 }} data-testid="dev-count" />
            )}</Ctl>
            <div className="plan-total" aria-live="polite"><span className="ctl-label">Total per year</span><strong>${total.toLocaleString()}</strong></div>
          </div>
          <Btn variant="primary" className="plan-cta" onClick={buy} data-testid="buy-now"><Icon name="cart" />{SITE.checkoutUrl ? 'Buy now' : 'Request licences'}</Btn>
          <p className="hint-line">{SITE.checkoutUrl ? 'Opens Stripe secure checkout, where you set the number of developers. Your licence key arrives by email within one business day.' : 'We\'ll send an invoice and your licence key by email.'} <a href="#/get-started?track=enterprise">Start the free trial</a></p>
        </section>

        <section className="plan" aria-labelledby="plan-ent">
          <h2 id="plan-ent">Volume</h2>
          <div className="plan-price">Custom <small>for 20+ developers</small></div>
          <ul className="check-list">
            <li>Enterprise for your whole organisation, with volume pricing</li>
            <li>Invoices, purchase orders, security review pack and SBOM</li>
            <li>Priority support with a named contact</li>
          </ul>
          <Btn className="plan-cta" onClick={() => contact('enterprise', 'We are evaluating Aurum Grid Enterprise for our organisation and would like to discuss volume pricing.')} data-testid="contact-sales"><Icon name="mail" />Contact sales</Btn>
        </section>
      </div>

      <Panel id="compare" title="Community and Enterprise, feature by feature" description="Start on Community; your code doesn't change when you add Enterprise.">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="control-table editions-table" data-testid="editions-table">
            <thead><tr><th scope="col">Feature</th><th scope="col">Community</th><th scope="col">Enterprise</th></tr></thead>
            <tbody>
              {EDITION_ROWS.map((r) => (
                <tr key={r.feature}>
                  <th scope="row">{r.feature}</th>
                  <td>{r.edition === 'community' ? <span className="tick" aria-label="Included">✓</span> : <span className="dash" aria-label="Not included">—</span>}</td>
                  <td><span className="tick" aria-label="Included">✓</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel id="how" title="How buying Enterprise works" description="From trial to licensed in a few minutes.">
        <ol className="steps">
          <li><strong>Try</strong><span>Install <code>@aurum-grid/enterprise</code> and call <code>registerEnterprise()</code>. Every feature works for {TRIAL_DAYS} days.</span></li>
          <li><strong>Buy</strong><span>Click <em>Buy now</em>, set the number of developers and pay by card on Stripe's secure checkout. You get a receipt straight away; your signed licence key (AGRID1…) arrives by email within one business day. Prefer an invoice? Use <em>Contact sales</em>.</span></li>
          <li><strong>Add the key</strong><span><code>registerEnterprise({'{'} licenseKey {'}'})</code> — the trial notice never appears. No server calls.</span></li>
        </ol>
      </Panel>

      <div className="cols-2">
        <Panel id="contact" title={<><Icon name="mail" />Contact us</>} description={<>Questions about licences, security reviews or support? We reply within one business day. Or email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a>.</>}>
          <ContactForm preset={preset} />
        </Panel>
        <div className="stack">
          <Panel id="key" title="Activate a licence key" description="Paste the key from your purchase email to try it in this browser.">
            <form className="stack" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); void LicenseManager.setLicenseKey(key); }}>
              <Ctl label="Licence key">{(id) => <textarea id={id} className="control" rows={3} spellCheck={false} placeholder="AGRID1.…" value={key} onChange={(e) => setKey(e.target.value)} />}</Ctl>
              <div className="toolbar">
                <Btn type="submit" variant="primary" disabled={!key.trim()}>Apply key</Btn>
                <Btn variant="ghost" onClick={() => { setKey(''); void LicenseManager.setLicenseKey(null); }}>Remove key</Btn>
              </div>
            </form>
          </Panel>
          <Panel id="faq" title="Common questions">
            <dl className="faq">
              <dt>Is Community really free?</dt><dd>Yes, under the MIT licence, for personal and commercial use. It never shows a watermark.</dd>
              <dt>What happens after the Enterprise trial?</dt><dd>Nothing breaks. In apps that register Enterprise, a small notice appears on the grids until you add a key. Apps that use only Community never show it.</dd>
              <dt>Do my end users need licences?</dt><dd>No. You license the developers who build with Aurum Grid; deploy to as many users as you like.</dd>
              <dt>Does the licence check call home?</dt><dd>No. Keys are verified offline with an Ed25519 signature, so it works behind firewalls and air-gapped.</dd>
              <dt>Can we pay by invoice?</dt><dd>Yes — choose "Contact sales" and we'll send an invoice or accept your purchase order.</dd>
            </dl>
          </Panel>
        </div>
      </div>

      <div className="cols-2">
        <Panel id="install" title="Install Community"><pre className="pre" tabIndex={0} aria-label="Community install commands" style={{ maxHeight: 'none' }}>{INSTALL_COMMUNITY}</pre></Panel>
        <Panel id="install-enterprise" title="Add Enterprise"><pre className="pre" tabIndex={0} aria-label="Enterprise install commands" style={{ maxHeight: 'none' }}>{INSTALL_ENTERPRISE}</pre></Panel>
      </div>
    </div>
  );
}
