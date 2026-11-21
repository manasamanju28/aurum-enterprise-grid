# Security and QA review — Aurum Grid 0.8 (21 November 2026)

**Type:** internal review and automated penetration testing by the development team. As before, this is
**not** an independent penetration test; a bank will still want one from an accredited firm (CREST in the UK).

## Summary

| Severity | Found | Fixed |
|---|---|---|
| High | 1 | 1 |
| Medium | 4 | 4 |
| Low | 8 | 8 |

### High

- **H-1 Expression strings ran as JavaScript.** Column-definition strings (`valueGetter: "data.a * data.b"`,
  `valueFormatter`, `cellClassRules`…) were compiled with `new Function`. Column definitions loaded from a
  server or an admin screen could therefore run arbitrary script in every user's browser, and the strings
  failed under the recommended CSP. *Fix:* a closed expression evaluator (`safe-expression.ts`): no `eval`
  or `new Function`; reads only the values it is given; no prototypes, constructors, globals or page objects;
  calls limited to an allow-list. Apps that really need full JavaScript can opt in with
  `setExpressionCompiler`. *Tests:* `core/test/safe-expression.test.ts` (25 attack strings), browser test.

### Medium

- **M-1 PDF links accepted any scheme.** `processCellHyperlinkCallback` values such as `javascript:` or
  `file:` were written as PDF link actions. *Fix:* only `https:`, `http:` and `mailto:`.
- **M-2 Shared view links and saved state were trusted.** A crafted link could set non-numeric widths,
  arbitrary pinned/sort values, unknown aggregation names (reaching inherited members), a 10^12 page size or a
  100,000-character quick filter. *Fix:* `setState` validates every field; aggregation names must be built-in
  or the app's own.
- **M-3 Comparison and Gantt CSV exports could carry live spreadsheet formulas** (`=HYPERLINK(…)`), the Gantt
  one when the cell also needed quotes. *Fix:* both use the shared `toCsv`, which neutralises formulas.
- **M-4 Denial of service with large data.** `forEachNodeAfterFilter` (and so column insights, colour rules
  and the data check) was quadratic: 20,000 rows took 28 s, 100,000 rows never finished. `Math.min(...values)`
  overflowed the stack above ~120,000 values (aggregation, range totals, charts, formulas). PDF export of a
  50,000-character cell never finished. *Fix:* linear algorithms and loops; PDF text fitting by binary search
  with a 20,000-character cap per cell. 100,000 rows now: insights 92 ms, data check 174 ms, compare 620 ms.

### Low

- L-1 A cell holding an object with a circular reference crashed rendering and JSON export → `safeJson`.
- L-2 An invalid `Date` crashed exports (`toISOString` throws) → empty text.
- L-3 Selection updates were quadratic with large selections → sets.
- L-4 Colour-rule colours and icon names from saved state were not validated → plain colours and known names only.
- L-5 `setDataValue` on a total row threw a misleading "not in a live grid" error.
- L-6 Excel serial dates out of range threw during import → kept as numbers.
- L-7 Two website pages scrolled sideways on phones.
- L-8 Netlify built with Node 20 (end of life) → Node 22.

### New surfaces tested with no findings

- Script injection in the explain panel, comparison marks and tooltips, column insights, colour rules panel
  and data check (browser test with 9 payload types).
- PDF content-stream injection from cell text; malformed fonts (400 mutations) and images (300 random PNGs,
  a 100,000 × 100,000 header) are refused cleanly.
- HarfBuzz PDF shaping under the production CSP (`'wasm-unsafe-eval'` only).
- Dependency audit: no known vulnerabilities.

### QA additions

- Every page on a phone; every docs page and every internal link; every "See it running" link.
- Awkward data (empty, null, missing values, odd types, duplicates, 1 MB text, unicode, cycles) through every
  user operation, and 100,000-row timings.

---

# Internal security review — Aurum Grid 0.5.1

**Date:** 30 October 2026
**Scope:** every published `@aurum-grid/*` package and `aurum-grid`, the demo website, the MCP server, and the build and release pipeline.
**Type:** internal self-assessment, carried out with automated tools and code review.

> **This is not a penetration test.** It was done by the people who built the product, not by an independent tester. Banks will usually ask for a test by an independent, accredited firm (in the UK, typically CREST). Use this document to show the work done so far and to brief that firm, not as a replacement for its report.

## Summary

| Severity | Found | Fixed | Accepted (documented) |
|---|---|---|---|
| Critical / High in shipped code | 0 | – | – |
| Medium | 3 | 3 | 0 |
| Low | 9 | 9 | 0 |
| Accepted risks (by design) | 4 | – | 4 |

Every fix has a test that fails on the old code and passes on the new. All tests now run in CI on every build:

- 326 unit tests, including 36 new fuzz and abuse tests
- 77 browser tests, including 5 new injection and file-abuse tests

## Method

1. **Attack-surface map.** Every place untrusted data enters the product, listed below.
2. **Static analysis.**
   - Semgrep 1.183.0 with the 200 open-source JavaScript and TypeScript rules from `github.com/semgrep/semgrep-rules`. Rules commit: 16b9e6d (21 Oct 2026).
   - 363 results in total:
     - 285 were "text not internationalised" style notes.
     - The 78 others were reviewed one by one. All were false positives (details below).
   - ESLint already blocks `innerHTML`, `eval`, `new Function` and similar in the library.
3. **Fuzzing.** Seeded random and hostile input against every parser, at thousands of cases per target. The checks after each case:
   - only the documented error type is thrown
   - nothing hangs
   - `Object.prototype` is never modified
4. **Browser injection tests.** Script-injection payloads (each tries to set `window.__xss`) are placed in every surface the grid renders, in real Chromium.
   - A control test proves the detector catches a real injection.
5. **AI review.** Checked against the [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/). OWASP's own site lists the 2025 edition as current.
6. **Website headers.** Checked against the shipped `netlify.toml`. The whole site is tested under the production Content-Security-Policy.
7. **Supply chain.**
   - dependency audit, including developer tooling
   - secret scan of the full git history
   - contents of every npm tarball
   - CI workflow permissions and pinning

## Attack surface

| Entry point | Who controls it | Main risks |
|---|---|---|
| Row data, column headers, values from servers | Host app / its users | Script injection when rendered; prototype pollution via field names |
| CSV / XLSX import | End user (file upload) | Malicious files: zip bombs, XML entity attacks, formula injection, hostile headers |
| Calculated columns and Studio formulas | Developer or end user | Code execution, reading object internals, stack exhaustion |
| Exports (CSV, Excel, XML, JSON, clipboard) | Data | Spreadsheet formula injection, broken XML |
| AI: structured state, agent tool calls, model text | The AI model, which prompt injection in the data can steer | Excessive agency, invalid state, data disclosure, runaway cost |
| AI gateway / model endpoints | Developer config | Insecure transport, credential leaks |
| WebSocket feed, sync endpoint | Developer config + server | Insecure transport, malformed messages |
| Licence key | Anyone | Forgery |
| Saved views, Studio reports, dashboards (`localStorage`) | Same browser | Malformed or tampered state |
| MCP server (stdio) | Connected AI client | Invalid arguments, writes, oversized output |
| Website | Visitors | Injection, framing, header weaknesses |
| CI / npm publishing | Repository | Compromised actions or dependencies, leaked secrets |

## Findings

### Medium

**M-1 — Excel import: zip-bomb check trusted the size the file declared.**
- *Problem:* the 200 MB limit used the uncompressed size written in the ZIP header. The real size was checked only after the whole entry had been decompressed into memory.
- *Impact:* a crafted file of about 200 KB that claims 100 bytes but expands to gigabytes could exhaust the browser tab's memory. Only the uploading user's own session is affected; no data is exposed.
- *Fix:* `excel.ts` now counts bytes while decompressing and stops as soon as the declared size (or the remaining budget) is exceeded.
- *Tests:*
  - `enterprise/test/fuzz.test.ts`, "a ZIP that lies about its size"
  - `e2e/injection.spec.ts`, "zip bomb", which runs in real Chromium: a 200 MB expansion is refused in under 2 s

**M-2 — AI agent: tools that need approval ran when no approval prompt was configured.**
- *Problem:* `createAgent` asked for approval only if the developer passed an `approve` callback. Without one, tools marked `requiresApproval` (such as `remove_widget`) ran silently.
- *Impact:* a model steered by prompt injection could take a destructive action that the developer believed was gated (OWASP LLM06, excessive agency).
- *Fix:* fail closed. Without `approve`, those tools are refused.
- *Test:* `ai/test/fuzz.test.ts`, "fail closed".

**M-3 — Developer tooling had 16 published advisories (3 critical, 2 high).**
- *Problem:* the advisories were in `vitest` 2.1.9 (plus `tinypool`, `@vitest/mocker` and its bundled `vite` 5), `@playwright/test` 1.48.2 and `esbuild` 0.21.5.
- *Impact:* none of these ship in the npm packages, and `pnpm audit --prod` was already clean. They affect developer machines and CI, for example the Vitest UI server or the Vite dev server. Banks scanning the repository would still flag them.
- *Fix:* upgraded to `vitest` 4.1.12, `@playwright/test` 1.64.1, `vite` 6.4.5 and `esbuild` 0.28.2. `pnpm audit` (all dependencies) now reports no known vulnerabilities.

### Low

**L-1 — AI argument checks could be bypassed with built-in property names.**
- *Problem:* `validateJson` looked up schema properties with normal property access, so keys such as `constructor`, `toString` or `__proto__` matched inherited members:
  - they passed `additionalProperties: false`
  - they satisfied `required`
- `NaN` and `Infinity` were also accepted as numbers.
- *Impact:* unexpected keys and values from a model could reach the grid state. No code execution was possible.
- *Fix:* own-property checks only; finite numbers only.
- *Tests:* `ai/test/fuzz.test.ts`. All 3 fail on the old code.

**L-2 — Studio report tools trusted their arguments.**
- *Problem:* `reportTools` relied on the agent harness to validate arguments.
- *Impact:* used from another harness, hostile arguments could leave a report in an invalid state.
- *Fix:* each tool now validates its own arguments. `validateReport` also checks widgets, layout and filters, not just the page list.

**L-3 — Calculated-column formulas: deep nesting crashed with a stack overflow.**
- *Problem:* input such as 100,000 nested brackets threw a `RangeError` instead of `FormulaError`. There was no length limit, and the compiled-formula cache had no size limit.
- *Fix:* `FORMULA_LIMITS` sets a 4,000-character limit, 64 levels of nesting and a 500-entry cache.

**L-4 — Field paths could return inherited functions.**
- *Problem:* a column with `field: 'toString'` showed JavaScript function text.
- *Fix:* `getPath` returns only data. Inherited methods are not values.

**L-5 — Workbook XML with a DTD was passed to the browser's XML parser.**
- *Context:* browsers limit entity expansion, but real workbooks never contain a DTD.
- *Fix:* any part with `<!DOCTYPE` or `<!ENTITY` is refused, which blocks entity-expansion and XXE-style input outright.

**L-6 — AI agent consumption had no caps (OWASP LLM10).**
- *Problem:* conversation history, tool calls per model reply, answer length and generated tokens were unbounded.
- *Fix:* new limits, all configurable:
  - `maxHistory` (40 messages, trimmed at a user message so tool calls stay paired)
  - `maxToolCallsPerTurn` (8)
  - `maxAnswerChars` (8,000)
  - `maxTokens` on the OpenAI-compatible adapter (1,024)

**L-7 — MCP server: a non-numeric `--max-rows` broke the row limit.**
- *Fix:* bounded to 1–1,000, defaulting to 200.

**L-8 — `h()` helper checked URLs on only four attributes.**
- *Fix:* now also checks `xlink:href`, `poster`, `data`, `cite`, `background` and `ping`, and never sets `srcdoc`.

**L-9 — Website and CI hardening.**
- Content-Security-Policy now also enforces Trusted Types (`require-trusted-types-for 'script'; trusted-types 'none'`). Every page was tested under it with zero violations.
- Added `Cross-Origin-Resource-Policy: same-origin`.
- Replaced the obsolete `interest-cohort` with `browsing-topics=()`.
- GitHub Actions are pinned to full commit SHAs, looked up from GitHub on 30 Oct 2026. Dependabot keeps them updated.
- Removed the unused `id-token: write` permission from the release workflow.

### Accepted risks (by design, documented)

1. **Masking is a presentation control.** Raw values are still in browser memory. Remove or mask on the server when a user must never receive a value (`docs/security-overview.md` §5).
2. **The licence check runs in the browser.** A determined developer can bypass it; the licence agreement is the enforcement (§6).
3. **The browser copy of the audit trail is for display.** Stream records to the bank's SIEM with `onRecord`.
4. **The demo website allows any `https:`/`wss:` connection,** because visitors can connect their own AI model or data feed. A bank hosting its own copy should list its endpoints in `connect-src`.

## Areas tested with no findings

- **Script injection:** 9 payload types placed in:
  - cells, headers, group rows, total row and status bar
  - tooltips, search highlighting, set-filter list and column menu
  - searchable-select editor, cell comments, pivot headers and charts

  None ran and none became markup (`e2e/injection.spec.ts`). A cell renderer that returns a string is shown as text, never parsed as HTML.
- **Spreadsheet formula injection:** 5,000 random values; no exported CSV cell starts with `=`, `+`, `-`, `@`, tab or carriage return.
- **Prototype pollution:** 10,000 random field paths, 2,000 hostile import header rows, hostile JSON throughout the AI and MCP tests. `Object.prototype` was never modified.
- **Imports:**
  - 3,000 random CSV files, plus 2 MB pathological inputs (all quotes, all delimiters), parsed in linear time
  - 200 random binary files and 2,000 corrupted workbooks were refused cleanly
- **Licence forgery:** 1,000 single-character mutations of a valid key, 500 random strings, keys signed with another key, and an edited expiry were all rejected.
- **MCP server:** 5,000 random JSON-RPC requests got valid replies with no crash. Read-only data was unchanged. With writes on, only existing scalar fields changed.
- **AI agent:** 500 conversations with a model making random tool calls:
  - tools ran only with schema-valid arguments
  - the approval-gated tool never ran without approval
- **Secrets:**
  - no private keys or tokens anywhere in git history (pattern scan of all commits)
  - `keys/` is git-ignored and was never committed
  - npm tarballs contain only `dist/`, `package.json`, README and LICENSE
- **Static analysis:** the 78 Semgrep results reviewed by hand were all false positives:
  - the Excel XML writer escapes every value
  - WebSocket and HTTP endpoints are validated (`wss`/`https` only, localhost excepted)
  - user text is escaped before use in a regular expression
  - field-path loops are guarded against `__proto__`, `constructor` and `prototype`

## OWASP Top 10 for LLM Applications (2025) — how Aurum Grid's AI features measure up

| Risk | Status |
|---|---|
| LLM01 Prompt injection | Cannot be prevented in the model itself, so its effect is limited. Every tool argument is schema-checked (L-1). Risky tools need approval and fail closed (M-2). No tool can reach the network, files or anything outside the grid, so injected instructions can't send data elsewhere through a tool. |
| LLM02 Sensitive information disclosure | Masked columns are never sent: no values in the schema, and `query_grid` refuses them. The gateway sends a redacted summary, not rows (`docs/ai.md`). |
| LLM03 Supply chain | No third-party runtime dependencies; SBOM with each release; dependency audit clean (M-3). |
| LLM04 Data and model poisoning | Not applicable: no training or fine-tuning. The bank chooses the model. |
| LLM05 Improper output handling | Model output is never executed or inserted as HTML. Structured output is validated before it touches the grid. Formulas use a closed parser. |
| LLM06 Excessive agency | Small tool set, approval gate (now fail-closed), visible tool trace in Studio, and a cap on tool calls per reply. |
| LLM07 System prompt leakage | The default instructions contain no secrets. Keys belong on the bank's proxy (`createOpenAIChatAdapter` docs). |
| LLM08 Vector and embedding weaknesses | Not applicable: no retrieval or embedding store. |
| LLM09 Misinformation | Answers come from tool results over the actual grid. The built-in engine is labelled "not an LLM". Users see which tools ran. |
| LLM10 Unbounded consumption | Turns, tool calls, history, answer size, tool-result size and tokens are all capped (L-6). Timeouts on every request. |

## Recommended scope for the independent penetration test

1. **Library inside a sample host app:**
   - injection through every rendering surface
   - malicious CSV/XLSX uploads
   - formula engines
   - clipboard and paste
   - export files opened in Excel
2. **AI features with a real model:**
   - prompt injection from cell data
   - attempts to trigger gated tools
   - attempts to extract masked values
3. **The website:** headers, CSP and Trusted Types, the contact and feedback forms, the analytics consent flow.
4. **MCP server:** run as a desktop AI client would.
5. **Licence:** key forgery and trial reset; expected to be bypassable on the client, as documented.

Things this review could **not** cover, which the bank's own testing must:
- the host application's authentication and authorisation
- server endpoints (sync, gateway, feeds)
- bank-specific business rules
- manual testing by a human attacker

## How to re-run everything

```bash
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint
pnpm test                 # unit + fuzz (fixed seeds, reproducible)
pnpm e2e                  # browser, injection, CSP and accessibility tests
pnpm audit                # all dependencies, including tooling
pnpm sbom                 # CycloneDX SBOM of the published packages
```
