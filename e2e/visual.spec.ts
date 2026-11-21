/**
 * Visual regression: screenshots of the grid in its main states and themes, compared with stored
 * baselines, so an accidental change to how anything looks fails the build.
 *
 * Baselines depend on the operating system's fonts. They live in e2e/visual.spec.ts-snapshots and are
 * created per platform; after an intended visual change, refresh them with:
 *   pnpm e2e visual.spec.ts --update-snapshots
 */
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

const UMD = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.umd.js');
const CSS = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.css');

const STATES: Record<string, string> = {
  basic: '{}',
  sorted_filtered: `{ onGridReady: (e) => { e.api.applyColumnState({ state: [{ colId: 'pnl', sort: 'desc' }] }); e.api.setFilterModel({ desk: { filterType: 'set', values: ['FX', 'Rates'] } }); } }`,
  grouped_totals: `{ columnDefs: [{ field: 'desk', rowGroup: true, hide: true }, { field: 'trader' }, { field: 'qty', aggFunc: 'sum' }, { field: 'pnl', aggFunc: 'sum' }], groupDefaultExpanded: 1, grandTotalRow: 'bottom' }`,
  selection_range: `{ rowSelection: { mode: 'multiRow' }, cellSelection: true, onGridReady: (e) => { e.api.getDisplayedRowAtIndex(1).setSelected(true); e.api.getDisplayedRowAtIndex(3).setSelected(true); e.api.addCellRange({ rowStartIndex: 2, rowEndIndex: 5, columns: ['qty', 'pnl'] }); } }`,
  pinned_rtl_like: `{ columnDefs: [{ field: 'trader', pinned: 'left' }, { field: 'desk' }, { field: 'qty' }, { field: 'pnl', pinned: 'right' }], pinnedBottomRowData: [{ trader: 'Total', qty: 999, pnl: 12345 }] }`,
  colour_rules: `{ formatRules: [{ colId: 'qty', type: 'dataBar' }, { colId: 'pnl', type: 'colorScale' }, { colId: 'pnl', type: 'iconSet' }] }`,
  status_side_bar: `{ statusBar: true, sideBar: 'columns' }`,
  empty: `{ rowData: [] }`,
};
const THEMES = ['light', 'dark', 'high-contrast'];

async function render(page: Page, state: string, theme: string) {
  await page.setViewportSize({ width: 1100, height: 520 });
  await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font-family:Arial,Helvetica,sans-serif"><div id="g" style="height:500px;width:1080px;margin:10px"></div></body></html>');
  await page.addStyleTag({ path: CSS });
  await page.addStyleTag({ content: '*{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  await page.addScriptTag({ path: UMD });
  await page.evaluate(
    ([extra, th]) => {
      const A = (window as any).AurumGrid;
      A.registerEnterprise?.();
      const desks = ['Rates', 'FX', 'Credit', 'Equities'];
      const traders = ['Ada', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jon', 'Kim', 'Lu'];
      const rowData = traders.map((t, i) => ({ id: String(i), trader: t, desk: desks[i % 4], qty: 100 + ((i * 37) % 400), pnl: ((i * 7919) % 20000) - 8000 }));
      // eslint-disable-next-line no-new-func -- test fixture only: builds the options object from the table above
      const opts = new Function(`return (${extra})`)();
      A.createGrid(document.getElementById('g'), {
        theme: th,
        rowData,
        getRowId: ({ data }: any) => data.id,
        columnDefs: [{ field: 'trader' }, { field: 'desk', filter: 'set' }, { field: 'qty', type: 'numericColumn' }, { field: 'pnl', type: 'numericColumn' }],
        ...opts,
      });
    },
    [state, theme] as const,
  );
  await page.waitForTimeout(300);
}

for (const theme of THEMES) {
  for (const [name, state] of Object.entries(STATES)) {
    test(`looks the same: ${name} · ${theme}`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'baselines are kept for Chromium');
      // fonts differ between machines: baselines are made in this repo's reference environment. In CI, set
      // VISUAL=1 once the baselines have been regenerated on the CI image (npx playwright test visual --update-snapshots).
      test.skip(!!process.env.CI && !process.env.VISUAL, 'set VISUAL=1 to compare screenshots in CI');
      await render(page, state, theme);
      await expect(page.locator('#g')).toHaveScreenshot(`${name}-${theme}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
    });
  }
}
