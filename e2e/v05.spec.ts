import { test, expect } from '@playwright/test';

test('trades: settlement instructions form editor validates the BIC and saves the object', async ({ page }) => {
  await page.goto('/#/trades');
  const grid = page.locator('.agr-root').first();
  await grid.locator('.agr-viewport').evaluate((el) => (el.scrollLeft = 4000));
  const cell = grid.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="settlement"]');
  await cell.dblclick();
  const form = page.locator('.agr-editor-popup .si-form');
  await expect(form).toBeVisible();
  await expect(form.locator('input').first()).toBeFocused();
  const bic = form.getByRole('textbox', { name: 'BIC / SWIFT' });
  await bic.fill('bad');
  await expect(form.getByRole('alert')).toContainText('BIC must be 8 or 11 characters');
  await expect(form.getByRole('button', { name: 'Save' })).toBeDisabled();
  await bic.fill('dtstgb2l');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.agr-editor-popup')).toHaveCount(0);
  await expect(cell).toContainText('DTSTGB2L');
  await page.getByRole('button', { name: 'Undo edit' }).click();
  await expect(cell).not.toContainText('DTSTGB2L');
});

test('trades: counterparty rich select — type to search, Enter to choose', async ({ page }) => {
  await page.goto('/#/trades');
  const grid = page.locator('.agr-root').first();
  await grid.locator('.agr-viewport').evaluate((el) => (el.scrollLeft = 4000));
  const cell = grid.locator('.agr-row[data-row-index="2"] .agr-cell[data-col-id="counterparty"]');
  await cell.dblclick();
  const combo = page.getByRole('combobox', { name: /Edit Counterparty/ });
  await expect(combo).toBeFocused();
  await combo.pressSequentially('nom');
  await expect(page.locator('.agr-editor-popup').getByRole('option')).toHaveText(['Nomura']);
  await combo.press('Enter');
  await expect(cell).toHaveText('Nomura');
});

test('governance: card numbers masked to BIN + last 4; auditor cannot copy; watermark on request', async ({ page }) => {
  await page.goto('/#/governance');
  const g = page.getByRole('grid', { name: 'Customer accounts' });
  const card = g.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="card"]');
  await expect(card).toHaveText(/^4000 00•• •••• \d{4}$/);
  await page.getByTestId('gov-role').selectOption('auditor');
  await g.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="balance"]').click();
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.locator('.toast').last()).toContainText('not allowed to copy');
  await expect(page.locator('.agr-screen-watermark')).toHaveCount(0); // off unless switched on
  await page.getByTestId('gov-controls').click();
  await page.getByTestId('gov-watermark').click();
  await expect(page.locator('.agr-screen-watermark span').first()).toContainText('a.auditor');
});

test('AI Studio: prompt starter builds a widget through visible tool calls; page filters; calculated fields', async ({ page }) => {
  await page.goto('/#/studio');
  await page.evaluate(() => localStorage.removeItem('aurum-demo.studio.v2'));
  await page.reload();
  const widgets = page.locator('[data-testid="board"] .widget');
  const before = await widgets.count();
  await page.getByRole('button', { name: 'Donut of P&L by region' }).click();
  await expect(page.getByTestId('studio-msg-tool').last()).toContainText('add_widget');
  await expect(page.getByTestId('studio-msg-assistant').last()).toContainText('Added the widget');
  await expect(widgets).toHaveCount(before + 1);
  await page.getByTestId('studio-input').fill('Filter this page to Tier 1');
  await page.getByTestId('studio-send').click();
  await expect(page.getByTestId('studio-filter-chip')).toContainText('Tier 1');
  await page.getByRole('button', { name: /Remove filter/ }).click();
  await expect(page.getByTestId('studio-filter-chip')).toHaveCount(0);
  await page.getByTestId('calc-name').fill('limitUsage');
  await page.getByTestId('calc-formula').fill('ROUND(notional / [counterparties.limit] * 100, 4)');
  await page.getByTestId('calc-add').click();
  await expect(page.getByTestId('calc-list')).toContainText('limitUsage');
  await page.getByTestId('calc-name').fill('broken');
  await page.getByTestId('calc-formula').fill('notional * nonsense');
  await page.getByTestId('calc-add').click();
  await expect(page.getByTestId('calc-error')).toContainText('Unknown field: nonsense');
});
