# Releasing Aurum Grid 0.6: Community and Enterprise

A checklist for putting the two editions live: code on GitHub, packages on npm, the website, payments
and licence keys. Do the steps in order; each one says how to check it worked.

## 1. Merge the release into GitHub

```bash
git checkout main && git pull
git checkout -b release-0.6.0
git am -3 aurum-grid-0.6.0-complete.patch
pnpm install && pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm e2e
git push -u origin release-0.6.0
```

Open a pull request, wait for the **CI** workflow to pass, and merge it.

## 2. Replace the development signing key (once, before selling)

The key pair in this repository was made during development. Make your own and keep the private half
off GitHub:

```bash
pnpm license:keygen --force        # writes keys/license-signing.private.pem and embeds the new public key
git add packages/license/src/public-key.ts && git commit -m "Production licence public key" && git push
```

Back up `keys/license-signing.private.pem` offline (a password manager or an encrypted drive). Anyone
with it can issue keys. Check: `pnpm license:issue "Test" 1 1` prints a key, and pasting it on the
website's Pricing page shows "Licensed to Test".

## 3. npm: the organisation and the token (once)

1. Sign in at npmjs.com with 2FA on. **Add organisation → `aurum-grid`** (free plan is fine: all packages are public).
2. Check the unscoped name is yours: `npm view aurum-grid`. If someone else owns it, rename `packages/aurum-grid`
   to `@aurum-grid/all` before publishing.
3. **Access tokens → Generate new token → Granular**, with read and write on the `@aurum-grid` scope and
   `aurum-grid`. In GitHub: **Settings → Environments → New environment `npm`**, then add the secret `NPM_TOKEN`.

## 4. Publish both editions to npm

Every package is public on npm. Community packages are MIT; Enterprise packages carry the Enterprise
licence and run as a 30-day trial until a key is set.

```bash
git checkout main && git pull
git tag v0.6.0 && git push origin v0.6.0
```

The **Release to npm** workflow runs every check, then publishes all packages with npm provenance and
attaches the tarballs to a GitHub release. Check:

```bash
npm view @aurum-grid/core version license        # 0.6.0  MIT
npm view @aurum-grid/enterprise version license  # 0.6.0  SEE LICENSE IN LICENSE.md
```

Then in an empty folder: `npm install @aurum-grid/core` and create a grid; no watermark, no console
warning. Add `@aurum-grid/enterprise` and `registerEnterprise()`; grouping now works.

| Edition | Packages |
| --- | --- |
| Community (MIT) | `@aurum-grid/core`, `@aurum-grid/react`, `@aurum-grid/angular`, `@aurum-grid/vue`, `@aurum-grid/vanilla`, `@aurum-grid/migrate` |
| Enterprise | `@aurum-grid/enterprise`, `@aurum-grid/charts`, `@aurum-grid/gantt`, `@aurum-grid/dashboard`, `@aurum-grid/ai`, `@aurum-grid/mcp`, `@aurum-grid/license`, `aurum-grid` |

## 5. Stripe: the Enterprise price

1. Stripe → **Product catalogue → Add product**: "Aurum Grid Enterprise — developer licence",
   **$200, recurring, yearly**. If you made a $50 product before, archive its price.
2. **Create payment link** from the $200 price; tick **Let customers adjust quantity** (one per developer).
3. **After payment**: show a message saying the licence key arrives by email within one business day.
4. Copy the link; you need it in step 6.

## 6. The website

The site deploys from `main` through Netlify (`netlify.toml` has the settings).

1. Netlify → **Site configuration → Environment variables**:
   - `VITE_CHECKOUT_URL` = the Stripe payment link from step 5
   - `VITE_CONTACT_ENDPOINT` (or `VITE_SALES_EMAIL`) so the contact form reaches you
2. **Deploys → Trigger deploy → Clear cache and deploy site**.
3. Check on the live site:
   - **Pricing** shows Community (Free) and Enterprise ($200 per developer per year), and **Buy now** opens Stripe.
   - **Get started** shows both tracks.
   - **Big data** loads 1,000,000 rows.
   - **Product tour** plays both videos.

## 7. Onboarding each Enterprise customer

When Stripe emails you about a payment:

```bash
pnpm license:issue "Customer Ltd" 1 5     # licensee, years, seats
```

Email the key with a link to the website's **Get started → Enterprise** page, which walks them through
`registerEnterprise({ licenseKey })`, keeping the key in an environment variable, and renewing. Keep a
simple record of customer, seats, key expiry date and invoice, and email a renewal reminder a month
before the key expires (after expiry their grids show the notice again).

## 8. Announce

Post the two videos from the website release:
- `aurum-grid-community.mp4` (with `aurum-grid-community-thumb.jpg`): the free edition.
- `aurum-grid-enterprise.mp4` (with `aurum-grid-enterprise-thumb.jpg`): Enterprise.

Suggested posts: npm and GitHub release notes (copy the 0.6.0 section of `CHANGELOG.md`), LinkedIn,
X, Reddit r/javascript and r/reactjs (Community video), and Hacker News "Show HN" for the Community
launch.
