<p align="center"><img src="apps/demo/src/assets/logo-full.png" width="160" alt="Aurum Grid"></p>

# Aurum Grid — Data Grid for JavaScript, React, Angular and Vue

A framework-agnostic, AG Grid–compatible data grid in two editions:

- **Aurum Grid Community** — free and open source (MIT). Sorting, filtering, editing, selection, CSV,
  pinning, pagination, infinite scrolling, themes and accessibility, for React, Angular, Vue and plain JavaScript.
- **Aurum Grid Enterprise** — **$200 per developer per year**, 30-day free trial. Adds grouping and aggregation,
  tree data, master/detail, pivoting, the server-side row model, Excel, range selection, tool panels, saved views,
  bulk update, governance (audit, approvals), charts, dashboards, Gantt and AI.

Feature by feature: [docs/editions.md](docs/editions.md). Licences: [LICENSE.md](LICENSE.md), [docs/licensing.md](docs/licensing.md).

## Why teams choose Aurum Grid

Everything you expect from an enterprise grid — virtualised 100k+ rows, grouping, pivoting, Excel import/export,
integrated charts — plus features built for banks and regulated teams:

| | Aurum Grid |
|---|---|
| **PII masking** | Mask names, emails, IBANs per column in cells, copy, every export and charts; reveal per role |
| **Tamper-evident audit trail** | Who / when / old → new for every edit, SHA-256 hash chain, per-cell history, SIEM streaming |
| **Change tracking** | Highlight every cell changed since a snapshot (e.g. start of day) |
| **AI anomaly detection** | Flags unusual values with a plain-English reason — runs in the browser |
| **AI Copilot & MCP server** | Ask questions, build charts from a sentence, connect any AI assistant |
| **Full-row editing + review-before-save** | Edit a whole row and save with Enter, or keep changes highlighted until someone clicks Save |
| **Maker-checker approvals** | Four-eyes rule enforced in code: the person who changed a value cannot approve it |
| **Export policy & comments** | Block or stamp exports by role; flag data issues on any cell |
| **Custom cell editors** | AG Grid-compatible `cellEditor` contract: forms in popups, searchable and multi-select pickers, React / Vue editors |
| **AI Studio** | Multi-page reports on joined data with calculated fields, built by hand or by an AI agent whose every tool call is validated and visible |
| **Card & copy controls** | PCI-style card masking (first 6 + last 4), copy blocking per role, on-screen watermark, idle privacy screen |
| **Strict CSP + Trusted Types** | No `unsafe-inline`, no `eval`; zero third-party runtime dependencies |

See [docs/governance.md](docs/governance.md), [docs/security-overview.md](docs/security-overview.md) and the internal [security review](docs/security-review.md).

## Quick start

```bash
# Community (free, MIT)
npm install @aurum-grid/core            # + @aurum-grid/react | @aurum-grid/angular | @aurum-grid/vue | @aurum-grid/vanilla

# Enterprise (30-day trial, then a licence key)
npm install @aurum-grid/enterprise      # Enterprise grid features
npm install aurum-grid                  # or everything at once: grid, Enterprise, charts, dashboards, Gantt, AI
```

CDN: `https://cdn.jsdelivr.net/npm/aurum-grid/dist/aurum-grid.umd.js` (exposes `window.AurumGrid`) + `dist/aurum-grid.css`.

```ts
import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';   // Enterprise only; leave out for Community
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise({ licenseKey: import.meta.env.VITE_AGRID_KEY }); // key optional during the trial

const api = createGrid(document.querySelector('#grid')!, {
  columnDefs: [
    { field: 'desk', rowGroup: true },
    { field: 'qty', type: 'numericColumn', editable: true, aggFunc: 'sum' },
    { colId: 'notional', formula: '=qty*price', type: 'numericColumn' },
  ],
  rowData,
  theme: 'aurum',
  rowSelection: 'multiple',
  statusBar: true,
});
api.setQuickFilter('emea');
```

React:

```tsx
import { AurumGrid, reactCellRenderer } from '@aurum-grid/react';
<AurumGrid rowData={rows} columnDefs={cols} theme="dark" height={500} onGridReady={(e) => e.api.sizeColumnsToFit()} />
```

## Packages

| Package | What it is |
| --- | --- |
| `aurum-grid` | Umbrella: everything above in one import, plus an ESM + CDN (UMD) bundle and combined CSS |
| `@aurum-grid/core` | Grid engine, DOM renderer, row models (client, infinite), themes, API |
| `@aurum-grid/license` | 30-day trial + Ed25519-signed annual keys |
| `@aurum-grid/enterprise` | Pivot, range selection, Excel import/export, PDF print, advanced filter, side bar, context menu, saved views, streaming & server-side helpers |
| `@aurum-grid/charts` | 19 SVG chart types, forecasts, trend lines, annotations, recommender, sparklines, ChartStudio toolbar, grid-integrated charts |
| `@aurum-grid/react` / `@aurum-grid/angular` / `@aurum-grid/vue` / `@aurum-grid/vanilla` | Framework components (Angular 20–22 standalone component) and the `<aurum-grid>` web component |
| `@aurum-grid/dashboard` | Layout engine, query engine, KPI formatting, cross-filter state, Studio reports (joins, calculated fields, pages, AI report tools) |
| `@aurum-grid/ai` | Local grid commands, Copilot agents, data cleaning with approval and undo, insights, Q&A; AI toolkit (schema-validated grid state) and tool-calling agent harness; optional secure gateway |
| `@aurum-grid/gantt` | Scheduling engine + Gantt view built on Aurum Grid |
| `@aurum-grid/migrate` | `aurum-grid-migrate` codemod for AG Grid apps |
| `@aurum-grid/mcp` | `aurum-grid-mcp` read-only-by-default MCP server over a dataset |

## Develop

```bash
pnpm install
pnpm dev            # demo at http://localhost:5173
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm e2e            # Playwright (set CHROME_PATH to use an installed Chromium)
pnpm build:preview  # single-file demo in apps/demo/dist-single/index.html
```

Docs: [getting started](docs/getting-started.md) · [API](docs/api.md) · [editing & custom editors](docs/editing.md) · [theming](docs/theming.md) · [studio](docs/studio.md) · [regulatory controls](docs/compliance.md) · [AG Grid issue audit](docs/ag-grid-issue-audit.md) ·
[enterprise](docs/enterprise.md) · [charts & dashboards](docs/charts-dashboards.md) · [AI](docs/ai.md) ·
[Gantt](docs/gantt.md) · [accessibility](docs/accessibility.md) · [migration](docs/migration.md) · [MCP](docs/mcp.md) ·
[licensing & selling](docs/licensing.md) · [security](SECURITY.md) · [changelog](CHANGELOG.md) · [publishing](docs/publishing.md) · [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md)

---

AG Grid is a trademark of AG Grid Ltd. Aurum Grid is an independent product and is not affiliated with, endorsed by or sponsored by AG Grid Ltd. "AG Grid compatible" means Aurum Grid accepts the same option names and data shapes; it shares no code with AG Grid.
