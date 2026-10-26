# AI analysis

Offline (no network): `inferSchema`, `dataQuality` (missing values, duplicate keys, constant fields, 3×IQR outliers),
`generateInsights` (with chart specs + rationale), `suggestCharts`, `answerQuestion` ("total pnl by desk", "top 5 region by notional",
"pnl over time", "which desk made the most money?"). Unsupported questions return `ok: false` with suggestions.

Optional LLM: `createOpenAICompatibleProvider({ endpoint, model, apiKey? })` (https only; localhost allowed) and
`askWithProvider`. Only an aggregate summary is sent, never raw rows; replies are shown as text and never executed.
Put keys on your server and point `endpoint` at your proxy. If the provider fails, the offline answer is returned.
