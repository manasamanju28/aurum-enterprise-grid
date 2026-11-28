import { test, expect } from '@playwright/test';

// The column filter opens from the header's funnel, below (or, when there is no room, above) the whole
// header row, never on top of it, at any page scroll. No always-visible filter row on the website.
test('filter popup never covers its column header, at any scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 1288, height: 703 });
  await page.goto('/#/trades');
  const header = page.locator('.agr-header-cell[data-col-id="desk"]').first();
  await expect(header).toBeVisible();
  await expect(page.locator('.agr-floating-row')).toHaveCount(0);
  let checked = 0;
  for (let y = 0; y <= 900; y += 75) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    const hb = await header.boundingBox();
    if (!hb || hb.y < 0 || hb.y + hb.height > 703) continue;
    await header.hover();
    await header.locator('.agr-header-filter-btn').click();
    const popup = page.locator('.agr-popup').filter({ has: page.locator('.agr-filter-popup') });
    await expect(popup).toBeVisible();
    // measure the header again now: clicking may have scrolled the page (e.g. when the sticky site header covered it)
    const hb2 = (await header.boundingBox())!;
    hb.y = hb2.y;
    hb.height = hb2.height;
    const pb = (await popup.boundingBox())!;
    const overlaps = pb.y < hb.y + hb.height - 1 && pb.y + pb.height > hb.y + 1;
    expect(overlaps, `scroll ${y}: popup ${Math.round(pb.y)}-${Math.round(pb.y + pb.height)}, header ${Math.round(hb.y)}-${Math.round(hb.y + hb.height)}`).toBe(false);
    expect(pb.y).toBeGreaterThanOrEqual(0);
    expect(pb.y + pb.height).toBeLessThanOrEqual(703);
    await page.keyboard.press('Escape');
    checked++;
  }
  expect(checked).toBeGreaterThan(4);
});

test('charts recolour when the theme changes', async ({ page }) => {
  await page.goto('/#/dashboard');
  const chart = page.locator('.agc-root').first();
  await expect(chart).toBeVisible();
  const first = () => chart.evaluate((el) => getComputedStyle(el).getPropertyValue('--agc-1').trim());
  const select = page.locator('header select').first();
  const options = await select.locator('option').allTextContents();
  await select.selectOption({ label: options.find((o) => o.startsWith('Ivory'))! });
  const ivory = await first();
  await select.selectOption({ label: options.find((o) => o.startsWith('Dark'))! });
  await expect.poll(first).not.toBe(ivory);
});

test('every dashboard table can be filtered from its header funnels', async ({ page }) => {
  for (const [route, tab] of [['dashboard', /Explore data/], ['people', /Organisation/]] as const) {
    await page.goto(`/#/${route}`);
    await page.getByRole('tab', { name: tab }).click();
    const header = page.locator('.agr-header').filter({ has: page.locator('.agr-header-cell') }).first();
    await expect(header).toBeVisible();
    const funnels = header.locator('.agr-header-filter-btn');
    expect(await funnels.count()).toBeGreaterThan(3);
    await funnels.first().click({ force: true });
    await expect(page.locator('.agr-popup .agr-filter-popup')).toBeVisible();
    await page.keyboard.press('Escape');
  }
});
