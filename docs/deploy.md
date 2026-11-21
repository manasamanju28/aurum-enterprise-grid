# Releasing Aurum Grid 0.7

A checklist for putting the two editions live: code on GitHub, packages on npm, the website, payments
and licence keys. Do the steps in order; each one says how to check it worked.

## 1. Merge the release into GitHub

Use **one** of the two patches:

- Already merged 0.6.0 (`aurum-grid-0.6.0-complete.patch`)? Apply `aurum-grid-0.6.0-to-0.7.0.patch` (only the 0.7.0 changes).
- Still on 0.5.2? Apply `aurum-grid-0.7.0-complete.patch` (0.6.0 and 0.7.0 together).

```bash
git checkout main && git pull
git checkout -b release-0.7.0
git am -3 aurum-grid-0.6.0-to-0.7.0.patch      # or: git am -3 aurum-grid-0.7.0-complete.patch
pnpm install && pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm e2e
git push -u origin release-0.7.0
```

Both patches were rehearsed: the complete one on `c3b2237` (v0.5.2) and on `d46016b`, the incremental one on the 0.6.0 commit;
each gives exactly the same files, and install, build, typecheck, lint and the 569 unit tests pass.

Open a pull request, wait for the **CI** workflow to pass, and merge it.

If you did steps 2–3 and 5–7 for 0.6.0, they are done: skip to step 4 (publish) and step 6 (website).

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
git tag v0.7.0 && git push origin v0.7.0
```

The **Release to npm** workflow runs every check, then publishes all packages (without npm provenance while the source repository is private) and
attaches the tarballs to a GitHub release. Check:

```bash
npm view @aurum-grid/core version license        # 0.7.0  MIT
npm view @aurum-grid/enterprise version license  # 0.7.0  SEE LICENSE IN LICENSE.md
```

Then in an empty folder: `npm install @aurum-grid/core` and create a grid; no watermark, no console
warning. Add `@aurum-grid/enterprise` and `registerEnterprise()`; grouping now works.

Check the one-prompt migration in any AG Grid project: `npx @aurum-grid/migrate --prompt` prints what it
would change and writes `AURUM_MIGRATION_PROMPT.md` next to `package.json`.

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
   - **Features** has the five new examples (Row numbers, wrapping & pinned rows; Custom components; Find, notes & toolbar; Subtotals & group layouts; Languages & theme objects), and **AG Grid compatibility** shows the updated table.

   The built site is also in `aurum-grid-website-0.7.0.zip` if you host it somewhere other than Netlify (upload the files as they are; it is a static site).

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

The videos from 0.6.0 still apply (they show features that are unchanged); the 0.7.0 features are shown
as live examples on the Features page. Videos (the website already uses smaller web copies of them):
- `aurum-grid-promo.mp4` (1:10, 16:9): YouTube, the website, LinkedIn and X headers.
- `aurum-grid-promo-square.mp4` (1:10, 1:1): LinkedIn, Instagram and X feeds, which show square video bigger.
- `aurum-grid-community-guide.mp4` (3:07): how to use the free edition, step by step.
- `aurum-grid-enterprise-guide.mp4` (5:15): every Enterprise feature, including charts, AI and MCP, step by step.

The videos have music and no voice-over, so they work muted in feeds. The website lists every
on-screen line as text under each video.

Suggested posts:
- npm and GitHub release notes: copy the 0.7.0 section of `CHANGELOG.md`.
- LinkedIn and X: the square promo, with a link to the website.
- YouTube: both step-by-step videos, with chapters (the times are in `apps/demo/src/videos.ts`).
- Reddit r/javascript and r/reactjs, and Hacker News "Show HN": the Community guide. Lead with the
  free MIT grid; don't lead with pricing.
- Describe Aurum Grid by what it does. "Works with AG Grid options" is fine; avoid "better than AG Grid".
