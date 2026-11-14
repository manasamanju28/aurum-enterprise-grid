/**
 * Every Features example and every page, in both editions: no uncaught errors, no console errors,
 * and no WCAG 2.2 AA violations inside the example.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const FEATURES = ['ai-commands', 'ai-agent', 'mcp', 'import', 'exports', 'infinite', 'tree', 'ss-tree', 'viewport', 'grouping', 'pivot', 'ss-pivot', 'charts', 'formulas', 'filtering', 'views', 'selection', 'editing', 'fill', 'drag', 'master', 'pinning', 'spanning', 'rtl', 'a11y'];
const PAGES = ['trades', 'dashboard', 'people', 'big-data', 'import', 'governance', 'ai', 'studio', 'tour', 'get-started', 'pricing', 'security', 'features', 'compatibility', 'accessibility', 'gantt', 'themes', 'insights'];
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
  });
}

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
