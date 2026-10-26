# Changelog

## 0.2.0 — 2026-10-26

### Renamed
- The product is now **Aurum Grid**. Packages: `aurum-grid` (everything) and `@aurum-grid/*`; React/Vue component `AurumGrid`; web component `<aurum-grid>`; CDN global `window.AurumGrid`.

### Integrated charts
- Right-click selected rows or a cell range → **Chart** submenu (Column, Bar, Pie, Line, Area, X Y, Polar, Statistical, Hierarchical, Specialized, Funnel, Combination). It opens a chart window over the grid.
- The window's side panel (arrow toggle) has three tabs: **Chart** (every type, grouped with icons), **Set up** (category, series, aggregation, rows, live link) and **Customize** (title, palette, legend, labels, trend, forecast, highlights). It also exports PNG/SVG, maximises, drags and is keyboard accessible.
- `openIntegratedChart(api, options)` in `@aurum-grid/charts`.
- 10 new chart types, 29 in all: 100% stacked bar, stacked area, 100% stacked area, nightingale rose, radar area, radial bar, box plot, range bar, sunburst, pyramid.

### AI Copilot
- Builds charts from plain English, e.g. "Show P&L by desk as a donut", "heatmap of notional by desk and region", "box plot of salary by department".
- Every chart in a reply has a type picker.

### Dashboards
- Finance and People dashboards rebuilt with 18 and 15 widgets:
  - KPI tiles with sparklines;
  - stacked, waterfall, heatmap, gauge, cumulative area, box plot, treemap, nightingale, sunburst and scatter charts.


### New
- **`aurum-grid` package**: the whole suite in one install, plus a CDN build (`aurum-grid/umd` exposes `window.AurumGrid`) and one combined stylesheet (`aurum-grid/styles.css`).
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
