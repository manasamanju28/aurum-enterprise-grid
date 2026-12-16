# Core and advanced packages

Every Aurum Grid package is free and open source under the MIT licence. The grid is split into two
packages so you only ship what you use: `@aurum-grid/core` is the grid, and `@aurum-grid/enterprise`
adds the advanced features. No licence key, no trial, no watermark.

## What is in each package

| Feature | `@aurum-grid/core` | + `@aurum-grid/enterprise` |
| --- | :---: | :---: |
| Client-side row model, virtual scrolling (100k+ rows) | ✓ | ✓ |
| Sorting, multi-sort, text / number / date filters, quick filter, floating filters | ✓ | ✓ |
| Cell and full-row editing, validation, undo / redo, batch editing | ✓ | ✓ |
| Row selection, checkbox selection, row dragging | ✓ | ✓ |
| Column groups, pinning, resizing, moving, auto-size | ✓ | ✓ |
| Row spanning (`enableCellSpan`, `spanRows`), right-to-left layouts (`enableRtl`) | ✓ | ✓ |
| Pagination, infinite row model | ✓ | ✓ |
| CSV export, clipboard copy / paste, formulas, PII masking | ✓ | ✓ |
| Themes, keyboard navigation, WCAG 2.2 AA tested, strict CSP | ✓ | ✓ |
| React, Angular (20–22), Vue, web component, vanilla JS | ✓ | ✓ |
| AG Grid migration codemod and one-prompt migration (`npx @aurum-grid/migrate --write --prompt`) | ✓ | ✓ |
| Row numbers, row resizing, `wrapText` / `autoHeight`, wrapped headers, `colSpan`, full-width rows, pinned rows and row pinning | ✓ | ✓ |
| Multi filter, date ranges, custom filter / header / tooltip / overlay / status-panel components (React, Vue, Angular wrappers) | ✓ | ✓ |
| Localisation (`localeText`, `getLocaleText`; English, German, French, Spanish) and theme objects (`withParams`) | ✓ | ✓ |
| Find, quick access toolbar, cell notes, header rename, calculated columns, cell formulas, automatic columns, column selection, absolute sort, BigInt | ✓ | ✓ |
| Row grouping and aggregation, subtotal rows, grand total row, multiple group columns, group rows, hide open parents | | ✓ |
| Date grouping and pivoting, aggregation editing, dragging rows between groups, Show Values As | | ✓ |
| Tree data, master / detail | | ✓ |
| Pivoting | | ✓ |
| Server-side row model (server grouping, sorting, filtering, aggregation) | | ✓ |
| Server-side tree data, pivoting and transactions | | ✓ |
| Viewport row model (live data) | | ✓ |
| Set filter, advanced filter | | ✓ |
| Excel import and export | | ✓ |
| Range selection, fill handle, context menu, side bar and tool panels (including your own) | | ✓ |
| Saved and shareable views, bulk update | | ✓ |
| Governance: audit trail, maker-checker approvals, export policy, cell comments, change tracking | | ✓ |
| Charts (`@aurum-grid/charts`), dashboards, Gantt, AI Copilot and AI Studio, MCP server | | ✓ |

## Using the core grid

```bash
npm install @aurum-grid/core @aurum-grid/react     # or angular / vue / vanilla
```

If your code asks for an advanced feature (say `rowGroup: true`) without `@aurum-grid/enterprise`,
the grid keeps working without it and logs one console message naming the package that adds it.

## Adding the advanced features

```bash
npm install @aurum-grid/enterprise
```

```ts
import { registerEnterprise } from '@aurum-grid/enterprise';
import '@aurum-grid/enterprise/styles.css';

registerEnterprise();
```

Your grid code does not change: the same `createGrid` / `<AurumGrid>` options switch on the advanced
features once they are registered. `aurum-grid` (one package with everything) registers them for you.

## Upgrading from 0.8

0.9 makes every package MIT. `@aurum-grid/license` and `LicenseManager` are gone, and there is no trial
or watermark. `registerEnterprise({ licenseKey })` and the `licenseKey` grid option still compile and
are ignored, so you can remove the key at your own pace.

## Upgrading from 0.5

Before 0.6 every package was commercial and `LicenseManager` was exported from `@aurum-grid/core`.
Now import it from `@aurum-grid/enterprise` (or `aurum-grid`), or pass the key to
`registerEnterprise({ licenseKey })`. If you used grouping, tree data, master/detail, the set filter,
the server-side row model or bulk update with only `@aurum-grid/core`, add `@aurum-grid/enterprise`
and call `registerEnterprise()`.
