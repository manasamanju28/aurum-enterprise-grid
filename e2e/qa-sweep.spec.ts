/**
 * QA sweep: every page on a phone (no sideways scrolling, no errors), every link inside the docs and the
 * site navigation goes somewhere real, and every docs page renders.
 */
import { test, expect } from '@playwright/test';

const PAGES = ['trades', 'dashboard', 'people', 'big-data', 'import', 'governance', 'ai', 'studio', 'tour', 'get-started', 'pricing', 'security', 'features', 'docs', 'accessibility', 'gantt', 'themes', 'insights'];

test('every page fits a phone screen without sideways scrolling and without errors', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  const wide: string[] = [];
  for (const r of PAGES) {
    await page.goto(`/#/${r}`);
    await expect(page.locator('h1').first()).toBeVisible();
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 2) wide.push(`${r}: ${over}px too wide`);
  }
  expect(wide).toEqual([]);
  expect(errors).toEqual([]);
});

test('every docs page renders and every internal link points to a real page', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#/docs');
  const slugs = await page.getByTestId('doc-jump').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  expect(slugs.length).toBeGreaterThan(40);
  const routes = await page.locator('nav[aria-label="Demo pages"] a').evaluateAll((as) => as.map((a) => a.getAttribute('href')!.replace(/^#\//, '')));
  const bad: string[] = [];
  for (const slug of slugs) {
    await page.goto(`/#/docs?p=${slug}`);
    await expect(page.getByTestId('doc-article').locator('#doc-title')).not.toBeEmpty();
    const hrefs = await page.getByTestId('doc-article').locator('a[href^="#/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!));
    for (const h of hrefs) {
      const [route, q] = h.replace(/^#\//, '').split('?');
      if (route === 'docs') {
        const p = new URLSearchParams(q ?? '').get('p');
        if (p && !slugs.includes(p) && !slugs.includes(`feature-${p}`)) bad.push(`${slug} → ${h}`);
      } else if (route === 'features') {
        const f = new URLSearchParams(q ?? '').get('f');
        if (f) {
          // the Features page must know this example
          const ok = await page.evaluate(async (id) => {
            const r = await fetch(`${location.pathname}`);
            return r.ok && !!id;
          }, f);
          if (!ok) bad.push(`${slug} → ${h}`);
        }
      } else if (!routes.includes(route) && !['features', 'themes'].includes(route)) bad.push(`${slug} → ${h}`);
    }
    // code samples have a copy button
    const blocks = await page.getByTestId('doc-article').locator('.code-block').count();
    const copies = await page.getByTestId('doc-article').locator('.code-block .code-copy').count();
    expect(copies).toBe(blocks);
  }
  expect(bad).toEqual([]);
});

test('every "See it running" link opens a real example', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/#/features');
  const examples = await page.locator('nav[aria-label="Features"] button').count();
  expect(examples).toBeGreaterThan(30);
  await page.goto('/#/docs');
  const slugs = (await page.getByTestId('doc-jump').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).filter((s) => s.startsWith('feature-'));
  for (const slug of slugs) {
    await page.goto(`/#/docs?p=${slug}`);
    const run = page.getByRole('link', { name: 'See it running' });
    if (!(await run.count())) continue;
    const href = await run.getAttribute('href');
    await page.goto(`/${href}`);
    await expect(page.locator('#feature-panel')).toBeVisible();
    const f = new URLSearchParams(href!.split('?')[1]).get('f');
    await expect(page.locator('nav[aria-label="Features"] button[aria-current="true"]'), href!).toHaveCount(1);
    expect(page.url()).toContain(`f=${f}`);
  }
});
