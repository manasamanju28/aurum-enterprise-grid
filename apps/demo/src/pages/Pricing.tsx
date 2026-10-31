import { useEffect, useRef, useState } from 'react';
import { LicenseManager, TRIAL_DAYS, type LicenseStatus } from '@aurum-grid/core';
import { PageHeader, Panel, Btn, StatusPill, Ctl, Icon } from '../components';
import { SITE, isEmail, canContact } from '../site-config';
import { useToast } from '../toast';

const INSTALL = `npm install aurum-grid

import { createGrid, LicenseManager } from 'aurum-grid';
import 'aurum-grid/styles.css';

LicenseManager.setLicenseKey('AGRID1.…');   // omit during your ${TRIAL_DAYS}-day trial

createGrid(document.getElementById('grid'), {
  columnDefs: [{ field: 'make' }, { field: 'price', type: 'numericColumn' }],
  rowData: [{ make: 'Tesla', price: 64950 }],
});`;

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
      {!canContact() && <p className="notice" role="note">The contact form isn't connected yet. Site owner: set <code>VITE_CONTACT_ENDPOINT</code> or <code>VITE_SALES_EMAIL</code> in your hosting settings.</p>}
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
        Start free for {TRIAL_DAYS} days with every feature. Buy when you're ready — one simple price per developer.
      </PageHeader>

      <div className="plans">
        <section className="plan" aria-labelledby="plan-trial">
          <h2 id="plan-trial">Free trial</h2>
          <div className="plan-price">$0 <small>for {TRIAL_DAYS} days</small></div>
          <ul className="check-list">
            <li>Every feature, no sign-up, no card</li>
            <li>Use it in development and prototypes</li>
            <li>A small watermark appears after {TRIAL_DAYS} days</li>
          </ul>
          <a className="btn plan-cta" href={SITE.npmUrl} target="_blank" rel="noopener noreferrer"><Icon name="download" />npm install aurum-grid</a>
        </section>

        <section className="plan plan-featured" aria-labelledby="plan-dev">
          <span className="plan-badge">Most popular</span>
          <h2 id="plan-dev">Developer</h2>
          <div className="plan-price">${SITE.pricePerDeveloper} <small>per developer / year</small></div>
          <ul className="check-list">
            <li>Grid, charts, AI, dashboards, Gantt, import studio and MCP</li>
            <li>Unlimited end users and deployments</li>
            <li>All updates for a year · email support</li>
          </ul>
          <div className="plan-calc">
            <Ctl label="Developers">{(id) => (
              <input id={id} className="control" type="number" min={1} max={500} value={devs} onChange={(e) => setDevs(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} style={{ width: 96 }} data-testid="dev-count" />
            )}</Ctl>
            <div className="plan-total" aria-live="polite"><span className="ctl-label">Total per year</span><strong>${total.toLocaleString()}</strong></div>
          </div>
          <Btn variant="primary" className="plan-cta" onClick={buy} data-testid="buy-now"><Icon name="cart" />{SITE.checkoutUrl ? 'Buy now' : 'Request licences'}</Btn>
          <p className="hint-line">{SITE.checkoutUrl ? 'Secure checkout. Your licence key arrives by email right after payment.' : 'We\'ll send an invoice and your licence key by email.'}</p>
        </section>

        <section className="plan" aria-labelledby="plan-ent">
          <h2 id="plan-ent">Enterprise</h2>
          <div className="plan-price">Custom <small>for 20+ developers</small></div>
          <ul className="check-list">
            <li>Volume pricing, invoices and purchase orders</li>
            <li>Security review pack, SBOM and questionnaire support</li>
            <li>Priority support with a named contact</li>
          </ul>
          <Btn className="plan-cta" onClick={() => contact('enterprise', 'We are evaluating Aurum Grid for our organisation and would like to discuss volume pricing.')} data-testid="contact-sales"><Icon name="mail" />Contact sales</Btn>
        </section>
      </div>

      <Panel id="how" title="How buying works" description="From trial to licensed in a few minutes.">
        <ol className="steps">
          <li><strong>Buy</strong><span>Pay by card at checkout, or ask us for an invoice.</span></li>
          <li><strong>Get your key</strong><span>Your signed licence key (AGRID1…) arrives by email.</span></li>
          <li><strong>Add one line</strong><span><code>LicenseManager.setLicenseKey('AGRID1…')</code> — the watermark disappears. No server calls.</span></li>
        </ol>
      </Panel>

      <div className="cols-2">
        <Panel id="contact" title={<><Icon name="mail" />Contact us</>} description="Questions about licences, security reviews or support? We reply within one business day.">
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
              <dt>What happens after the trial?</dt><dd>Nothing breaks. A small watermark and a console note appear until you add a key.</dd>
              <dt>Do my end users need licences?</dt><dd>No. You license the developers who build with Aurum Grid; deploy to as many users as you like.</dd>
              <dt>Does the licence check call home?</dt><dd>No. Keys are verified offline with an Ed25519 signature, so it works behind firewalls and air-gapped.</dd>
              <dt>Can we pay by invoice?</dt><dd>Yes — choose "Contact sales" and we'll send an invoice or accept your purchase order.</dd>
            </dl>
          </Panel>
        </div>
      </div>

      <Panel id="install" title="Install" description="Everything ships in one package."><pre className="pre" tabIndex={0} aria-label="Install commands" style={{ maxHeight: 'none' }}>{INSTALL}</pre></Panel>
    </div>
  );
}
