import { test, expect } from '@playwright/test';

// The column filter always opens directly BELOW its header, under the funnel, at any page scroll:
// never above it and never on top of it. While it is open it stays attached under the funnel as the page
// scrolls. No always-visible filter row on the website.
test('filter popup always opens directly below its column header, at any scroll position', async ({ page }) => {
  test.setTimeout(120_000); // opens the popup at a dozen scroll positions
  await page.setViewportSize({ width: 1288, height: 703 });
  await page.goto('/#/trades');
  const header = page.locator('.agr-header-cell[data-col-id="desk"]').first();
  await expect(header).toBeVisible();
  await expect(page.locator('.agr-floating-row')).toHaveCount(0);
  let checked = 0;
  for (let y = 0; y <= 900; y += 75) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    const hb = await header.boundingBox();
    // skip positions where the column header is hidden under the website's sticky top bar (a user can't see its funnel there)
    const top = (await page.locator('.app-header').first().boundingBox())?.height ?? 0;
    if (!hb || hb.y < top || hb.y + hb.height > 703) continue;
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
    // directly below the header, not above it
    expect(pb.y - (hb.y + hb.height), `scroll ${y}: popup must start just under the header`).toBeGreaterThanOrEqual(0);
    expect(pb.y - (hb.y + hb.height), `scroll ${y}: popup must start just under the header`).toBeLessThanOrEqual(8);
    // under the funnel horizontally
    const fb = (await header.locator('.agr-header-filter-btn').boundingBox())!;
    expect(fb.x + fb.width / 2).toBeGreaterThanOrEqual(pb.x);
    expect(fb.x + fb.width / 2).toBeLessThanOrEqual(pb.x + pb.width);
    expect(pb.y).toBeGreaterThanOrEqual(0);
    expect(pb.y + pb.height).toBeLessThanOrEqual(703);
    await page.keyboard.press('Escape');
    checked++;
  }
  expect(checked).toBeGreaterThan(4);
});

test('an open filter popup stays attached under its funnel while the page scrolls, and opens in the same place every time', async ({ page }) => {
  await page.setViewportSize({ width: 1288, height: 703 });
  await page.goto('/#/trades');
  const header = page.locator('.agr-header-cell[data-col-id="desk"]').first();
  await header.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -150));
  const popup = page.locator('.agr-popup').filter({ has: page.locator('.agr-filter-popup') });
  const open = async () => {
    await header.hover();
    await header.locator('.agr-header-filter-btn').click();
    await expect(popup).toBeVisible();
    return (await popup.boundingBox())!;
  };
  const first = await open();
  await page.keyboard.press('Escape');
  const again = await open();
  expect(Math.abs(again.x - first.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(again.y - first.y)).toBeLessThanOrEqual(1);
  for (const dy of [60, -40, 30]) {
    await page.mouse.wheel(0, dy);
    await page.waitForTimeout(150);
    if (!(await popup.isVisible())) break; // header scrolled out of view: closing is fine
    const hb = (await header.boundingBox())!;
    const pb = (await popup.boundingBox())!;
    expect(pb.y - (hb.y + hb.height), `after scrolling ${dy}px the popup must still sit under the header`).toBeGreaterThanOrEqual(0);
    expect(pb.y - (hb.y + hb.height)).toBeLessThanOrEqual(8);
  }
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
    // wait for the tab's grid to be laid out, then hover its first header so the funnel is shown
    // (the header may re-render once while the new tab's columns size themselves, so retry the whole step)
    await expect(async () => {
      const cell = header.locator('.agr-header-cell').filter({ has: page.locator('.agr-header-filter-btn') }).first();
      await cell.scrollIntoViewIfNeeded({ timeout: 2000 });
      await cell.hover({ timeout: 2000 });
      await cell.locator('.agr-header-filter-btn').click({ timeout: 2000 });
      await expect(page.locator('.agr-popup .agr-filter-popup')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await page.keyboard.press('Escape');
  }
});
