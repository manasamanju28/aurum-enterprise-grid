/**
 * Every Features example and every page, in both editions: no uncaught errors, no console errors,
 * and no WCAG 2.2 AA violations inside the example.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const FEATURES = ['ai-commands', 'ai-agent', 'mcp', 'import', 'exports', 'infinite', 'tree', 'ss-tree', 'viewport', 'grouping', 'pivot', 'ss-pivot', 'charts', 'formulas', 'filtering', 'views', 'selection', 'editing', 'fill', 'drag', 'master', 'pinning', 'spanning', 'rtl', 'a11y', 'group-totals', 'explain', 'compare', 'smart-data', 'layout', 'find-notes', 'components', 'languages', 'datasource'];
const PAGES = ['trades', 'dashboard', 'people', 'big-data', 'import', 'governance', 'ai', 'studio', 'tour', 'get-started', 'pricing', 'security', 'features', 'docs', 'accessibility', 'gantt', 'themes', 'insights'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    // the demo runs offline; ignore failed network fetches of optional remote assets
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  return errors;
}

for (const id of FEATURES) {
  test(`feature example "${id}" runs cleanly and passes axe`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`/#/features?f=${id}`);
    await expect(page.locator('#feature-panel')).toBeVisible();
    await page.waitForTimeout(1200);
    const r = await new AxeBuilder({ page }).withTags(TAGS).include('#feature-panel').analyze();
    const v = r.violations.map((x) => `${x.id}: ${x.help} → ${x.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
    expect(v, v.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
    // nothing in the example may spill out of its panel (a grid wider than the page breaks phones)
    const overflow = await page.evaluate(() => {
      const panel = document.querySelector('#feature-panel')!.getBoundingClientRect();
      return [...document.querySelectorAll('#feature-panel .agr-root')].map((el) => el.getBoundingClientRect()).filter((r) => r.right > panel.right + 1).length;
    });
    expect(overflow, 'grids wider than their panel').toBe(0);
  });
}

test('Community edition: Enterprise-only buttons are hidden instead of failing', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?edition=community#/trades');
  await page.getByTestId('export-menu').click();
  await expect(page.getByRole('menuitem', { name: /CSV/ })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Excel/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto('/?edition=community#/features?f=filtering');
  // filters open from the header's funnel icon; no always-visible filter row
  await expect(page.locator('#feature .agr-floating-row')).toHaveCount(0);
  const desk = page.locator('#feature .agr-header-cell[data-col-id="desk"]');
  await desk.hover();
  await desk.locator('.agr-header-filter-btn').click();
  const popup = page.locator('.agr-filter-popup');
  await popup.getByRole('checkbox', { name: /Select all/ }).uncheck();
  await popup.getByRole('checkbox', { name: 'FX', exact: true }).check();
  await expect(page.locator('#feature [role="status"]').first()).not.toContainText('5,000 of');
  expect(errors, errors.join('\n')).toEqual([]);
});

for (const edition of ['enterprise', 'community']) {
  test(`every page loads without errors (${edition})`, async ({ page }) => {
    test.setTimeout(120_000);
    const errors = watchErrors(page);
    for (const p of PAGES) {
      await page.goto(edition === 'community' ? `/?edition=community#/${p}` : `/#/${p}`);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForTimeout(500);
      expect(errors.map((e) => `${p}: ${e}`), errors.join('\n')).toEqual([]);
    }
  });
}

test('every feature clip is served next to its guide', async ({ page }) => {
  for (const id of ['fill', 'rtl', 'ss-tree', 'filtering']) {
    await page.goto(`/#/features?f=${id}`);
    const clip = page.getByTestId('feature-clip');
    await expect(clip).toHaveAttribute('preload', 'none');
    const src = await clip.getAttribute('src');
    const res = await page.request.get(src!, { headers: { Range: 'bytes=0-511' } });
    expect([200, 206], src!).toContain(res.status());
    expect(res.headers()['content-type']).toMatch(/video\/mp4/);
    const poster = await page.request.get((await clip.getAttribute('poster'))!);
    expect(poster.status()).toBe(200);
  }
});
