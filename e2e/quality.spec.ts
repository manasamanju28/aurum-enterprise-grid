import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const q = JSON.parse(readFileSync(resolve(__dirname, '../apps/demo/src/generated/quality.json'), 'utf8'));

test('Quality and speed page shows the measured results from docs/evidence', async ({ page }) => {
  await page.goto('/#/quality');
  await expect(page.locator('h1')).toHaveText('Quality and speed');
  const speed = page.locator('#speed');
  await expect(speed.getByRole('row')).toHaveCount(1 + q.benchmark.data.results.length);
  await expect(speed).toContainText('1,000,000');
  await expect(page.locator('#soak')).toContainText(`${q.soak.data.baseline.heapMB} MB at the start`);
  await expect(page.locator('#frameworks').getByRole('row')).toHaveCount(1 + q.frameworks.data.results.length);
  await expect(page.locator('#mutation')).toContainText(`${q.mutation.data.files[0].score}%`);
  // no competitor names on a marketing page
  await expect(page.locator('main, .stack').first()).not.toContainText(/ag[- ]?grid/i);
});

test('Quality page fits a phone without sideways scrolling @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/quality');
  await expect(page.locator('h1')).toHaveText('Quality and speed');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
