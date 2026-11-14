import { test, expect } from '@playwright/test';

test('Big data: a million records on the server-side row model, loaded a block at a time', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#/big-data');
  await expect(page.locator('h1')).toContainText('One million rows, server-side');
  const grid = page.getByRole('treegrid', { name: 'Customer records' }).or(page.getByRole('grid', { name: 'Customer records' }));
  // top-level groups arrive from the "server"
  const emea = page.locator('.agr-row').filter({ hasText: 'EMEA' }).first();
  await expect(emea).toBeVisible({ timeout: 15_000 });
  await expect(emea.locator('.agr-group-count')).toHaveText(/\(\d{3},\d{3}\)/);
  const sentBefore = Number((await page.getByTestId('bd-rows-sent').textContent())!.replace(/,/g, ''));
  expect(sentBefore).toBeLessThan(10);

  // open EMEA, then High risk inside it: the request carries the group path
  await emea.locator('.agr-group-toggle').click();
  const high = page.locator('.agr-row').filter({ hasText: /^.*High/ }).filter({ has: page.locator('.agr-group-toggle') }).first();
  await expect(high).toBeVisible();
  await high.locator('.agr-group-toggle').click();
  await expect(page.getByTestId('bd-last-request')).toContainText('["EMEA","High"]');
  await expect(page.locator('.agr-row').filter({ hasText: /C-\d{7}/ }).first()).toBeVisible();
  const sent = Number((await page.getByTestId('bd-rows-sent').textContent())!.replace(/,/g, ''));
  expect(sent).toBeLessThan(1000); // a few blocks, not the 100k+ records in the group

  // sort is sent to the server
  await page.locator('.agr-header-cell[data-col-id="value"] .agr-header-label').click();
  await expect(page.getByTestId('bd-last-request')).toContainText('sort value');

  // regroup by status
  await page.getByTestId('bd-grouping').selectOption('status-owner');
  await expect(page.locator('.agr-row').filter({ hasText: 'Escalated' }).first()).toBeVisible();
  await expect(grid).toBeVisible();
  expect(errors).toEqual([]);
});

test('Big data benchmark runs in the browser and reports every step', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#/big-data');
  await page.getByTestId('bd-size').selectOption('250000');
  await page.getByTestId('bd-bench-run').click();
  const table = page.getByTestId('bd-bench-table');
  await expect(table).toBeVisible({ timeout: 90_000 });
  await expect(table.locator('tbody tr')).toHaveCount(8);
  await expect(table).toContainText('Grid: jump to the middle');
});

test('Governance: bulk update of selected accounts, and through four-eyes approval', async ({ page }) => {
  await page.goto('/#/governance');
  const grid = page.getByRole('grid', { name: 'Customer accounts' }).or(page.getByRole('treegrid', { name: 'Customer accounts' }));
  await expect(grid).toBeVisible();
  const boxes = page.locator('#gov-grid .agr-row .agr-row-checkbox');
  for (let i = 0; i < 3; i++) await boxes.nth(i).check();
  await expect(page.getByTestId('gov-bulk')).toContainText('3 selected');
  await page.getByTestId('gov-bulk-value').selectOption('Frozen');
  await page.getByTestId('gov-bulk-apply').click();
  await expect(page.locator('#gov-grid .agr-row').filter({ hasText: 'Frozen' })).toHaveCount(3);
  // with approval required the same action creates drafts instead
  await page.getByTestId('gov-approvals').click();
  await page.getByTestId('gov-bulk-value').selectOption('Dormant');
  await page.getByTestId('gov-bulk-apply').click();
  await expect(page.locator('#gov-approvals')).toContainText('3 draft changes');
});

test('Saved views: share as a link and open it', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#/features?f=views');
  const ex = page.locator('section, .example').filter({ has: page.getByRole('heading', { name: 'Saved views' }) }).first();
  await ex.scrollIntoViewIfNeeded();
  await ex.locator('.agr-header-cell[data-col-id="pnl"] .agr-header-label').click();
  await ex.getByLabel('Name:').fill('By P&L');
  await ex.getByRole('button', { name: 'Save view' }).click();
  await ex.getByTestId('views-share').click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#\/features\?f=views&view=agv1\.[A-Za-z0-9_-]+$/);
  const view = new URL(link).hash.split('view=')[1];
  // a colleague with an empty browser opens the link
  const other = await context.newPage();
  await other.goto('/');
  await other.evaluate(() => localStorage.clear());
  await other.goto(`/#/features?f=views&view=${view}`);
  await expect(other.getByText('Opened shared view "By P&L".')).toBeVisible();
  await expect(other.locator('.chip').filter({ hasText: 'By P&L' })).toBeVisible();
});

test('AG Grid compatibility page converts code live and runs the result', async ({ page }) => {
  await page.goto('/#/compatibility');
  await expect(page.getByLabel('Converted code')).toContainText("import { AurumGrid } from '@aurum-grid/react';");
  await expect(page.getByLabel('Converted code')).toContainText("filter: 'set'");
  await expect(page.getByTestId('compat-warnings')).toContainText('license key');
  await page.getByTestId('compat-src').fill("const opts = { rowModelType: 'serverSide', enableFillHandle: true };");
  // server-side and the fill handle are supported now, so nothing is left to check by hand
  await expect(page.getByTestId('compat-warnings')).toBeEmpty();
  await expect(page.getByRole('treegrid', { name: 'Converted sample' })).toBeVisible();
  await expect(page.getByTestId('compat-matrix')).toContainText('Viewport');
  await expect(page.getByTestId('compat-matrix').locator('tr', { hasText: 'Fill handle' })).toContainText('Supported');
});
