# Studio: self-service reports (`@aurum-grid/dashboard`)

Build multi-page reports on joined data, by hand or with an AI agent. Everything runs in the browser
with no extra dependencies and works under a strict Content-Security-Policy.

```ts
import { createReportStore, reportTools, buildDataset, compileCalc } from '@aurum-grid/dashboard';

const model = {
  sources: [{ name: 'trades', rows: trades }, { name: 'counterparties', rows: cptys }],
  relationships: [{ from: { source: 'trades', field: 'counterparty' }, to: { source: 'counterparties', field: 'name' } }],
  calculated: [
    { name: 'notional', formula: 'quantity * price' },
    { name: 'result', formula: 'IF(pnl < 0, "Loss", "Profit")' },
  ],
};
const store = createReportStore(model, savedReport);   // pages → widgets, layout, page filters
store.rows('overview');                                  // joined + calculated + page-filtered rows
```

- **Joins.**
  - Many-to-one lookups, followed transitively.
  - Joined fields are prefixed with the source name, e.g. `counterparties.tier`.
- **Calculated fields.**
  - Operators: `+ - * / %`, `&` (join text), comparisons, `AND OR NOT`.
  - Functions: `IF ROUND ABS MIN MAX DIVIDE COALESCE UPPER LOWER CONCAT LEN YEAR MONTH`.
  - Field names with spaces go in `[brackets]`.
  - Formulas are parsed, never `eval`'d. They can only read the row's own fields (not `__proto__`, `constructor`, …).
- **Pages.** Each page has its own widgets, layout and **page filters** that apply to every widget on it.
- **Saving.** `validateReport()` checks saved or AI-produced reports before you load them.
- **AI.** `reportTools(store)` gives an agent the tools to describe, query and build the report. See [AI](ai.md#agents-with-tools-ag-studio-style).

The website's **AI Studio** page shows it all, including an agent that works without any AI account
(a built-in rules engine, clearly labelled) or with your own OpenAI-compatible model.
