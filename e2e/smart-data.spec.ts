import { test, expect } from '@playwright/test';

test('colour rules, column insights and data check work from the menus', async ({ page }) => {
  await page.goto('/#/features?f=smart-data');
  const grid = page.locator('#feature');
  // rules from the example: data bars on Quantity, icons on P&L
  await expect(grid.locator('.agr-cell.agr-cf-bar').first()).toBeVisible();
  await expect(grid.locator('.agr-cell.agr-cf-icon').first()).toBeVisible();

  // column insights on Desk, then filter by clicking a value
  await grid.locator('.agr-header-cell[data-col-id="desk"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Column insights' }).click();
  const insights = page.locator('.agr-ci-panel');
  await expect(insights).toContainText('Column insights: Desk');
  await insights.locator('.agr-ci-top button').first().click();
  await expect(grid.locator('.agr-status-bar')).toContainText(/Filtered:\s*27/);
  await page.keyboard.press('Escape');

  // add a colour rule from the panel
  await grid.locator('.agr-header-cell[data-col-id="quantity"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Colour rules…' }).click();
  const rules = page.locator('.agr-cf-panel');
  await rules.getByLabel('Rule', { exact: true }).selectOption('greaterThan');
  await rules.getByRole('textbox', { name: 'Value' }).fill('90000');
  await rules.getByRole('button', { name: 'Add rule' }).click();
  await expect(rules.locator('.agr-cf-list li')).toContainText(['Data bars', 'Greater than 90000']);
  await page.keyboard.press('Escape');
  await expect(rules).toHaveCount(0);

  // data check from the right-click menu
  await grid.locator('.agr-cell').nth(3).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Check data' }).click();
  await expect(page.locator('.agr-dq-panel')).toContainText('problems found');
  await expect(grid.locator('.agr-status-bar')).toContainText(/Data check:\s*\d+ problems/);
});
