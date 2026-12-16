/**
 * Business settings for the website. Set them as environment variables in your host
 * (Netlify: Site configuration → Environment variables) and redeploy — no code changes needed.
 *
 *   VITE_SPONSOR_URL      Where "Become a sponsor" goes (e.g. GitHub Sponsors); without it the button opens the contact form
 *   VITE_SALES_EMAIL      Where contact-form emails go when no form endpoint is set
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
  githubUrl: 'https://github.com/manasamanju28/aurum-enterprise-grid',
  sponsorUrl: safeHttpsUrl(env.VITE_SPONSOR_URL),
  contactEndpoint: safeHttpsUrl(env.VITE_CONTACT_ENDPOINT),
  salesEmail: safeEmail(env.VITE_SALES_EMAIL) ?? 'manasaneelavar@gmail.com',
  securityEmail: safeEmail(env.VITE_SECURITY_EMAIL) ?? 'manasaneelavar@gmail.com',
  npmUrl: 'https://www.npmjs.com/package/aurum-grid',
} as const;

/** True when visitors have a way to reach you (form endpoint or email). */
export const canContact = () => !!(SITE.contactEndpoint || SITE.salesEmail);
