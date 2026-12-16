import { test, expect } from '@playwright/test';

test('footer Privacy link opens the privacy notice with contact, data table and ICO complaint route @mobile', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('footer-privacy').click();
  await expect(page).toHaveURL(/#\/privacy$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Privacy' })).toBeVisible();
  await expect(page.getByTestId('privacy-table').locator('tbody tr')).toHaveCount(4);
  await expect(page.locator('#who a[href^="mailto:"]')).toHaveAttribute('href', /^mailto:.+@.+/);
  await expect(page.getByRole('link', { name: 'ico.org.uk' })).toHaveAttribute('href', 'https://ico.org.uk/make-a-complaint/');
  // the page fits a phone without sideways scrolling of the page itself
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test('the website sends no request to Google Fonts or any other font host; its own fonts load', async ({ page }) => {
  const thirdParty: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== 'localhost' && u.protocol.startsWith('http')) thirdParty.push(u.hostname);
  });
  for (const r of ['trades', 'sponsor', 'privacy', 'security']) {
    await page.goto(`/#/${r}`);
    await expect(page.locator('h1')).toBeVisible();
  }
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('600 16px "Hanken Grotesk"'))).toBe(true);
  expect(await page.evaluate(() => document.fonts.check('600 16px Cinzel'))).toBe(true);
  expect(thirdParty.filter((h) => /font/.test(h))).toEqual([]);
});
