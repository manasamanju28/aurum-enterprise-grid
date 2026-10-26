<p align="center"><img src="apps/demo/src/assets/logo-full.png" width="160" alt="A Grid"></p>

# A Grid — Enterprise Data Grid

A framework-agnostic, AG Grid–compatible data grid for JavaScript, React, Vue and web components,
with enterprise modules (pivot, range selection, Excel, advanced filter, tool panels, saved views),
charts, dashboards, offline AI analysis, a Gantt scheduler, an AG Grid migration codemod and an MCP server.

**Licensing:** free 30-day evaluation, then **$50 per developer per year** (see [LICENSE.md](LICENSE.md) and [docs/licensing.md](docs/licensing.md)).

## Quick start

```bash
npm install a-grid                  # everything: grid, enterprise, charts, dashboards, Gantt, AI
# or pick packages:
npm install @a-grid/core            # + @a-grid/react | @a-grid/vue | @a-grid/vanilla
npm install @a-grid/enterprise      # optional modules
```

CDN: `https://cdn.jsdelivr.net/npm/a-grid/dist/a-grid.umd.js` (exposes `window.AGrid`) + `dist/a-grid.css`.

```ts
import { createGrid, LicenseManager } from '@a-grid/core';
import { registerEnterprise } from '@a-grid/enterprise';
import '@a-grid/core/styles.css';
import '@a-grid/enterprise/styles.css';

LicenseManager.setLicenseKey(import.meta.env.VITE_AGRID_KEY); // optional during the trial
registerEnterprise();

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
import { AGrid, reactCellRenderer } from '@a-grid/react';
<AGrid rowData={rows} columnDefs={cols} theme="dark" height={500} onGridReady={(e) => e.api.sizeColumnsToFit()} />
```

## Packages

| Package | What it is |
| --- | --- |
| `a-grid` | Umbrella: everything above in one import, plus an ESM + CDN (UMD) bundle and combined CSS |
| `@a-grid/core` | Grid engine, DOM renderer, row models (client, infinite), themes, API |
| `@a-grid/license` | 30-day trial + Ed25519-signed annual keys |
| `@a-grid/enterprise` | Pivot, range selection, Excel import/export, PDF print, advanced filter, side bar, context menu, saved views, streaming & server-side helpers |
| `@a-grid/charts` | 19 SVG chart types, forecasts, trend lines, annotations, recommender, sparklines, ChartStudio toolbar, grid-integrated charts |
| `@a-grid/react` / `@a-grid/vue` / `@a-grid/vanilla` | Adapters and the `<a-grid>` web component (use the web component in Angular) |
| `@a-grid/dashboard` | Layout engine, query engine, KPI formatting, cross-filter state |
| `@a-grid/ai` | Local grid commands, Copilot agents, data cleaning with approval and undo, insights, Q&A; optional secure gateway (aggregates only) |
| `@a-grid/gantt` | Scheduling engine + Gantt view built on A Grid |
| `@a-grid/migrate` | `a-grid-migrate` codemod for AG Grid apps |
| `@a-grid/mcp` | `a-grid-mcp` read-only-by-default MCP server over a dataset |

## Develop

```bash
pnpm install
pnpm dev            # demo at http://localhost:5173
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm e2e            # Playwright (set CHROME_PATH to use an installed Chromium)
pnpm build:preview  # single-file demo in apps/demo/dist-single/index.html
```

Docs: [getting started](docs/getting-started.md) · [API](docs/api.md) · [theming](docs/theming.md) ·
[enterprise](docs/enterprise.md) · [charts & dashboards](docs/charts-dashboards.md) · [AI](docs/ai.md) ·
[Gantt](docs/gantt.md) · [accessibility](docs/accessibility.md) · [migration](docs/migration.md) · [MCP](docs/mcp.md) ·
[licensing & selling](docs/licensing.md) · [security](SECURITY.md) · [changelog](CHANGELOG.md) · [publishing](docs/publishing.md) · [architecture](docs/architecture.md) · [roadmap](docs/roadmap.md)
