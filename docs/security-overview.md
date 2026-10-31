# Aurum Grid — Security overview for reviewers

This document is for information-security, architecture and procurement teams evaluating Aurum Grid.
It states what the library does, what it does not do, and what remains the integrating application's job.
No software can be guaranteed "100% secure"; the aim here is that every claim is specific and verifiable
in the source code and the automated tests.

## 1. What Aurum Grid is

A client-side JavaScript/TypeScript library that renders data grids, charts and dashboards in the browser.
It has **no server component**. It stores nothing outside the browser unless the integrating application
configures a sync endpoint or AI gateway.

## 2. Architecture and data flow

| Data | Where it goes |
|---|---|
| Row data passed to the grid | Kept in browser memory only |
| User layout / saved views (optional) | `localStorage` in the user's browser, only if `gridKey` is set |
| Licence key | Verified offline (Ed25519); never transmitted |
| Exports (CSV, Excel, JSON, XML, PDF) | Generated in the browser and downloaded by the user |
| AI features (default) | Local deterministic rules — no network |
| AI gateway (optional) | HTTPS only, no redirects, no referrer; a **redacted summary** is sent, not raw rows |
| Import/sync (optional) | Your own REST endpoint, HTTPS only |

There is **no telemetry** and **no phone-home**.

## 3. Supply chain

- **Zero third-party runtime dependencies.** Published `@aurum-grid/*` packages depend only on each other.
- Lockfile frozen in CI (`pnpm install --frozen-lockfile`).
- `pnpm audit --prod --audit-level high` runs on every CI build and every release.
- `pnpm audit` (all dependencies, including developer tooling) reported no known vulnerabilities at the 0.5.1 release.
- GitHub Actions are pinned to full commit SHAs; workflows use least-privilege permissions.
- Dependabot opens weekly update PRs for development tooling and GitHub Actions.
- A CycloneDX SBOM is attached to every GitHub release (`pnpm sbom`).
- Releases are built and published by GitHub Actions from a tagged commit; maintainers use npm 2FA.
- npm provenance attestations require a public source repository; they will be enabled if the source repository is made public.

## 4. Browser security controls

| Threat | Control | Where |
|---|---|---|
| XSS / HTML injection | No `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval` or `new Function` in the library (ESLint-enforced). All text via `textContent`. | `packages/core/src/utils.ts` (`h()`), `eslint.config.mjs` |
| Dangerous URLs | URL attributes (`href`, `src`, `action`, `formaction`, `xlink:href`, `poster`, `data`, `cite`, `background`, `ping`) restricted to http(s), mailto, blob, relative and image data URLs; `srcdoc` is never set. | `isSafeUrl()`, `h()` |
| Inline handlers | `on*` attributes are never set from strings. | `h()` |
| Strict CSP | Works under `script-src 'self'; style-src 'self'` (no `unsafe-inline`) and `require-trusted-types-for 'script'`. | `e2e/csp.spec.ts` |
| CSV / formula injection | Cells beginning with `= + - @ \t \r` are prefixed on export. | `csvEscape()` |
| Prototype pollution | `__proto__`, `prototype`, `constructor` rejected in field paths (read and write); inherited methods are never returned as data; import headers sanitised; AI and tool arguments checked with own-property lookups. | `getPath()/setPath()`, `import.ts`, `validateJson()` |
| Malicious files | Import checks type/size (10 MB) and caps rows/columns. Decompressed size is counted while decompressing, so a ZIP that lies about its size is stopped (zip-bomb guard). Workbook XML with a DTD is refused (entity expansion / XXE). Files never leave the browser. | `enterprise/src/import.ts`, `excel.ts` |
| Formula abuse | Both formula engines are closed parsers (no `eval`), read own data fields only, and cap length and nesting depth. | `core/src/formula.ts`, `dashboard/src/studio.ts` |
| AI agents | Tool arguments schema-checked; tools that need approval are refused if no approval prompt is configured (fail closed); caps on turns, tool calls, history, answer and token size. | `ai/src/agent.ts` |
| ReDoS | User input is escaped before use in regular expressions; quick filter uses substring matching. | `ai/src/commands.ts` |
| Clickjacking (website) | `frame-ancestors 'none'`, `X-Frame-Options: DENY`. | `netlify.toml` |
| Website hardening | CSP with Trusted Types enforced, HSTS, `nosniff`, COOP and CORP `same-origin`, restrictive Permissions-Policy. Every page is tested under the production CSP. | `netlify.toml`, `e2e/site-csp.spec.ts` |

### Recommended Content-Security-Policy for host applications

```
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:;
connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none';
require-trusted-types-for 'script'
```

## 5. Data-protection features

- **Column masking** (`colDef.mask`) hides PII in cells, tooltips, copy, every export format, charts,
  `getCellValue()` and the quick filter. Sorting, filtering and editing are disabled while masked.
  *Limitation:* masking is a presentation control — the raw value is still in browser memory. If a user must
  never receive a value, remove or mask it on the server.
- **Audit trail** (`createAuditTrail`) records user, timestamp, action, cell and old → new values, chained
  with SHA-256. `verify()` / `verifyAuditChain()` detect any alteration, deletion or re-ordering. Masked
  columns are logged masked. Stream records to your SIEM with `onRecord`; the browser copy is for display.
- **Change tracking** and **anomaly detection** run entirely in the browser.

## 6. Licensing mechanism

Licence keys are Ed25519-signed and verified offline. An expired or missing key never breaks the host
application: it shows a watermark and a console notice. As with any client-side check, a determined developer
could bypass it; the licence agreement, not the code, is the enforcement mechanism.

## 7. Vulnerability disclosure

Report vulnerabilities privately through the contact address on the website's Security page.
We acknowledge within two business days, fix critical issues as a priority and publish patched versions with
a changelog entry. Please do not publish details before a fix is available.

## 8. Common questionnaire answers

| Question | Answer |
|---|---|
| Does the product process or store our data on your servers? | No. It runs entirely in your users' browsers. |
| Does it make network calls? | Only to endpoints you configure (AI gateway, sync). None by default. |
| Third-party components? | None at runtime. |
| Encryption in transit? | All optional network calls are HTTPS-only. |
| Authentication / authorisation? | Provided by your application; masking and the audit trail take your user/role. |
| Logging / audit? | Hash-chained audit trail with export and streaming. |
| Secure development? | TypeScript strict mode, ESLint security rules, 300+ unit tests including seeded fuzz tests of every parser, browser tests including strict CSP and script-injection payloads, dependency audit in CI. |
| Security testing? | Internal security review with static analysis, fuzzing and browser injection tests: see `docs/security-review.md`. An independent penetration test has **not** yet been carried out. |
| Accessibility? | Designed and tested to WCAG 2.2 AA (automated axe-core audit plus scripted keyboard checks); see `docs/accessibility.md`. |
