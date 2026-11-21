import { useMemo } from 'react';
import { PageHeader, Panel, GridView, StatusPill } from '../components';
import { makeTrades, type Trade } from '../data';

const CHECKS: Array<[string, string]> = [
  ['2.1.1 Keyboard, 2.1.2 No keyboard trap', 'Tab into the grid; Tab moves cell by cell and leaves after the last cell (tabNavigation: \'leave\' makes one Tab leave); arrow keys move between cells. Buttons inside cells: Enter moves into them, Escape returns to the grid'],
  ['2.4.3 Focus order', 'One Tab stop per grid (ARIA grid pattern); popup editors keep Tab inside the form, then return focus to the cell'],
  ['2.4.7 Focus visible, 2.4.11 Focus not obscured', 'The focused cell has a visible indicator and is never hidden under the sticky grid header or the site header'],
  ['2.5.8 Target size (minimum)', 'Grid controls are at least 24 × 24 CSS px, or have the spacing the criterion allows'],
  ['1.4.3, 1.4.11 Contrast', 'auditThemeContrast() checks text, accent, muted, success, danger and warning colours against rows, hover and selection in every built-in theme; axe checks rendered text'],
  ['1.4.10 Reflow', 'No horizontal page scrolling at 320 CSS px (the grid scrolls inside itself)'],
  ['1.4.12 Text spacing', 'No clipped buttons with the WCAG text-spacing overrides applied'],
  ['1.4.13 Content on hover or focus', 'Tooltips appear on hover and keyboard focus, dismiss with Escape, and stay while hovered'],
  ['2.3.3 Animation from interactions', 'prefers-reduced-motion turns off row and flash animations'],
  ['4.1.2 Name, role, value', 'grid / treegrid roles, aria-rowcount, aria-rowindex, aria-colindex, aria-sort, aria-selected, aria-expanded; every control has an accessible name'],
  ['4.1.3 Status messages', 'Filter and search results, edit errors and saves are announced in a polite live region'],
];

const KEYS: Array<[string, string]> = [
  ['Arrow keys, Home / End, Ctrl+Home / End, Page Up / Down', 'Move between cells'],
  ['Enter or F2', 'Edit the cell (or move into buttons inside it)'],
  ['Space', 'Select the row'],
  ['Shift + arrows', 'Extend the selection'],
  ['Ctrl+C / Ctrl+V, Ctrl+Z / Ctrl+Y', 'Copy and paste; undo and redo'],
  ['Alt+↓', 'Open the column menu'],
  ['Shift+← / →', 'Resize the column (on a header)'],
  ['Alt+Shift+↑ / ↓', 'Move the row'],
  ['Escape', 'Cancel the edit or close the menu'],
];

export default function AccessibilityPage() {
  const rows = useMemo(() => makeTrades(60, 21), []);
  return (
    <div className="stack">
      <PageHeader title="Accessibility" actions={<StatusPill tone="warn">Not yet independently audited</StatusPill>}>
        The target is WCAG 2.2 AA, which also covers the WCAG 2.1 AA that EN 301 549, Section 508 and the UK public-sector
        regulations refer to. Below is what is tested on every release, and what still needs people rather than scripts.
      </PageHeader>

      <Panel id="a11y-status" title="Where things stand">
        <ul className="check-list">
          <li>Every automated and scripted check on this page passes on every release, in continuous integration.</li>
          <li>Screen-reader testing by people has not been done yet. Until it has, describe Aurum Grid as <strong>&ldquo;designed and tested to WCAG 2.2 AA&rdquo;</strong>, not &ldquo;certified&rdquo; or &ldquo;compliant&rdquo;.</li>
          <li>A formal conformance report (VPAT / ACR) should follow an independent audit.</li>
        </ul>
      </Panel>

      <div className="cols-2">
        <Panel id="a11y-auto" title="Automated on every release" description="axe-core with the wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa rules.">
          <ul className="check-list">
            <li>Every page of this website, including this one, in the default theme</li>
            <li>All eight built-in themes on the Trades, Governance, Gantt, Features and Big data pages</li>
            <li>States that only exist after a click: filter popup, select and form editors, menus and dialogs</li>
            <li>Colour contrast of every theme token pair with <code>auditThemeContrast()</code></li>
          </ul>
        </Panel>
        <Panel id="a11y-people" title="Not yet verified" description="These need a person with the assistive technology.">
          <ul className="check-list">
            <li>Screen readers: NVDA with Firefox and Chrome, JAWS with Chrome, VoiceOver with Safari on macOS and iOS, TalkBack with Chrome</li>
            <li>Windows High Contrast (forced colours): a visual review</li>
            <li>Zoom to 400 % on every page</li>
            <li>Speech input (Dragon, Voice Control): visible labels match accessible names</li>
          </ul>
        </Panel>
      </div>

      <Panel id="a11y-scripted" title="Scripted checks for what axe can't judge" description="Browser tests that drive the keyboard and measure the page.">
        <div className="table-wrap" style={{ maxHeight: 'none' }}>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="control-table" data-testid="a11y-checks">
            <thead><tr><th scope="col">WCAG criterion</th><th scope="col">What the test does</th></tr></thead>
            <tbody>{CHECKS.map(([c, t]) => <tr key={c}><td>{c}</td><td>{t}</td></tr>)}</tbody>
          </table></div>
        </div>
      </Panel>

      <div className="cols-2">
        <Panel id="a11y-keys" title="Keyboard" description="One Tab stop per grid; the focused cell is announced through aria-activedescendant, so it works with virtual scrolling.">
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)"><table className="control-table">
            <thead><tr><th scope="col">Keys</th><th scope="col">Action</th></tr></thead>
            <tbody>{KEYS.map(([k, a]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{a}</td></tr>)}</tbody>
          </table></div>
        </Panel>
        <Panel id="a11y-try" flush title="Try it" description="Tab into the grid, then use the keys on the left. Sorting and filtering are announced.">
          <GridView<Trade> height={360} ariaLabel="Keyboard practice grid" rowData={rows} persistLayout={false} rowSelection="multiple"
            defaultColDef={{ sortable: true, resizable: true }}
            columnDefs={[{ field: 'tradeId', headerName: 'Trade', width: 110 }, { field: 'desk', filter: 'set', width: 110 }, { field: 'trader', width: 130 }, { field: 'pnl', headerName: 'P&L', type: 'numericColumn', editable: true, width: 110 }]} />
        </Panel>
      </div>

      <Panel id="a11y-fixed" title="Found and fixed by these checks">
        <ul className="check-list">
          <li><strong>0.6:</strong> 16 colour pairs in 6 themes were below 4.5:1 (for example accent and success text on selected rows); each was moved by the smallest amount that passes. The feedback button no longer covers navigation links.</li>
          <li><strong>0.5:</strong> interactive charts used role=&ldquo;img&rdquo; around focusable bars (now role=&ldquo;group&rdquo;); the Gantt splitter lacked aria-valuenow / min / max; the Gantt &ldquo;Today&rdquo; label was 2.29:1; header buttons were 20–22 px (now 24 px); the import file input had no name; scrollable code samples weren&rsquo;t keyboard-focusable.</li>
        </ul>
      </Panel>
    </div>
  );
}
