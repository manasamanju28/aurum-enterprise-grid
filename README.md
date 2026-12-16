<p align="center"><img src="apps/demo/src/assets/logo-full.png" width="160" alt="Aurum Grid"></p>

# Aurum Grid — the free, open-source enterprise data grid

<p align="center">
  <a href="https://www.npmjs.com/package/aurum-grid"><img src="https://img.shields.io/npm/v/aurum-grid?color=c9a227" alt="npm version"></a>
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/licence-MIT-c9a227" alt="MIT licence"></a>
  <a href="https://github.com/manasamanju28/aurum-enterprise-grid/stargazers"><img src="https://img.shields.io/github/stars/manasamanju28/aurum-enterprise-grid?style=social" alt="GitHub stars"></a>
</p>

<p align="center">
  <a href="https://aurum-grid-enterprise.netlify.app"><b>Live demo</b></a> ·
  <a href="https://aurum-grid-enterprise.netlify.app/#/docs"><b>Docs</b></a> ·
  <a href="https://aurum-grid-enterprise.netlify.app/#/sponsor"><b>Sponsor</b></a>
</p>

A data grid for JavaScript, React, Angular and Vue with **every enterprise feature included, free under the MIT licence**:
grouping and aggregation, tree data, master/detail, pivoting, the server-side row model, Excel import and export,
range selection, tool panels, saved views, governance (audit, approvals, masking), charts, dashboards, Gantt and AI.
No licence key, no trial, no watermark.

Two packages so you only ship what you use: `@aurum-grid/core` is the grid; `@aurum-grid/enterprise` adds the
advanced features. Feature by feature: [docs/editions.md](docs/editions.md).

> ⭐ If Aurum Grid saves you time, **star the repo** — it is the easiest way to help other developers find it.
> Companies that depend on it can [sponsor it](https://aurum-grid-enterprise.netlify.app/#/sponsor) to keep it maintained.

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
# The grid (free, MIT)
npm install @aurum-grid/core            # + @aurum-grid/react | @aurum-grid/angular | @aurum-grid/vue | @aurum-grid/vanilla

# Advanced features (also free, MIT)
npm install @aurum-grid/enterprise      # grouping, pivoting, Excel, server-side rows…
npm install aurum-grid                  # or everything at once: grid, advanced features, charts, dashboards, Gantt, AI
```

CDN: `https://cdn.jsdelivr.net/npm/aurum-grid/dist/aurum-grid.umd.js` (exposes `window.AurumGrid`) + `dist/aurum-grid.css`.

```ts
import { createGrid } from '@aurum-grid/core';
import { registerEnterprise } from '@aurum-grid/enterprise';   // advanced features; leave out for the core grid
import '@aurum-grid/core/styles.css';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise(); // grouping, pivoting, Excel, server-side rows… no key needed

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
[licensing](docs/licensing.md) · [security](SECURITY.md) · [changelog](CHANGELOG.md) · [publishing](docs/publishing.md) · [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md)

## Contributing and sponsoring

- **Bugs and ideas:** open an [issue](https://github.com/manasamanju28/aurum-enterprise-grid/issues). Pull requests for fixes, docs, examples and translations are welcome.
- **Sponsors:** Aurum Grid is free and stays free. If your product depends on it, [sponsor it](https://aurum-grid-enterprise.netlify.app/#/sponsor): sponsors get their logo here, a say in the roadmap and faster answers.
- **Spread the word:** a ⭐ on GitHub helps more than you'd think.

Made by [A2 Labs](https://aurum-grid-enterprise.netlify.app).

---

AG Grid is a trademark of AG Grid Ltd. Aurum Grid is an independent product and is not affiliated with, endorsed by or sponsored by AG Grid Ltd. "AG Grid compatible" means Aurum Grid accepts the same option names and data shapes; it shares no code with AG Grid.
