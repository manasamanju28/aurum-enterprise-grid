import { test, expect } from '@playwright/test';

test('trades: full-row edit with ✎, review mode keeps edits pending until Save', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('view-menu').click();
  await page.getByTestId('review-mode').click();
  const row = page.locator('.agr-root').first().locator('.agr-row[data-row-index="1"]');
  await row.getByRole('button', { name: 'Edit row' }).click();
  await expect(row).toHaveClass(/agr-row-editing/);
  await expect(row.locator('input:focus')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('77000');
  await page.keyboard.press('Enter');
  await expect(row).not.toHaveClass(/agr-row-editing/);
  await expect(page.getByTestId('pending-bar')).toContainText('1 unsaved change');
  await page.getByTestId('save-changes').click();
  await expect(page.getByTestId('pending-bar')).toContainText('Review mode');
  await expect(row).toContainText('77,000');
});

test('trades: Escape cancels a row edit without changing data', async ({ page }) => {
  await page.goto('/#/trades');
  const row = page.locator('.agr-root').first().locator('.agr-row[data-row-index="2"]');
  const before = await row.innerText();
  await row.getByRole('button', { name: 'Edit row' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('1');
  await page.keyboard.press('Escape');
  await expect(row).not.toHaveClass(/agr-row-editing/);
  expect(await row.innerText()).toBe(before);
});

test('import: upload sample, add, edit, delete and save rows', async ({ page }) => {
  await page.goto('/#/import');
  await page.getByRole('button', { name: 'Use sample CSV' }).click();
  const grid = page.getByRole('grid', { name: 'Imported data' });
  await expect(grid).toBeVisible();
  const rows = async () => Number(await grid.getAttribute('aria-rowcount'));
  const start = await rows();
  await page.getByTestId('import-edit-menu').click();
  await page.getByTestId('import-manual-save').click();
  await page.getByTestId('import-add-row').click();
  await expect.poll(rows).toBe(start + 1);
  // the new row opens in whole-row edit mode — type into it and press Enter
  await expect(grid.locator('.agr-row-editing input:focus')).toHaveCount(1);
  await page.keyboard.type('New entry');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('import-pending')).toContainText('unsaved');
  await page.getByTestId('import-save').click();
  await expect(page.getByTestId('import-pending')).toContainText('Edits stay highlighted');
  await grid.locator('.agr-row[data-row-index="0"] .agr-row-checkbox').check();
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('import-delete').click();
  await expect.poll(rows).toBe(start);
});

test('governance: four-eyes approval — maker cannot approve, compliance can', async ({ page }) => {
  await page.goto('/#/governance');
  await page.getByTestId('gov-approvals').click();
  const cell = page.getByRole('grid', { name: 'Customer accounts' }).locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="risk"]');
  await cell.dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('91');
  await page.keyboard.press('Enter');
  await page.getByTestId('gov-submit').click();
  await expect(page.getByTestId('gov-request')).toContainText('Waiting for approval');
  await page.getByTestId('gov-approve').click();
  await expect(page.getByTestId('gov-wf-error')).toContainText('Four-eyes');
  await page.getByTestId('gov-role').selectOption('compliance');
  await page.getByTestId('gov-approve').click();
  await expect(page.getByTestId('gov-request')).toHaveCount(0);
  await expect(page.locator('#gov-approvals')).toContainText('approved');
  await expect(cell).toHaveText('91');
});

test('governance: flag a data issue from the right-click menu', async ({ page }) => {
  await page.goto('/#/governance');
  const cell = page.getByRole('grid', { name: 'Customer accounts' }).locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="risk"]');
  await cell.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Flag data issue/ }).click();
  await page.getByTestId('gov-comment-text').fill('Risk score looks stale');
  await page.getByTestId('gov-comment-save').click();
  await expect(cell).toHaveClass(/agr-cell-issue/);
  await expect(page.locator('#gov-notes')).toContainText('Risk score looks stale');
});

test('feedback widget sends and shows on Usage insights; grid usage is tracked without values', async ({ page }) => {
  await page.goto('/#/trades');
  await page.locator('.agr-root').first().locator('.agr-header-cell[data-col-id="desk"] .agr-header-label').click();
  await page.getByTestId('feedback-open').click();
  await page.getByRole('radio', { name: 'Excellent' }).check({ force: true });
  await page.getByTestId('feedback-message').fill('Row editing is great');
  await page.getByTestId('feedback-send').click();
  await expect(page.getByTestId('feedback-sent')).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.goto('/#/insights');
  await expect(page.locator('#ins-feedback')).toContainText('Row editing is great');
  await expect(page.locator('#ins-log')).toContainText('grid.sort');
  await expect(page.locator('#ins-log')).not.toContainText('Row editing is great');
});
