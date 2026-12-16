import { useEffect, useRef, useState } from 'react';
import { ProofStrip } from '../proof';
import { PageHeader, Panel, Btn, Ctl, Icon } from '../components';
import { SITE, isEmail, canContact } from '../site-config';
import { useToast } from '../toast';
import { EDITION_ROWS } from '../editions';

const INSTALL = `npm install @aurum-grid/core @aurum-grid/enterprise

import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise();   // grouping, pivoting, Excel, server-side rows… no key, no trial
createGrid(document.getElementById('grid'), {
  columnDefs: [{ field: 'desk', rowGroup: true }, { field: 'qty', aggFunc: 'sum' }],
  rowData: [{ desk: 'Rates', qty: 10 }, { desk: 'Rates', qty: 20 }],
});`;

type Topic = 'sponsor' | 'support' | 'security' | 'other';
const TOPICS: Array<{ value: Topic; label: string }> = [
  { value: 'sponsor', label: 'Sponsoring Aurum Grid' },
  { value: 'support', label: 'Help using the grid' },
  { value: 'security', label: 'Security review' },
  { value: 'other', label: 'Something else' },
];
const LIMITS = { name: 100, company: 120, message: 2000 };
// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const clean = (s: string, n: number) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);

function ContactForm({ preset }: { preset: { topic: Topic; message: string; seq: number } | null }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', email: '', company: '', teamSize: '1–5', topic: 'sponsor' as Topic, message: '', website: '' });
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
        <span>We reply within a few working days. {SITE.salesEmail && <>You can also email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a>.</>}</span>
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
    </form>
  );
}

export default function SponsorPage() {
  const [preset, setPreset] = useState<{ topic: Topic; message: string; seq: number } | null>(null);
  const contact = (topic: Topic, message: string) => setPreset({ topic, message, seq: Date.now() });
  const sponsor = () => {
    if (SITE.sponsorUrl) window.open(SITE.sponsorUrl, '_blank', 'noopener,noreferrer');
    else contact('sponsor', 'We use Aurum Grid and would like to sponsor it.');
  };

  return (
    <div className="stack">
      <PageHeader title="Free and open source">
        Every Aurum Grid package — the grid, grouping, pivoting, Excel, charts, dashboards, Gantt, AI and the MCP server —
        is free under the MIT licence, for personal and commercial use. No licence key, no trial, no watermark.
        Sponsors keep it that way.
      </PageHeader>
      <ProofStrip />

      <div className="plans">
        <section className="plan plan-featured" aria-labelledby="way-sponsor">
          <span className="plan-badge">Companies</span>
          <h2 id="way-sponsor">Sponsor</h2>
          <ul className="check-list">
            <li>Keeps every feature free and maintained</li>
            <li>Your logo in the README and on this site</li>
            <li>A say in the roadmap and faster answers to your issues</li>
          </ul>
          <Btn variant="primary" className="plan-cta" onClick={sponsor} data-testid="sponsor-cta"><Icon name="heart" />Become a sponsor</Btn>
        </section>

        <section className="plan" aria-labelledby="way-star">
          <h2 id="way-star">Star and share</h2>
          <ul className="check-list">
            <li>A GitHub star helps other developers find Aurum Grid</li>
            <li>Tell your team, write about it, or share a demo</li>
          </ul>
          <a className="btn plan-cta" href={SITE.githubUrl} target="_blank" rel="noopener noreferrer" data-testid="star-cta"><Icon name="star" />Star on GitHub</a>
        </section>

        <section className="plan" aria-labelledby="way-contribute">
          <h2 id="way-contribute">Contribute</h2>
          <ul className="check-list">
            <li>Report a bug or ask for a feature in GitHub issues</li>
            <li>Send a pull request: docs, examples, fixes and translations are all welcome</li>
          </ul>
          <a className="btn plan-cta" href={`${SITE.githubUrl}/issues`} target="_blank" rel="noopener noreferrer" data-testid="issues-cta"><Icon name="code" />Open an issue</a>
        </section>
      </div>

      <Panel id="compare" title="What is in each package" description="Both are free. Start with the core grid and add the second package when you need more.">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <table className="control-table editions-table" data-testid="editions-table">
            <thead><tr><th scope="col">Feature</th><th scope="col"><code>@aurum-grid/core</code></th><th scope="col">+ <code>@aurum-grid/enterprise</code></th></tr></thead>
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

      <div className="cols-2">
        <Panel id="contact" title={<><Icon name="mail" />Contact us</>} description={<>Sponsorship, help or a security review? Or email <a href={`mailto:${SITE.salesEmail}`}>{SITE.salesEmail}</a>.</>}>
          <ContactForm preset={preset} />
        </Panel>
        <div className="stack">
          <Panel id="install" title="Install"><pre className="pre" tabIndex={0} aria-label="Install commands" style={{ maxHeight: 'none' }}>{INSTALL}</pre></Panel>
          <Panel id="faq" title="Common questions">
            <dl className="faq">
              <dt>Is everything really free?</dt><dd>Yes. Every package is MIT licensed: use it in commercial products, change it, ship it. Nothing to buy.</dd>
              <dt>I used a licence key with 0.8. What now?</dt><dd>Nothing breaks: <code>registerEnterprise({'{'} licenseKey {'}'})</code> still works and the key is ignored. You can delete it.</dd>
              <dt>Where do I get help?</dt><dd>Open a GitHub issue, or use the form here. Sponsors get answers first.</dd>
              <dt>Why sponsor something free?</dt><dd>Sponsorship pays for maintenance, security fixes and new features, so the grid your product depends on keeps improving.</dd>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
