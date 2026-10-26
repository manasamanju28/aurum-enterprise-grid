# Accessibility

- `role="grid"` (or `treegrid` when grouped), `aria-rowcount`, `aria-colcount`, `aria-rowindex`, `aria-colindex`, `aria-sort`,
  `aria-selected`, `aria-expanded`, `aria-level`, `aria-multiselectable`.
- One tab stop; the focused cell is exposed through `aria-activedescendant`, so it works with virtualised rows.
- Keyboard: arrows, Home/End, Ctrl+Home/End, PageUp/Down, Enter/F2 edit, Space select, Shift+arrows extend,
  Ctrl+C/V, Ctrl+Z/Y, Alt+↓ column menu, Shift+←/→ resize header, Alt+Shift+↑/↓ move row, Escape cancels.
- A polite live region announces sorting, filtering, paging, edits and moves.
- Selection, drag state, pending edits and validation never rely on colour alone (outlines, labels, text).
- `prefers-reduced-motion` and `forced-colors` are respected.
