/**
 * Browser checks for AG Grid issues that only show up with real layout, focus and resize
 * behaviour. Uses the published UMD bundle (window.AurumGrid), exactly as a CDN user would.
 */
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';

const UMD = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.umd.js');
const CSS = resolve(__dirname, '../packages/aurum-grid/dist/aurum-grid.css');

async function page0(page: Page, body: string) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font-family:sans-serif">${body}</body></html>`);
  await page.addStyleTag({ path: CSS });
  await page.addScriptTag({ path: UMD });
  return errors;
}
const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}`, desk: ['FX', 'Rates', 'Credit'][i % 3], qty: (i + 1) * 10, note: `Row ${i} with a deliberately long note that will be truncated in a narrow column` }));

test('#12547 keyboard users can Tab into the grid and Tab out again (no keyboard trap)', async ({ page }) => {
  await page0(page, '<input id="before" aria-label="Before"><div id="g" style="height:300px;width:600px"></div><input id="after" aria-label="After">');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, columnDefs: [{ field: 'id' }, { field: 'desk', editable: true }, { field: 'qty' }], tabNavigation: 'leave',
  }), rows(20));
  await page.focus('#before');
  await page.keyboard.press('Tab');
  await expect(page.locator('.agr-viewport')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Tab');
  await expect(page.locator('#after')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('.agr-viewport')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.locator('#before')).toBeFocused();
});

test('default Tab moves cell to cell (AG Grid) and leaves after the last cell', async ({ page }) => {
  await page0(page, '<input id="before" aria-label="Before"><div id="g" style="height:300px;width:600px"></div><input id="after" aria-label="After">');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, columnDefs: [{ field: 'id' }, { field: 'desk' }],
  }), rows(1));
  await page.focus('#before');
  await page.keyboard.press('Tab');
  await expect(page.locator('.agr-viewport')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.locator('.agr-cell-focus')).toHaveAttribute('data-col-id', 'desk');
  await page.keyboard.press('Tab');
  await expect(page.locator('#after')).toBeFocused();
});

test('#1173 / #1293 a grid created inside a hidden tab renders correctly when the tab is shown', async ({ page }) => {
  const errors = await page0(page, '<div id="tab" style="display:none"><div id="g" style="height:300px;width:700px"></div></div>');
  await page.evaluate((data) => { (window as any).g = (window as any).AurumGrid.createGrid(document.getElementById('g'), { rowData: data, columnDefs: [{ field: 'id', flex: 1 }, { field: 'desk', flex: 1 }, { field: 'qty', flex: 1 }] }); }, rows(50));
  await page.evaluate(() => { document.getElementById('tab')!.style.display = 'block'; });
  await expect(page.locator('.agr-row[data-row-index="0"]')).toBeVisible();
  const widths = await page.locator('.agr-header-cell').evaluateAll((els) => els.map((e) => (e as HTMLElement).getBoundingClientRect().width));
  expect(widths.every((w) => w > 150)).toBe(true); // flex columns filled the 700px once visible
  expect(errors).toEqual([]);
});

test('#6562 / #2588 resizing the window repeatedly causes no ResizeObserver errors', async ({ page }) => {
  const errors = await page0(page, '<div id="g" style="height:60vh;width:100%"></div>');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), { rowData: data, columnDefs: [{ field: 'id', flex: 1 }, { field: 'desk', flex: 2 }, { field: 'qty' }] }), rows(200));
  for (const w of [1200, 600, 900, 400, 1300, 700]) {
    await page.setViewportSize({ width: w, height: 700 });
    await page.waitForTimeout(60);
  }
  expect(errors.filter((e) => /ResizeObserver/i.test(e))).toEqual([]);
  expect(errors).toEqual([]);
});

test('#2634 horizontal scroll works with the mouse wheel over the header too', async ({ page }) => {
  await page0(page, '<div id="g" style="height:300px;width:500px"></div>');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, columnDefs: Array.from({ length: 20 }, (_, i) => ({ colId: `c${i}`, valueGetter: () => i, width: 120 })),
  }), rows(10));
  const hb = (await page.locator('.agr-header-cell').first().boundingBox())!;
  await page.mouse.move(hb.x + 20, hb.y + 5);
  // Under heavy parallel load a single synthetic wheel event can be dropped, so re-send until it lands.
  await expect(async () => {
    await page.mouse.wheel(400, 0);
    expect(await page.locator('.agr-viewport').evaluate((el) => el.scrollLeft)).toBeGreaterThan(100);
  }).toPass({ timeout: 10_000 });
});

test('#2667 / #4114 buttons inside cells are reachable and usable with the keyboard', async ({ page }) => {
  await page0(page, '<div id="g" style="height:300px;width:700px"></div>');
  await page.evaluate((data) => {
    const A = (window as any).AurumGrid;
    (window as any).g = A.createGrid(document.getElementById('g'), {
      rowData: data, getRowId: ({ data: d }: any) => d.id,
      columnDefs: [{ field: 'id' }, { field: 'desk', editable: true }, { colId: 'act', cellRenderer: A.rowActionsRenderer({ delete: true }) }],
    });
  }, rows(5));
  await page.locator('.agr-viewport').focus();
  await page.keyboard.press('ArrowDown');
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
  // focus starts on row 0, so ArrowDown puts us on row 1
  await page.keyboard.press('Enter'); // move focus into the cell's buttons
  await expect(page.locator('.agr-row[data-row-index="1"] [aria-label="Edit row"]')).toBeFocused();
  await page.keyboard.press('Tab'); // Tab cycles inside the cell instead of leaving the grid
  await expect(page.locator('.agr-row[data-row-index="1"] [aria-label="Delete row"]')).toBeFocused();
  await page.keyboard.press('Escape'); // back to the grid
  await expect(page.locator('.agr-viewport')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // activates Edit row
  await expect(page.locator('.agr-row[data-row-index="1"]')).toHaveClass(/agr-row-editing/);
  await page.keyboard.press('Escape');
  // in-cell buttons are not Tab stops: Tab from the grid leaves it
  expect(await page.locator('.agr-row-action').evaluateAll((els) => els.every((e) => e.getAttribute('tabindex') === '-1'))).toBe(true);
});

test('#45 grand total row stays visible at the bottom while scrolling, aligned with its columns', async ({ page }) => {
  await page0(page, '<div id="g" style="height:300px;width:600px"></div>');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, grandTotalRow: 'pinnedBottom', columnDefs: [{ field: 'id' }, { field: 'desk' }, { field: 'qty', type: 'numericColumn', aggFunc: 'sum' }],
  }), rows(100));
  const total = page.locator('.agr-total-row');
  await expect(total.locator('[data-col-id="qty"]')).toHaveText('50,500');
  const vp = page.locator('.agr-viewport');
  const vb = (await vp.boundingBox())!;
  const tb = (await total.boundingBox())!;
  expect(Math.abs(tb.y + tb.height - (vb.y + vb.height))).toBeLessThan(20);
  await vp.evaluate((el) => (el.scrollTop = 1500));
  await page.waitForTimeout(100);
  const tb2 = (await total.boundingBox())!;
  expect(Math.abs(tb2.y - tb.y)).toBeLessThan(2);
  const hx = (await page.locator('.agr-header-cell[data-col-id="qty"]').boundingBox())!.x;
  const fx = (await total.locator('[data-col-id="qty"]').boundingBox())!.x;
  expect(Math.abs(hx - fx)).toBeLessThan(1);
});

test('#415 / #3225 truncated text shows a tooltip after the configured delay, also on keyboard focus', async ({ page }) => {
  await page0(page, '<div id="g" style="height:300px;width:600px"></div>');
  await page.evaluate((data) => (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, tooltipShowMode: 'whenTruncated', tooltipShowDelay: 200, columnDefs: [{ field: 'id', width: 80 }, { field: 'note', width: 140 }],
  }), rows(5));
  const cell = page.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="note"]');
  // Measure the delay inside the page, so a slow test machine can't make it look shorter or longer.
  await page.evaluate(() => {
    const w = window as any;
    w.__hoverAt = 0;
    w.__tipAt = 0;
    document.addEventListener('mouseover', () => { if (!w.__hoverAt) w.__hoverAt = performance.now(); }, true);
    new MutationObserver(() => { if (!w.__tipAt && document.querySelector('.agr-tooltip')) w.__tipAt = performance.now(); }).observe(document.body, { childList: true, subtree: true });
  });
  await cell.hover();
  await expect(page.locator('.agr-tooltip')).toHaveText(/Row 1 with a deliberately long note/);
  const waited = await page.evaluate(() => (window as any).__tipAt - (window as any).__hoverAt);
  expect(waited).toBeGreaterThanOrEqual(190);
  await expect(cell).toHaveAttribute('aria-describedby', /tooltip/);
  await page.mouse.move(5, 5);
  await expect(page.locator('.agr-tooltip')).toHaveCount(0);
  await page.locator('.agr-viewport').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const focusedRow = await page.locator('.agr-cell-focus').evaluate((el) => el.closest<HTMLElement>('.agr-row')!.dataset.rowIndex);
  await expect(page.locator('.agr-tooltip')).toHaveText(new RegExp(`Row ${focusedRow} with`));
  await page.keyboard.press('Escape');
  await expect(page.locator('.agr-tooltip')).toHaveCount(0);
});

test('#839 search highlight & #87 selectable cell text work in a real browser', async ({ page }) => {
  await page0(page, '<div id="g" style="height:300px;width:600px"></div>');
  await page.evaluate((data) => { (window as any).g = (window as any).AurumGrid.createGrid(document.getElementById('g'), {
    rowData: data, highlightQuickFilterMatches: true, enableCellTextSelection: true, columnDefs: [{ field: 'id' }, { field: 'desk' }],
  }); }, rows(9));
  await page.evaluate(() => (window as any).g.setQuickFilter('rat'));
  await expect(page.locator('mark.agr-match').first()).toHaveText('Rat');
  const sel = await page.locator('.agr-cell').first().evaluate((el) => getComputedStyle(el).userSelect);
  expect(sel).toBe('text');
});
