# Licensing & selling Aurum Grid

## Editions
- **Community** packages (`@aurum-grid/core`, `react`, `angular`, `vue`, `vanilla`, `migrate`) are MIT. They contain no
  licence check and never show a watermark.
- **Enterprise** packages (`@aurum-grid/enterprise`, `charts`, `gantt`, `dashboard`, `ai`, `mcp`, `license`, and `aurum-grid`)
  are under the Enterprise licence. The check below runs once `registerEnterprise()` is called. See [editions.md](editions.md).

## How it works
- No key → a 30-day evaluation starts on first use in each browser (stored in `localStorage`). After 30 days the grid shows a
  watermark and a console notice. The grid never stops working — breaking a customer's production app is worse than a watermark.
- A key is `AGRID1.<payload>.<signature>`, signed with **your** Ed25519 private key. The packages contain only the public key
  (`packages/license/src/public-key.ts`), so keys can't be forged.
- `registerEnterprise({ licenseKey })` or `LicenseManager.setLicenseKey(key)` (both from `@aurum-grid/enterprise`) → `valid` until the `expires` date, then `expired` (watermark returns).

## Before you sell
```bash
pnpm license:keygen --force         # creates keys/license-signing.private.pem (git-ignored) and embeds the new public key
pnpm license:issue "Acme Ltd" 1 3   # prints a 1-year key for 3 seats
```
Back up the private key offline. The key in this repo was generated during development — **replace it** before publishing.

## Taking payment
Use a merchant of record (e.g. Lemon Squeezy, Paddle, Stripe + a small webhook). On a successful $200 payment, call the
`license-issue` logic from a server function and email the key. Keep the private key only on that server.

## Honest limits
Client-side checks in a JavaScript library can be patched out by a determined user; signed keys stop key forgery and
casual sharing, and the licence agreement covers the rest. This is the same trade-off other commercial JS grids make.
