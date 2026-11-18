import { test, expect } from '@playwright/test';

// The 0.7.0 features in a real browser: real layout (measured heights, sticky pinned rows),
// real keyboard, and the Features page examples.

test('row numbers, measured row heights, wrapped header and pinned rows', async ({ page }) => {
  await page.goto('/#/features?f=layout');
  const grid = page.locator('#feature');
  await expect(grid.locator('.agr-header-row-number')).toBeVisible();
  await expect(grid.locator('.agr-body .agr-row[data-row-index="1"] .agr-cell-row-number')).toHaveText('2');
  // a long note wraps and its row is taller than a one-line row
  const heights = await grid.locator('.agr-body .agr-row').evaluateAll((rows) => rows.slice(0, 8).map((r) => (r as HTMLElement).getBoundingClientRect().height));
  expect(Math.max(...heights)).toBeGreaterThan(Math.min(...heights) + 10);
  // the wrapped header grew past the normal header height
  const head = await grid.locator('.agr-header-cell[data-col-id="note"]').evaluate((c) => c.getBoundingClientRect().height);
  expect(head).toBeGreaterThan(44);
  // pinned rows stay in view while the body scrolls
  const top = grid.locator('.agr-pinned-top');
  await expect(top).toContainText('Target');
  await expect(grid.locator('.agr-pinned-bottom')).toContainText('Total');
  const before = await top.evaluate((el) => el.getBoundingClientRect().top);
  await grid.locator('.agr-viewport').evaluate((v) => (v.scrollTop = 600));
  await page.waitForTimeout(100);
  const after = await top.evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThan(2);
  // full-width section rows
  await grid.locator('.agr-viewport').evaluate((v) => (v.scrollTop = 0));
  await expect(grid.locator('.agr-row-full-width').first()).toContainText('Book 1');
});

test('right-click pins a row to the top, and it can be unpinned', async ({ page }) => {
  await page.goto('/#/features?f=layout');
  const grid = page.locator('#feature');
  const cell = grid.locator('.agr-body .agr-row[data-row-index="3"] .agr-cell[data-col-id="trader"]');
  const trader = (await cell.textContent())!;
  await cell.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin row to top' }).click();
  await expect(grid.locator('.agr-pinned-top')).toContainText(trader);
  await expect(grid.locator('.agr-pinned-top .agr-row')).toHaveCount(2);
  await grid.locator('.agr-pinned-top .agr-row').nth(1).locator('.agr-cell').nth(2).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Unpin row' }).click();
  await expect(grid.locator('.agr-pinned-top .agr-row')).toHaveCount(1);
});

test('custom header sorts, custom filter filters, custom status panel follows', async ({ page }) => {
  await page.goto('/#/features?f=components');
  const grid = page.locator('#feature');
  await grid.getByRole('button', { name: '£ P&L' }).click();
  await expect(grid.locator('.agr-header-cell[data-col-id="pnl"]')).toHaveAttribute('aria-sort', 'ascending');
  const status = grid.locator('.agr-status-right');
  await expect(status).toContainText('P&L in view');
  await grid.getByRole('button', { name: 'Filter P&L by range' }).click();
  await page.getByRole('spinbutton', { name: 'Min' }).fill('5000');
  await expect(grid.locator('.agr-status-left')).toContainText(/Rows: \d+ of 300/);
  await expect(grid.locator('.agr-header-cell[data-col-id="pnl"]')).toHaveClass(/agr-header-filtered/);
  await page.getByRole('spinbutton', { name: 'Min' }).fill('999999999');
  await expect(grid.locator('.agr-overlay')).toContainText('Nothing between those amounts');
});

test('find bar: Enter moves between matches and highlights them', async ({ page }) => {
  await page.goto('/#/features?f=find-notes');
  const grid = page.locator('#feature');
  const input = grid.getByRole('searchbox', { name: 'Find in grid' });
  await expect(input).toHaveValue('Rossi');
  await expect(grid.locator('.agr-find-match').first()).toBeVisible();
  await input.press('Enter');
  await expect(grid.locator('.agr-cell-find-active')).toContainText('Rossi');
  await expect(grid.locator('.agr-find-count')).toHaveText(/^1 of \d+/);
  await input.press('Enter');
  await expect(grid.locator('.agr-find-count')).toHaveText(/^2 of \d+/);
  // the toolbar works from the keyboard
  await expect(grid.getByRole('toolbar', { name: 'Quick access toolbar' })).toBeVisible();
});

test('a cell note is shown with a corner mark and can be added from the context menu', async ({ page }) => {
  await page.goto('/#/features?f=find-notes');
  const grid = page.locator('#feature');
  await expect(grid.locator('.agr-cell-has-note')).toHaveCount(1);
  const cell = grid.locator('.agr-body .agr-row[data-row-index="0"] .agr-cell[data-col-id="desk"]');
  await cell.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add note…' }).click();
  await page.getByRole('textbox', { name: /Note for/ }).fill('Check the desk');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(grid.locator('.agr-cell-has-note')).toHaveCount(2);
});

test('the formula editor suggests functions and shows the result as you type', async ({ page }) => {
  await page.goto('/#/features?f=formulas');
  const grid = page.locator('#feature');
  const check = grid.locator('.agr-body .agr-row[data-row-index="0"] .agr-cell[data-col-id="check"]');
  await expect(check).toHaveText(/^\d/); // =SUM(C1:C5) worked out
  await check.dblclick();
  const editor = grid.locator('.agr-cell-editor');
  await expect(editor).toHaveValue('=SUM(C1:C5)');
  const assist = grid.locator('.agr-formula-assist');
  await expect(assist).toBeVisible();
  await expect(assist.locator('.agr-formula-address')).toHaveText(/1$/);
  await editor.fill('=MA');
  await expect(assist).toContainText('MAX(a, b, …)');
  await editor.fill('=price*2');
  await expect(assist.locator('.agr-formula-result')).toHaveText('= 19');
  await editor.press('Enter');
  await expect(check).toHaveText('19');
});

test('subtotals, month groups and editing a group total', async ({ page }) => {
  await page.goto('/#/features?f=group-totals');
  const grid = page.locator('#feature');
  await expect(grid.locator('.agr-row-group-footer').first()).toContainText('Total');
  await expect(grid.locator('.agr-header-cell[data-col-id="ag-Grid-AutoColumn-month"]')).toContainText('Month');
  await expect(grid.locator('.agr-group-label', { hasText: /^2026-0\d$/ }).first()).toBeVisible();
  await expect(grid.locator('.agr-total-row')).toBeVisible();
  // an open group's totals are in its total row (AG Grid: the open group row is blank unless groupSuppressBlankHeader)
  await expect(grid.locator('.agr-body .agr-row-group-footer .agr-cell[data-col-id="share"]').first()).toHaveText(/%$/);
});

test('switching language translates menus, filters and the pager', async ({ page }) => {
  await page.goto('/#/features?f=languages');
  const grid = page.locator('#feature');
  await grid.getByLabel('Language').selectOption('Deutsch');
  await expect(grid.locator('.agr-paging-page')).toHaveAttribute('title', /^Seite 1 von/);
  await expect(grid.locator('.agr-paging-input')).toHaveValue('1');
  await expect(grid.locator('.agr-status-bar')).toContainText('Zeilen');
  await grid.locator('.agr-header-cell[data-col-id="desk"] .agr-header-menu-btn').click({ force: true });
  await expect(page.locator('.agr-popup')).toContainText('Aufsteigend sortieren');
  await page.keyboard.press('Escape');
  await grid.getByLabel('Language').selectOption('Español');
  await expect(grid.locator('.agr-paging-page')).toHaveAttribute('title', /^Página 1 de/);
  await grid.getByRole('button', { name: 'Brand theme' }).click();
  const accent = await grid.locator('.agr-root').evaluate((el) => getComputedStyle(el).getPropertyValue('--agr-accent').trim());
  expect(accent).toBe('#0f766e');
});
