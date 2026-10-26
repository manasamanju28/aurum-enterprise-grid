# Security

## Reporting a vulnerability

Please email **security@your-domain.example** (replace before publishing) with steps to reproduce.
Do not open a public issue. We aim to acknowledge reports within 2 working days and to ship a fix
for confirmed high-severity issues within 14 days. Supported versions: the latest minor release.

## How Aurum Grid is built to be safe by default

**Rendering**
- The libraries never assign `innerHTML`; an ESLint rule (`no-restricted-properties`) blocks it in CI.
  Cell values, headers, menus, tooltips and chart labels are set with `textContent` or DOM APIs,
  so data cannot inject markup or script.
- Custom renderers you write receive DOM elements, not HTML strings.
- No `eval` or `new Function` in any published package. Calculated columns use a small parser
  (`compileFormula`) with an allow-list of operators and functions.
  (The demo's code playground compiles examples in the browser; that code is not shipped in the packages.)

**Data in and out**
- CSV export escapes cells starting with `= + - @` or tab/CR, which blocks spreadsheet formula injection.
- File import (`inspectFile`) checks extension *and* magic bytes, rejects legacy `.xls` and anything that is
  not CSV/XLSX, and enforces limits (10 MB, 50,000 rows, 200 columns by default).
- XLSX reading guards against zip bombs (200 MB total decompressed, and every entry must match its declared size).
- Imported headers are sanitised into safe field names: control and bidi characters removed,
  `__proto__`, `constructor`, `prototype` and similar names renamed, duplicates de-duplicated.

**Network**
- WebSocket feeds require `wss://` (plain `ws://` only for localhost), refuse URLs with credentials,
  ignore non-text frames and drop messages over 5 MB.
- REST saving (`GridSync`) requires `https://` (plain `http://` only for localhost), sends JSON only,
  serialises requests and times them out.
- AI gateways require `https://`. Model keys stay on your server; the browser never holds them.

**AI and privacy**
- With no gateway configured, every AI feature runs locally with deterministic rules. Nothing leaves the browser.
- With a gateway, Aurum Grid sends the question plus an aggregate summary (field names, types, totals,
  category counts). Raw rows are never sent. Category values that occur fewer than 3 times are redacted.
  Sample values are off by default; when enabled they are masked (e.g. `S••••s`).
- Every request states its policy (`rawRows: false`) so your gateway can enforce it.
- Changes proposed by an AI agent require explicit approval and can be undone.

**Licensing**
- Licence keys are Ed25519-signed and verified offline with WebCrypto; no phone-home.
- An expired or invalid licence shows a watermark and console notice. It never breaks your application.

**Supply chain**
- Zero runtime dependencies outside the `@aurum-grid/*` packages (React/Vue adapters use your framework as a peer).
- Releases are published from CI with npm provenance (`--provenance`), after `pnpm audit`, type-checks, lint,
  unit tests and end-to-end tests.

## Content Security Policy

Aurum Grid works under a strict CSP: `script-src 'self'` (no `unsafe-eval`) and `style-src 'self' 'unsafe-inline'`.
Inline styles are used for column widths and virtual-scroll positions.
