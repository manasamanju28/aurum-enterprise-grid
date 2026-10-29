# Website: deploy, settings and updates

## One-time setup (Netlify, automatic deploys)

1. In Netlify: **Add new site → Import an existing project → GitHub** and pick this repository.
2. Netlify reads `netlify.toml` — build command and publish folder are already set. Click **Deploy**.
3. **Site configuration → Environment variables**, add:

| Variable | Example | What it does |
|---|---|---|
| `VITE_CHECKOUT_URL` | `https://buy.stripe.com/abc123` | "Buy now" button and the watermark's "Buy a licence" link |
| `VITE_CONTACT_ENDPOINT` | `https://formspree.io/f/xyzabcd` | Contact form submissions (JSON POST) |
| `VITE_SALES_EMAIL` | `sales@yourdomain.com` | Fallback for the contact form (opens the visitor's email app) |
| `VITE_SECURITY_EMAIL` | `security@yourdomain.com` | Shown on the Security page for vulnerability reports |

4. **Deploys → Trigger deploy** so the settings take effect.
5. **Domain management → Add a domain** to use your own domain (HTTPS is automatic).

## Taking payments (Stripe Payment Link)

1. Stripe dashboard → **Product catalogue → Add product**: "Aurum Grid Developer licence", $50, recurring yearly.
2. **Create payment link**, tick **"Let customers adjust quantity"** (one per developer).
3. Under **After payment**, choose a confirmation message telling the customer their key arrives by email.
4. Copy the link into `VITE_CHECKOUT_URL`.
5. When a payment arrives, issue a key on **your** computer and email it to the customer:
   `node scripts/license-issue.mjs "Customer Ltd" 1 5`   (licensee, years, seats)

## Your licence signing key (do this once, before selling)

Licence keys are signed with a private key that only you hold; the library contains the matching public key.

1. In the project folder run `node scripts/license-keygen.mjs --force`.
   It creates `keys/license-signing.private.pem` (git-ignored — never commit it) and writes the new
   public key into `packages/license/src/public-key.ts`.
2. **Back up the private key** somewhere safe (a password manager or an encrypted drive). If you lose it you
   cannot issue renewals; if it leaks, anyone can create keys.
3. Commit the updated `public-key.ts` and release a new version so customers' keys verify.

## Contact form (Formspree, free tier)

Create a form at formspree.io, copy its endpoint URL into `VITE_CONTACT_ENDPOINT`, redeploy. Messages arrive
in your inbox. Without it, set `VITE_SALES_EMAIL` and the form opens the visitor's email app instead.

## Making changes later

1. Edit the code (or apply an update patch) and push to `main` → Netlify redeploys the site automatically.
2. To publish a new npm version: `pnpm release 0.3.1 --tag` then `git push origin main --follow-tags`
   → GitHub Actions tests, builds and publishes every package.
