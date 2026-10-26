# Changelog

## 0.2.0 — 2026-10-26

### New
- **`a-grid` package**: the whole suite in one install, plus a CDN build (`a-grid/umd` exposes `window.AGrid`) and one combined stylesheet (`a-grid/styles.css`).
- **AI**
  - Natural-language grid commands (`parseGridCommand` / `applyGridActions`) with undo. Examples: "Desk FX or Rates, sort by pnl desc", "Top 10 P&L".
  - AI Copilot engine with General, Analyst and Data-quality agents, slash commands, grouped quick prompts, saved prompts, and replies containing insight cards, tables and charts.
  - Data-cleaning planner (trim, numbers stored as text, inconsistent spellings, gaps, duplicates), applied only after approval and undoable.
  - Secure gateway provider with an explicit context policy and redaction.
- **Charts**
  - Forecast (Holt linear + 95% band), trend lines, automatic high/low highlights and reference lines.
  - Gauge targets and threshold bands, normalised radar, secondary axis, `normalizedColumn`.
  - Chart recommender with scores and reasons, chart explanations, and sparklines (including a cell renderer).
  - `ChartStudio` toolbar: type, customise, show data, SVG/PNG export.
- **Import & sync**
  - CSV and XLSX import with sheet picker, type inference, safe header names and a versioned JSON payload.
  - `GridSync`: POST, then debounced and serialised PUTs (latest edit wins), with clear states and retry.
- **Menus**: card-style context and column menus with aligned shortcut and icon columns, nested flyouts with hover intent, full keyboard support, and viewport clamping.
- **Export submenu**: CSV, Excel, JSON, XML, Print/PDF. New `setDownloadHandler` routes downloads in sandboxed hosts.

### Security
- WebSocket and REST endpoint validation; zip-bomb guard for XLSX; prototype-safe header names. See SECURITY.md.

## 0.1.0
- First release: core grid, enterprise modules, charts, dashboards, offline AI, Gantt, React/Vue/web-component adapters, migration codemod and MCP server.
