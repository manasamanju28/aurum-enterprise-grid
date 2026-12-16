import { test, expect } from '@playwright/test';

test('sponsor page: every package free, with a package comparison', async ({ page }) => {
  await page.goto('/#/sponsor');
  await expect(page.locator('h1')).toHaveText('Free and open source');
  await expect(page.getByRole('heading', { name: 'Sponsor', exact: true })).toBeVisible();
  const table = page.getByTestId('editions-table');
  await expect(table.getByRole('row', { name: /Row grouping/ }).getByLabel('Not included')).toHaveCount(1);
  await expect(table.getByRole('row', { name: /Sorting, text/ }).getByLabel('Included')).toHaveCount(2);
  await expect(page.locator('.plan-price')).toHaveCount(0);
});

test('get started: one free path from install to advanced features', async ({ page }) => {
  await page.goto('/#/get-started');
  const steps = page.getByTestId('get-started-steps');
  await expect(steps.locator(':scope > li')).toHaveCount(4);
  await expect(steps).toContainText('npm install @aurum-grid/core');
  await expect(steps).toContainText('npm install @aurum-grid/enterprise');
  await expect(steps).toContainText('registerEnterprise();');
  await expect(steps).not.toContainText('licenseKey');
});

test('feature catalog marks Enterprise examples', async ({ page }) => {
  await page.goto('/#/features');
  const nav = page.getByRole('navigation', { name: 'Features' });
  await expect(nav.getByRole('button', { name: 'Grouping & aggregation (Enterprise)' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Filtering', exact: true })).toBeVisible();
});

test('the website can run with the core package only (?edition=community)', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  await page.goto('/?edition=community#/big-data');
  await expect(page.getByTestId('community-preview')).toHaveText('Core package only');
  await expect(page.getByTestId('bd-needs-enterprise')).toBeVisible();
  await expect.poll(() => warnings.some((w) => w.includes('server-side row model needs @aurum-grid/enterprise'))).toBe(true);
  await expect(page.locator('.agr-watermark:visible')).toHaveCount(0);
  // Without the flag, the advanced features are back.
  await page.goto('/#/big-data');
  await expect(page.getByTestId('bd-needs-enterprise')).toHaveCount(0);
  await expect(page.locator('.agr-row').filter({ hasText: 'EMEA' }).first()).toBeVisible({ timeout: 15_000 });
});
