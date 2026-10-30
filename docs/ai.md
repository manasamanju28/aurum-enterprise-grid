# AI analysis

Offline (no network): `inferSchema`, `dataQuality` (missing values, duplicate keys, constant fields, 3×IQR outliers),
`generateInsights` (with chart specs + rationale), `suggestCharts`, `answerQuestion` ("total pnl by desk", "top 5 region by notional",
"pnl over time", "which desk made the most money?"). Unsupported questions return `ok: false` with suggestions.

Optional LLM: `createOpenAICompatibleProvider({ endpoint, model, apiKey? })` (https only; localhost allowed) and
`askWithProvider`. Only an aggregate summary is sent, never raw rows; replies are shown as text and never executed.
Put keys on your server and point `endpoint` at your proxy. If the provider fails, the offline answer is returned.

## AI toolkit: let an LLM change the grid safely

The equivalent of AG Grid's AI Toolkit (`getStructuredSchema` / `setState`), in `@aurum-grid/ai`:

```ts
import { getStructuredSchema, getAiGridState, applyAiGridState } from '@aurum-grid/ai';

const schema = getStructuredSchema(grid, { columns: { pnl: { description: 'profit and loss in GBP' } } });
// send to your LLM with JSON / structured output: the user's request + getAiGridState(grid) + schema
const result = applyAiGridState(grid, llmReply);   // validates, then applies
if (!result.ok) showError(result.errors);          // invented columns or actions are rejected
```

- **What the schema includes.** Only what this grid allows: sortable columns can be sorted, groupable ones grouped (`enableRowGroup`), and so on. It covers sort, filter (set, text, number), row grouping, totals, column visibility and widths.
- **Personal data.** Masked columns never have their values listed in the schema.
- **No extra libraries.** A built-in validator checks the reply, so you don't need ajv.

## Agents with tools (AG Studio style)

```ts
import { createAgent, createOpenAIChatAdapter, gridTools } from '@aurum-grid/ai';
import { reportTools } from '@aurum-grid/dashboard';

const agent = createAgent({
  adapter: createOpenAIChatAdapter({ endpoint: 'https://your-proxy.example.com/v1/chat/completions' }),
  tools: [...gridTools(grid), ...reportTools(reportStore)],
  promptStarters: [{ label: 'Top desks', prompt: 'Which desk made the most money?' }],
  models: [{ id: 'your-model-id', label: 'Default' }],
  approve: async ({ name, args }) => confirm(`Allow ${name}?`), // for tools marked requiresApproval
  onEvent: (e) => log(e),                                      // show every tool call to the user
});
const answer = await agent.send('Add a donut of notional by counterparty tier');
```

- **Provider-agnostic.** Write an `LlmAdapter` for any model. The included adapter speaks the OpenAI-compatible chat-completions tool-call format.
- **Checked before running.** Every tool call is validated against that tool's JSON Schema first. Unknown tools and bad arguments go back to the model as errors.
- **Approval.** Tools marked `requiresApproval` wait for the user's answer from `approve`. If you don't pass `approve`, those tools are refused, never run silently.
- **Limits.** `maxTurns` (6) stops runaway loops; `maxToolCallsPerTurn` (8), `maxHistory` (40 messages), `maxAnswerChars` (8,000) and the adapter's `maxTokens` (1,024) bound cost. Tool results are clipped to `maxToolResultChars` (6,000).
- **Privacy.** `query_grid` refuses masked (PII) columns.

**Built-in grid tools:**

- `get_grid_schema`
- `set_grid_state` (validated by the toolkit)
- `query_grid` (aggregates over the filtered rows)

**Report tools** (see [studio](studio.md)):

- `describe_report`, `query_data`
- `add_page`, `add_widget`, `remove_widget`
- `set_page_filters`, `go_to_page`
