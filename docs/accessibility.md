# Accessibility — WCAG 2.2 AA

**Target:** WCAG 2.2 Level AA (this also covers WCAG 2.1 AA, which is what EN 301 549, the UK Public
Sector Bodies Accessibility Regulations and US Section 508 reference).

**Status:** every automated and scripted keyboard check below passes on every release. Manual
screen-reader testing still needs a person with each screen reader (see "Not yet verified"). Until
that is done, describe Aurum Grid as *"designed and tested to WCAG 2.2 AA"*, not *"certified"*.
Formal conformance claims (a VPAT / ACR) should be signed off after an independent audit.

## How the grid works for assistive technology

- `role="grid"` (or `treegrid` when grouped), `aria-rowcount`, `aria-colcount`, `aria-rowindex`, `aria-colindex`, `aria-sort`,
  `aria-selected`, `aria-expanded`, `aria-level`, `aria-multiselectable`.
- One tab stop; the focused cell is exposed through `aria-activedescendant`, so it works with virtualised rows.
- **Keyboard:**
  - Navigate: arrows, Home/End, Ctrl+Home/End, PageUp/Down.
  - Edit and select: Enter/F2 edit (Enter on a cell with buttons moves into them), Space select, Shift+arrows extend.
  - Clipboard and undo: Ctrl+C/V, Ctrl+Z/Y.
  - Menus and moving: Alt+↓ column menu, Shift+←/→ resize header, Alt+Shift+↑/↓ move row.
  - Escape cancels.
- A polite live region announces sorting, filtering, paging, edits and moves.
- Selection, drag state, pending edits and validation never rely on colour alone (outlines, labels, text).
- `prefers-reduced-motion` and `forced-colors` are respected.

## What is tested on every release

**Automated: axe-core 4.10, tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`** (`e2e/a11y.spec.ts`):

- All 17 website pages
- Every built-in theme: all pages in the default (Ivory), and the other seven themes on the Trades, Governance, Gantt, Features and KYC queue pages
- `auditThemeContrast()` checks text, accent, muted, success, danger and warning colours against rows, hover and selection in every theme
- Open states: filter popup, searchable select editor, popup form editor, menus, dialogs

**Scripted checks for criteria that axe can't fully judge:**

| WCAG | Check |
|---|---|
| 2.1.1 Keyboard, 2.1.2 No keyboard trap | Tab into the grid, move with the arrow keys, Tab out, Shift+Tab back (`e2e/ag-grid-issues.spec.ts`) |
| 2.1.1 Keyboard | Buttons inside cells: Enter moves into them, Tab cycles them, Escape returns to the grid |
| 2.4.3 Focus order | One Tab stop per grid (ARIA grid pattern); popup editors keep Tab inside the form, then return focus to the cell |
| 2.4.7 Focus visible, 2.4.11 Focus not obscured (minimum) | The focused cell has a visible indicator and is never hidden under the sticky grid header or site header |
| 2.5.8 Target size (minimum) | Grid controls are at least 24×24 CSS px, or have the spacing the criterion allows |
| 1.4.3 / 1.4.11 Contrast | Every built-in theme is checked by `auditThemeContrast()`; axe checks rendered text |
| 1.4.10 Reflow | No horizontal page scrolling at 320 CSS px (the grid scrolls inside itself) |
| 1.4.12 Text spacing | No clipped buttons with WCAG text-spacing overrides applied |
| 1.4.13 Content on hover or focus | Tooltips appear on hover *and* keyboard focus, dismiss with Escape, and stay while hovered |
| 2.3.3 Animation from interactions | `prefers-reduced-motion` turns off row and flash animations |
| 4.1.2 Name, role, value | Grid / treegrid roles, `aria-rowcount`, `aria-rowindex`, `aria-colindex`, `aria-sort`, `aria-selected`, `aria-expanded`; every control has an accessible name |
| 4.1.3 Status messages | Filter and search results, edit errors and saves are announced in a polite live region |

## Fixed in 0.6 because of this audit

- **16 colour pairs in 6 themes** were below 4.5:1, for example accent and success text on selected rows, the status-bar label in light themes, and the Gantt "Today" label in light themes. Each was moved by the smallest amount that passes.
- **Feedback button** no longer covers navigation links.

## Fixed in 0.5 because of this audit

- **Interactive charts.** They were `role="img"` while containing focusable bars (axe: nested-interactive). They now use `role="group"`.
- **Gantt splitter.** The focusable separator was missing `aria-valuenow`, `aria-valuemin` and `aria-valuemax`.
- **Gantt "Today" label.** Contrast was 2.29:1; it now uses dark text and passes.
- **Header buttons.** The column menu and filter buttons were 22 px and 20 px; both are now 24 px.
- **Import page.** The file input had no accessible name.
- **Code samples.** Scrollable code blocks weren't keyboard-focusable.
- **Pricing page.** Long inline code widened the page at 320 px.

## Not yet verified (needs people, not scripts)

- **Screen readers:** NVDA + Firefox/Chrome, JAWS + Chrome, VoiceOver + Safari (macOS and iOS), TalkBack + Chrome.
- **Windows High Contrast / forced-colors mode:** a visual review.
- **Zoom to 400 %** on every page.
- **Speech input** (Dragon, Voice Control): visible labels match accessible names.

## For your own application

- Give every grid a name with `ariaLabel: 'Trades'` (it becomes the grid's accessible name).
- If a custom cell renderer contains buttons or links, the grid makes them `tabindex="-1"` and reachable with Enter. For React renderers, set `tabIndex={-1}` yourself, because they render after the grid's check.
- Custom editors should label their fields. The popup is a `role="dialog"` named "Edit <column>".
