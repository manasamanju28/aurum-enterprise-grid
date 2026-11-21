import { test, expect } from '@playwright/test';

// The 0.6.0 grid features on the Features page.
test('row spanning merges equal cells and tells screen readers', async ({ page }) => {
  await page.goto('/#/features?f=spanning');
  const span = page.locator('#feature .agr-cell-span').first();
  await expect(span).toBeVisible();
  expect(Number(await span.getAttribute('aria-rowspan'))).toBeGreaterThan(1);
});

test('right-to-left layout sets dir="rtl" on the grid', async ({ page }) => {
  await page.goto('/#/features?f=rtl');
  await expect(page.locator('#feature .agr-rtl')).toHaveAttribute('dir', 'rtl');
});

test('server-side tree loads a folder on demand and applies a transaction', async ({ page }) => {
  await page.goto('/#/features?f=ss-tree');
  const tech = page.locator('#feature .agr-row', { hasText: 'Technology' }).first();
  await tech.locator('.agr-group-toggle').click();
  await expect(page.locator('#feature .agr-row', { hasText: 'Platform' })).toBeVisible();
  await page.getByRole('button', { name: 'Hire into Technology' }).click();
  await expect(page.locator('#feature .agr-row', { hasText: 'New team 1' })).toBeVisible();
  await expect(page.locator('#feature')).not.toContainText('(0)');
});

test('server-side pivot builds column groups from the server', async ({ page }) => {
  await page.goto('/#/features?f=ss-pivot');
  await expect(page.locator('#feature .agr-header-group-cell', { hasText: 'EMEA' }).first()).toBeVisible();
});

test('viewport rows arrive from the server', async ({ page }) => {
  await page.goto('/#/features?f=viewport');
  await expect(page.locator('#feature .agr-row[data-row-index="0"]')).toContainText('SYM00000');
});

