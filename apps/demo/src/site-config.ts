/**
 * Business settings for the website. Set them as environment variables in your host
 * (Netlify: Site configuration → Environment variables) and redeploy — no code changes needed.
 *
 *   VITE_CHECKOUT_URL     Stripe Payment Link (or Lemon Squeezy / Paddle checkout), https only
 *   VITE_SALES_EMAIL      Where "Contact sales" emails go when no form endpoint is set
 *   VITE_CONTACT_ENDPOINT Form backend that accepts a JSON POST (e.g. Formspree), https only
 *   VITE_SECURITY_EMAIL   Address for vulnerability reports (shown on the Security page)
 */
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

/** Accept only absolute https URLs without embedded credentials. */
export function safeHttpsUrl(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === 'https:' && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}

const EMAIL_RE = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i;
export const isEmail = (v: string) => EMAIL_RE.test(v.trim()) && v.length <= 254;
const safeEmail = (v: string | undefined) => (v && isEmail(v) ? v.trim() : null);

export const SITE = {
  product: 'Aurum Grid',
  pricePerDeveloper: 200,
  currency: 'USD',
  trialDays: 30,
  /** Live Stripe Payment Link ($200/developer/year, quantity = developers). Env var overrides. */
  checkoutUrl: safeHttpsUrl(env.VITE_CHECKOUT_URL) ?? 'https://buy.stripe.com/4gMbJ0gUTbFT5l2a7ffbq00',
  contactEndpoint: safeHttpsUrl(env.VITE_CONTACT_ENDPOINT),
  salesEmail: safeEmail(env.VITE_SALES_EMAIL) ?? 'manasaneelavar@gmail.com',
  securityEmail: safeEmail(env.VITE_SECURITY_EMAIL) ?? 'manasaneelavar@gmail.com',
  npmUrl: 'https://www.npmjs.com/package/aurum-grid',
} as const;

/** True when visitors have a way to reach you (form endpoint or email). */
export const canContact = () => !!(SITE.contactEndpoint || SITE.salesEmail);
