# Roadmap

Delivered in 0.7.0: localisation (`localeText`, `getLocaleText`, German / French / Spanish packs); custom header, filter, floating filter, tooltip, overlay, status-bar and tool-panel components with React, Vue and Angular wrappers; row numbers and row resizing; `wrapText` / `autoHeight`; wrapped headers with automatic header height; `colSpan`; full-width rows; pinned top / bottom rows and row pinning; multi filter and named date ranges; absolute sort, BigInt and column selection; subtotal rows, multiple group columns, group rows, hide open parents, date grouping and pivoting, aggregation editing, dragging rows between groups, Show Values As and the server-side grand total; Find, a quick access toolbar, cell notes, header rename, calculated columns, cell formulas with a formula editor, automatic columns and theme objects.

Delivered in 0.6.0: server-side tree data, pivoting and transactions; the viewport row model; the fill handle; row spanning; right-to-left layouts; one-prompt migration.

Not yet implemented (planned):
- Independent screen-reader audit (NVDA, JAWS, VoiceOver, TalkBack) to back a formal WCAG 2.2 AA conformance report.
- Storybook and a VitePress docs site (today: the demo's Feature catalog and these Markdown docs).
- Sorting in a web worker. Sorting runs on the main thread; comparators and value getters are functions, which can't be sent to a worker, so only plain-value sorts could move. 100k rows sort+filter ≈ 1–1.5 s in jsdom tests.
- Editing inside pinned rows (they can be changed with `node.setDataValue`), keyboard focus in pinned rows, and custom parts inside a multi filter.
- Theme "parts" (`withPart()`); A1 references that follow the sorted order.
- Native PDF generation (today: print-to-PDF).
- Server-side license activation / seat management portal.
