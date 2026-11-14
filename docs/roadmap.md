# Roadmap

Delivered in 0.6.0: server-side tree data, pivoting and transactions; the viewport row model; the fill handle; row spanning; right-to-left layouts; one-prompt migration.

Not yet implemented (planned):
- Multi-line header text with automatic header height.
- Independent screen-reader audit (NVDA, JAWS, VoiceOver, TalkBack) to back a formal WCAG 2.2 AA conformance report.
- Storybook and a VitePress docs site (today: the demo's Feature catalog and these Markdown docs).
- Worker-based sorting (option exists but sorting currently runs on the main thread; 100k rows sort+filter ≈ 1–1.5 s in jsdom tests).
- General pinned top/bottom rows (a grand total row is available), native PDF generation (today: print-to-PDF).
- Server-side license activation / seat management portal.
