import { test, expect } from '@playwright/test';

test('grid filter: no filter row; funnel opens search + select all + checkboxes', async ({ page }) => {
  await page.goto('/#/trades');
  const grid = page.locator('.agr-root').first();
  await expect(grid.locator('.agr-floating-row')).toHaveCount(0);
  await grid.locator('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn').click();
  const pop = page.getByRole('dialog', { name: 'Filter Desk' }).or(page.locator('.agr-filter-popup'));
  await expect(pop.getByRole('searchbox', { name: /Search Desk values/ })).toBeFocused();
  await pop.getByRole('checkbox', { name: 'Select all' }).uncheck();
  await pop.getByRole('searchbox').fill('cred');
  await pop.getByRole('searchbox').press('Enter');
  await expect(grid.locator('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn')).toHaveClass(/is-active/);
  await expect(grid.locator('.agr-status-bar')).toContainText('Filtered:');
  await pop.getByRole('button', { name: 'Clear' }).click();
  await pop.getByRole('button', { name: 'Done' }).click();
  await expect(grid.locator('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn')).not.toHaveClass(/is-active/);
});

test('governance: PII masked for analysts, revealed for compliance; audited edits verify', async ({ page }) => {
  await page.goto('/#/governance');
  const grid = page.getByRole('grid', { name: 'Customer accounts' });
  const iban = grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="iban"]');
  await expect(iban).toHaveText(/^•••• \d{4}$/);
  await page.getByTestId('gov-role').selectOption('compliance');
  await expect(iban).toHaveText(/^[A-Z]{2}\d{20}$/);
  await page.getByTestId('gov-role').selectOption('viewer');
  await expect(iban).toHaveText(/^•••• /);
  const bal = grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="risk"]');
  await bal.dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('77');
  await page.keyboard.press('Enter');
  await expect(page.locator('.audit-table tbody tr')).toHaveCount(1);
  await expect(page.locator('.audit-table')).toContainText('j.smith');
  await page.getByTestId('gov-verify').click();
  await expect(page.getByTestId('gov-verified')).toContainText('Intact');
  await page.getByTestId('gov-anomalies').click();
  await expect(page.locator('.anomaly-item').first()).toBeVisible();
  await expect(grid.locator('.agr-cell-anomaly').first()).toBeAttached();
  await page.getByTestId('gov-snapshot').click();
  await page.getByTestId('gov-simulate').click();
  await expect(page.locator('.gov-banner')).toContainText(/[1-9]\d* changed cells/);
});

test('pricing: buy flow and contact form validation', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((url?: string | URL) => { (window as unknown as { __opened: string[] }).__opened.push(String(url)); return null; }) as typeof window.open;
  });
  await page.goto('/#/license'); // old links still work
  await expect(page.locator('h1')).toHaveText('Pricing');
  await page.getByTestId('dev-count').fill('12');
  await expect(page.locator('.plan-total')).toContainText('$2,400'); // 12 × $200
  await expect(page.getByTestId('buy-now')).toHaveText(/Buy now/);
  await page.getByTestId('buy-now').click();
  // Buy now opens the live Stripe payment link in a new tab
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened).toEqual(['https://buy.stripe.com/4gMbJ0gUTbFT5l2a7ffbq00']);
  await page.getByTestId('contact-sales').click();
  await expect(page.getByTestId('contact-topic')).toHaveValue('enterprise');
  const form = page.getByRole('form', { name: 'Contact us' });
  await expect(form.getByLabel('Message')).toHaveValue(/volume pricing/);
  // contact email is configured: the form is live and validates before sending
  const send = form.getByRole('button', { name: /Send message/ });
  await expect(send).toBeEnabled();
  await send.click();
  await expect(form.getByRole('alert')).toContainText('Please enter your name.');
  await expect(page.getByTestId('footer-email')).toHaveAttribute('href', 'mailto:manasaneelavar@gmail.com');
});

test('security page explains controls', async ({ page }) => {
  await page.goto('/#/security');
  await expect(page.getByRole('heading', { name: 'Threats and controls' })).toBeVisible();
  await expect(page.locator('.control-table')).toContainText('Prototype pollution');
});
