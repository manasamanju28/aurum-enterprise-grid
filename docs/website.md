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
| `VITE_FEEDBACK_ENDPOINT` | `https://formspree.io/f/feedback1` | Where the Feedback button sends messages (defaults to the contact endpoint) |
| `VITE_ANALYTICS_ENDPOINT` | `https://your-api.example.com/events` | Usage analytics, sent only after the visitor clicks "Allow analytics" |

4. **Deploys → Trigger deploy** so the settings take effect.
5. **Domain management → Add a domain** to use your own domain (HTTPS is automatic).

## Taking payments (Stripe Payment Link)

1. Stripe dashboard → **Product catalogue → Add product**: "Aurum Grid Developer licence", $200, recurring yearly.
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

## Feedback and usage analytics

- **Feedback**: every page has a *Feedback* button (bottom-left). Messages are saved in the visitor's browser and,
  when `VITE_FEEDBACK_ENDPOINT` (or `VITE_CONTACT_ENDPOINT`) is set, emailed to you via Formspree.
  Tip: make a separate Formspree form called "Aurum feedback" so feedback and sales enquiries land in different folders.
- **Analytics**: set `VITE_ANALYTICS_ENDPOINT` to an https URL that accepts `POST {session, events:[{name, at, page, props}]}`.
  Visitors then see a consent banner; nothing is sent until they click *Allow analytics*, and browsers sending
  Global Privacy Control / Do Not Track are treated as "no". Only page names, feature names (e.g. `grid.sort`) and
  button ids are recorded — never grid data, search text, emails or anything typed.
  Simple options: a small serverless function that writes to a database, or a PostHog/Plausible proxy endpoint.
- **More → Usage insights** shows what is collected in your own browser tab, so you can check it before switching on.

## What the site remembers

Each visitor's choices are kept in their own browser (localStorage), never sent anywhere:

- the theme they picked (first-time visitors get the light Ivory theme)
- every grid's layout: sorting, filters, column widths, order, visibility, pinning, grouping and page
- dismissed tips and banners, saved AI Studio reports, and the framework tab on the Features page

**Reset demo settings** in the footer clears all of it. Grids on the site opt out with `persistLayout={false}` on `GridView`; a saved layout is ignored automatically when a grid's columns change.

## Demo videos

The two product videos — **Aurum Grid Community** and **Aurum Grid Enterprise**, about 2 minutes each — play on their own page (**More → Product tour**, or the **Watch demo** button in the header), with a tab for each. A dismissible banner on the Trades page links to the Enterprise video.

**To replace the video or add a new one:**

1. Export an MP4 (H.264 video, AAC audio). Make it web-friendly so playback starts before the whole file downloads, for example:
   ```bash
   ffmpeg -i input.mp4 -c:v libx264 -preset veryfast -crf 28 -pix_fmt yuv420p -c:a aac -b:a 112k -movflags +faststart aurum-grid-community.mp4
   ```
   At CRF 27 a 2-minute 1080p video is about 10 MB.
2. Put the file and a poster image (a JPG about 1280 px wide) in `apps/demo/public/media/`.
3. Edit `apps/demo/src/videos.ts`: file names, length in seconds, and the chapter list. Each chapter has a start time and the headlines it shows, which also become the text version on the page.
4. Commit and push. Netlify redeploys automatically.

**Notes:**
- Videos and chapters can be shared as links: `#/tour?v=enterprise&t=73` opens the Enterprise video at 1:13.
- The video loads only when a visitor presses play (`preload="metadata"`).
- Plays, chapter jumps, the halfway point and completion are recorded as analytics events. They are sent to your analytics endpoint only after a visitor consents.
- To host a large video elsewhere (a CDN), set `VITE_PROMO_VIDEO_URL` / `VITE_COMMUNITY_VIDEO_URL` / `VITE_ENTERPRISE_VIDEO_URL`. You must also add that origin to `media-src` in the Content-Security-Policy in `netlify.toml`, or browsers will block the video.
- Git is fine for a video of this size (GitHub warns above 50 MB per file and refuses files over 100 MB). For longer videos, use a CDN.

## Making changes later

1. Edit the code (or apply an update patch) and push to `main` → Netlify redeploys the site automatically.
2. To publish a new npm version: `pnpm release 0.3.1 --tag` then `git push origin main --follow-tags`
   → GitHub Actions tests, builds and publishes every package.
