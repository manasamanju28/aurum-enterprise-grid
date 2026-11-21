# Aurum Grid and AG Grid 36.3: compatibility

This page compares Aurum Grid with AG Grid 36.3.0 (Community and Enterprise). It is meant for teams moving code across.

## Coverage by name

`node scripts/ag-parity.mjs` reads AG Grid 36.3.0's own type definitions. It checks every public name against Aurum Grid, and a unit test fails if `docs/ag-grid-parity.md` is out of date.

| Area | AG Grid items | Covered | Missing |
| --- | ---: | ---: | ---: |
| Grid options | 448 | 448 | 0 |
| Column properties (ColDef) | 150 | 150 | 0 |
| Column group properties (ColGroupDef) | 28 | 28 | 0 |
| Grid API methods | 265 | 265 | 0 |
| Row node members (IRowNode) | 52 | 52 | 0 |
| Column members | 62 | 62 | 0 |
| Events | 114 | 114 | 0 |

Deprecated AG Grid items are not counted in the table, but they are also handled: legacy options such as `enableRangeSelection` are mapped to their current equivalents.

"Covered" means three things:

- the name exists with AG Grid's shape;
- it does what AG Grid's documentation says;
- tests check it. The suite has 858 unit tests and 147 browser (Playwright) tests.

An item stays "missing" if it is typed but not working yet (`docs/ag-parity-pending.json`). That list is empty.

## Known limits inside covered features

The few places where a covered name doesn't yet do everything AG Grid does are listed in [`ag-parity-limits.md`](ag-parity-limits.md). In short:

- **PDF export:** scripts that need full OpenType shaping are drawn letter by letter, without their joined forms or re-ordering. That covers Devanagari, Kannada, Tamil and Thai. Arabic letters are joined, and right-to-left text is put in reading order.
- **PDF export:** fonts must be TrueType (`.ttf`); `.otf` fonts with CFF outlines are not accepted.
- **Chart images:** a PNG of a chart is ready a moment after the chart draws, because browsers can't turn a chart into a PNG instantly. SVG is ready at once, and `downloadChart` always waits.
- **Tree data:** managed row dragging with `getDataPath` needs the Aurum Grid option `setDataPath`, so the grid can write the new paths into your data.

## Extras that AG Grid does not have

- **Explain this number** (`explainCell`, `showCellExplanation`): for any total, subtotal, pivot cell or formula, it shows the rows or cells that went in, largest first, with a check that they add up.
- **Compare with a snapshot** (`compareWith`, `getComparisonCsv`, `clearComparison`): reconciles the grid against earlier data. Changed cells, new rows and removed rows are marked, counted in the status bar and can be exported.
- **AI and governance:**
  - an MCP server that queries the grid's data;
  - plain-English commands with no AI account;
  - AI Studio;
  - governance: masking, four-eyes approval and an audit trail that can't be secretly edited.
- **Included apps:** Gantt and an import studio, in the same licence.

## Behaviour differences to know about

- **Tab key:** Tab moves from cell to cell, as in AG Grid. The older Aurum behaviour, where one Tab leaves the grid, is still available as `tabNavigation: 'leave'`.
- **Editions:**
  - Features that are Enterprise in AG Grid are in `@aurum-grid/enterprise` and `@aurum-grid/charts`. Register them with `registerEnterprise()`.
  - Community code runs on `@aurum-grid/core` alone.
- **Package and class names** are Aurum's own: `createGrid` comes from `@aurum-grid/core`, and CSS classes start with `agr-`. See [`migration.md`](migration.md).

## How this stays current

`docs/ag-parity-baseline.json` is a ratchet: a unit test fails if any area's missing count goes up. When AG Grid releases a new version, the reference types are refreshed and the script lists what is new.
