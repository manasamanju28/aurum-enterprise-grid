# Roadmap

Not yet implemented (planned):
- Right-to-left layout (`enableRtl`) for Arabic and Hebrew markets.
- Multi-line header text with automatic header height.
- Independent screen-reader audit (NVDA, JAWS, VoiceOver, TalkBack) to back a formal WCAG 2.2 AA conformance report.
- Server-side row model with lazy group loading; viewport row model.
- Angular-native component (today: `<aurum-grid>` web component with CUSTOM_ELEMENTS_SCHEMA).
- Storybook and a VitePress docs site (today: the demo's Feature catalog and these Markdown docs).
- Worker-based sorting (option exists but sorting currently runs on the main thread; 100k rows sort+filter ≈ 1–1.5 s in jsdom tests).
- Fill handle, general pinned top/bottom rows (a grand total row is available), row spanning, sparklines, native PDF generation (today: print-to-PDF).
- Server-side license activation / seat management portal.
