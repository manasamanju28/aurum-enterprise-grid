import { test, expect } from '@playwright/test';

test('docs: sidebar, search, feature guides and the API reference', async ({ page }) => {
  await page.goto('/#/docs');
  const article = page.getByTestId('doc-article');
  await expect(article.locator('#doc-title')).toHaveText('Introduction');
  await expect(article).not.toContainText(/AG Grid/i);

  await page.getByRole('navigation', { name: 'Documentation' }).getByRole('link', { name: 'React' }).click();
  await expect(article.locator('#doc-title')).toHaveText('React');
  await expect(article).toContainText('npm install @aurum-grid/react');

  await page.getByTestId('doc-search').fill('pivot');
  const nav = page.getByRole('navigation', { name: 'Documentation' });
  await expect(nav.getByRole('link', { name: /Pivoting/ })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'React' })).toHaveCount(0);
  await nav.getByRole('link', { name: /^Pivoting/ }).click();
  await expect(article.locator('#doc-title')).toHaveText('Pivoting');
  await expect(article).toContainText('Enterprise');
  await expect(article.getByRole('link', { name: 'See it running' })).toHaveAttribute('href', '#/features?f=pivot');

  await page.goto('/#/docs?p=ref-options');
  await expect(article.locator('#doc-title')).toHaveText('Grid options');
  const table = page.getByTestId('doc-ref-table');
  await page.getByTestId('doc-ref-filter').fill('rowSelection');
  await expect(table.locator('#ref-rowSelection')).toBeVisible();
  await expect(table.locator('tbody tr').first()).toBeVisible();

  await page.goto('/#/docs?p=ref-api');
  await page.getByTestId('doc-ref-filter').fill('explainCell');
  await expect(page.getByTestId('doc-ref-table').locator('#ref-explainCell')).toContainText('Ent');

  // short links by feature id work too
  await page.goto('/#/docs?p=grouping');
  await expect(article.locator('#doc-title')).toHaveText('Grouping & aggregation');
});

test('docs on a phone: page picker instead of the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/docs?p=installation');
  await expect(page.getByRole('navigation', { name: 'Documentation' })).toBeHidden();
  await page.getByTestId('doc-jump').selectOption('vue');
  await expect(page.getByTestId('doc-article').locator('#doc-title')).toHaveText('Vue');
});
