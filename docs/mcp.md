# MCP server

```json
{ "mcpServers": { "trades": { "command": "npx", "args": ["@aurum-grid/mcp", "--data", "/abs/path/trades.json"] } } }
```
Tools: `describe_dataset`, `query_rows` (validated filters/groupBy/measures/sort, row limit), `data_quality`, `suggest_charts`, `answer_question`.
Read-only by default; `--allow-write` adds `update_rows` (in memory, max 100 edits, key field protected). The dataset path is
fixed at start-up — no tool can read files, the network or the environment.
