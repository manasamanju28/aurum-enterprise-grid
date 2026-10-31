import { useEffect, useRef, useState } from 'react';
import { Btn, Icon } from './components';
import { SITE, isEmail, safeHttpsUrl } from './site-config';
import { track } from './analytics';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
/** Where feedback goes: VITE_FEEDBACK_ENDPOINT, else the contact form endpoint (e.g. Formspree). */
export const FEEDBACK_ENDPOINT = safeHttpsUrl(env.VITE_FEEDBACK_ENDPOINT) ?? SITE.contactEndpoint;

export interface FeedbackItem { at: string; page: string; rating: number; topic: string; message: string; email?: string }
const KEY = 'aurum-demo.feedback';
export function storedFeedback(): FeedbackItem[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as FeedbackItem[]; } catch { return []; }
}
function remember(f: FeedbackItem) {
  try { localStorage.setItem(KEY, JSON.stringify([f, ...storedFeedback()].slice(0, 50))); } catch { /* storage blocked */ }
  window.dispatchEvent(new CustomEvent('aurum-demo:feedback'));
}

const FACES = [
  { v: 1, e: '😞', label: 'Very poor' }, { v: 2, e: '😕', label: 'Poor' }, { v: 3, e: '😐', label: 'Okay' },
  { v: 4, e: '🙂', label: 'Good' }, { v: 5, e: '😍', label: 'Excellent' },
];
const TOPICS = ['Bug', 'Idea', 'Question', 'Praise'];
// eslint-disable-next-line no-control-regex -- strip control characters from free text
const clean = (s: string, n: number) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, n);

export function FeedbackWidget({ page }: { page: string }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [topic, setTopic] = useState('Idea');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [details, setDetails] = useState(true);
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [err, setErr] = useState<string | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    (dialog.current?.querySelector('input,button') as HTMLElement | null)?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  const close = () => {
    setOpen(false);
    if (state === 'sent') { setState('idle'); setRating(0); setMessage(''); }
    btn.current?.focus();
  };
  const submit = async () => {
    const msg = clean(message, 2000);
    if (!rating && !msg) { setErr('Pick a rating or tell us what you think.'); return; }
    if (email && !isEmail(email)) { setErr('That email address doesn\'t look right.'); return; }
    setErr(null);
    const item: FeedbackItem = { at: new Date().toISOString(), page, rating, topic, message: msg, email: email.trim() || undefined };
    remember(item);
    track('feedback', { rating, topic });
    if (!FEEDBACK_ENDPOINT) { setState('sent'); return; }
    setState('sending');
    try {
      const context = details ? { page, url: location.pathname + location.hash, viewport: `${innerWidth}×${innerHeight}`, language: navigator.language, theme: document.documentElement.dataset.scheme ?? '' } : undefined;
      const res = await fetch(FEEDBACK_ENDPOINT, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ _subject: `[Aurum Grid feedback] ${topic} · ${rating ? `${rating}/5` : 'no rating'} · ${page}`, ...item, context }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setState('sent');
    } catch {
      setState('error');
    }
  };
  return (
    <>
      <button ref={btn} type="button" className="feedback-fab" onClick={() => setOpen(true)} aria-haspopup="dialog" data-testid="feedback-open">
        <Icon name="note" />Feedback
      </button>
      {open && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
          <div ref={dialog} className="modal feedback-modal" role="dialog" aria-modal="true" aria-labelledby="fb-title">
            <div className="panel-head">
              <div className="panel-head-text"><h2 id="fb-title"><Icon name="note" />Share feedback</h2><p className="panel-desc">It goes straight to the team building Aurum Grid.</p></div>
              <button type="button" className="icon-btn" aria-label="Close feedback" onClick={close}>×</button>
            </div>
            {state === 'sent' ? (
              <div className="fb-body empty-state" role="status" data-testid="feedback-sent">
                <strong><Icon name="check" /> Thank you — that really helps.</strong>
                <span>{email ? 'We\'ll reply by email if we need more detail.' : 'We read every message.'}</span>
                <Btn variant="primary" onClick={close}>Close</Btn>
              </div>
            ) : (
              <form className="fb-body" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
                <fieldset className="fb-faces">
                  <legend className="ctl-label">How is your experience?</legend>
                  {FACES.map((f) => (
                    <label key={f.v} className={`fb-face ${rating === f.v ? 'is-on' : ''}`} title={f.label}>
                      <input type="radio" name="fb-rating" value={f.v} checked={rating === f.v} onChange={() => setRating(f.v)} aria-label={f.label} />
                      <span aria-hidden="true">{f.e}</span>
                    </label>
                  ))}
                </fieldset>
                <fieldset className="fb-topics">
                  <legend className="ctl-label">What's it about?</legend>
                  {TOPICS.map((t) => (
                    <label key={t} className={`chip ${topic === t ? 'chip-active' : ''}`}>
                      <input type="radio" className="sr" name="fb-topic" value={t} checked={topic === t} onChange={() => setTopic(t)} />{t}
                    </label>
                  ))}
                </fieldset>
                <label className="ctl"><span className="ctl-label">Tell us more</span>
                  <textarea className="control" rows={4} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="What worked, what didn't, what you'd like to see…" data-testid="feedback-message" />
                </label>
                <label className="ctl"><span className="ctl-label">Email (optional, for a reply)</span>
                  <input className="control" type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
                </label>
                <label className="check"><input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} /> Include page and screen size (no personal data)</label>
                {err && <p className="field-error" role="alert">{err}</p>}
                {state === 'error' && <p className="field-error" role="alert">We couldn't send that right now — it's saved on this device. Please try again later.</p>}
                <div className="form-actions">
                  <Btn type="submit" variant="primary" disabled={state === 'sending'} data-testid="feedback-send">{state === 'sending' ? 'Sending…' : 'Send feedback'}</Btn>
                  <Btn variant="ghost" onClick={close}>Cancel</Btn>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/** "Was this page helpful?" — one click, tracked as a count only. */
export function PageHelpful({ page }: { page: string }) {
  const [answered, setAnswered] = useState<string | null>(null);
  useEffect(() => setAnswered(null), [page]);
  if (answered) return <span className="helpful" role="status">Thanks for letting us know.</span>;
  return (
    <span className="helpful">Was this page helpful?
      <button type="button" onClick={() => { track('page_helpful', { page, value: 'yes' }); setAnswered('yes'); }} aria-label="Yes, helpful">👍</button>
      <button type="button" onClick={() => { track('page_helpful', { page, value: 'no' }); setAnswered('no'); }} aria-label="No, not helpful">👎</button>
    </span>
  );
}
