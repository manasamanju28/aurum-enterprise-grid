import { test, expect } from '@playwright/test';

test('pricing shows a free Community edition and a paid Enterprise edition, with a comparison', async ({ page }) => {
  await page.goto('/#/pricing');
  await expect(page.getByRole('heading', { name: 'Community', exact: true })).toBeVisible();
  await expect(page.locator('.plan', { has: page.locator('#plan-community') }).locator('.plan-price')).toContainText('Free');
  await expect(page.locator('.plan').filter({ hasText: 'Most popular' }).locator('h2')).toHaveText('Enterprise');
  const table = page.getByTestId('editions-table');
  await expect(table.getByRole('row', { name: /Row grouping/ }).getByLabel('Not included')).toHaveCount(1);
  await expect(table.getByRole('row', { name: /Sorting, text/ }).getByLabel('Included')).toHaveCount(2);
  await page.getByTestId('plan-community-cta').click();
  await expect(page.locator('h1')).toHaveText('Get started');
});

test('get started: Community and Enterprise onboarding tracks', async ({ page }) => {
  await page.goto('/#/get-started');
  await expect(page.getByTestId('track-community')).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByTestId('community-steps')).toContainText('npm install @aurum-grid/core');
  await expect(page.getByTestId('community-steps')).not.toContainText('registerEnterprise');
  await page.getByTestId('track-enterprise').click();
  await expect(page).toHaveURL(/#\/get-started\?track=enterprise$/);
  const steps = page.getByTestId('enterprise-steps');
  await expect(steps).toContainText('npm install @aurum-grid/enterprise');
  await expect(steps).toContainText('registerEnterprise({ licenseKey');
  await expect(steps.locator('li')).toHaveCount(5);
});

test('feature catalog marks Enterprise examples', async ({ page }) => {
  await page.goto('/#/features');
  const nav = page.getByRole('navigation', { name: 'Features' });
  await expect(nav.getByRole('button', { name: 'Grouping & aggregation (Enterprise)' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Filtering', exact: true })).toBeVisible();
});

test('the website can run as Community only (?edition=community)', async ({ page }) => {
  const warnings: string[] = [];
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  await page.goto('/?edition=community#/big-data');
  await expect(page.getByTestId('community-preview')).toHaveText('Community edition · free');
  await expect(page.getByTestId('bd-needs-enterprise')).toBeVisible();
  await expect.poll(() => warnings.some((w) => w.includes('server-side row model is an Enterprise feature'))).toBe(true);
  await expect(page.locator('.agr-watermark:visible')).toHaveCount(0);
  // Without the flag, Enterprise is back.
  await page.goto('/#/big-data');
  await expect(page.getByTestId('bd-needs-enterprise')).toHaveCount(0);
  await expect(page.locator('.agr-row').filter({ hasText: 'EMEA' }).first()).toBeVisible({ timeout: 15_000 });
});
