/**
 * WCAG 2.2 AA automated audit (axe-core) on every page, in every built-in theme mode that changes
 * colours, plus interaction states (filter popup, editors, menus) that only exist after a click.
 * Automated checks cover roughly a third of WCAG — the manual checks we also run are listed in
 * docs/accessibility.md.
 */
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const PAGES = ['trades', 'dashboard', 'people', 'big-data', 'import', 'governance', 'ai', 'studio', 'pricing', 'security', 'features', 'gantt', 'themes', 'insights', 'tour', 'docs', 'accessibility', 'get-started', 'quality'];

async function audit(page: Page, label: string, include?: string) {
  let b = new AxeBuilder({ page }).withTags(TAGS);
  if (include) b = b.include(include);
  const r = await b.analyze();
  const summary = r.violations.map((v) => `${label} :: ${v.id} (${v.impact}) — ${v.help}\n${v.nodes.slice(0, 4).map((n) => `   ${n.target.join(' ')} — ${n.failureSummary?.split('\n')[1] ?? ''}`).join('\n')}`);
  expect(summary, summary.join('\n')).toEqual([]);
}

for (const p of PAGES) {
  test(`WCAG 2.2 AA: ${p} page`, async ({ page }) => {
    await page.goto(`/#/${p}`);
    await page.waitForTimeout(900);
    await audit(page, p);
  });
}

test('WCAG 2.2 AA: every other built-in theme (the pages above use the default, Ivory)', async ({ page }) => {
  test.setTimeout(240_000); // 5 pages × 7 themes = 35 full axe audits
  for (const route of ['trades', 'governance', 'gantt', 'features', 'big-data']) {
    await page.goto(`/#/${route}`);
    for (const t of ['aurum', 'light', 'dark', 'material', 'fluent', 'bootstrap', 'high-contrast']) {
      await page.getByTestId('app-theme').selectOption(t);
      await page.waitForTimeout(250);
      await audit(page, `${route}/${t}`);
    }
  }
  await page.evaluate(() => localStorage.clear()); // don't leave a chosen theme behind for other tests
});

test('WCAG 2.2 AA: open states — filter popup, rich select, form editor, view menu, feedback dialog', async ({ page }) => {
  await page.goto('/#/trades');
  await page.waitForTimeout(800);
  const grid = page.locator('.agr-root').first();
  await grid.locator('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn').click();
  await audit(page, 'filter-popup', '.agr-popup');
  await page.keyboard.press('Escape');
  await grid.locator('.agr-viewport').evaluate((el) => (el.scrollLeft = 4000)); // virtualised columns: scroll them into view
  await page.waitForTimeout(200);
  await grid.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="counterparty"]').dblclick();
  await audit(page, 'rich-select', '.agr-editor-popup');
  await page.keyboard.press('Escape');
  await grid.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="settlement"]').dblclick();
  await audit(page, 'settlement-form', '.agr-editor-popup');
  await page.keyboard.press('Escape');
  await page.getByTestId('view-menu').click();
  // scoped to the menu: an open dropdown covering the page beneath it is expected (the page passes when closed)
  await audit(page, 'view-menu', '[role="menu"]');
  await page.keyboard.press('Escape');
  await page.getByTestId('feedback-open').click();
  await audit(page, 'feedback-dialog', '[role="dialog"]');
});

test('WCAG 2.2 — 2.4.11 focus not obscured & 2.4.7 focus visible on grid cells', async ({ page }) => {
  await page.goto('/#/trades');
  await page.locator('.agr-viewport').first().focus();
  await page.keyboard.press('ArrowDown');
  const cell = page.locator('.agr-cell-focus').first();
  const outline = await cell.evaluate((el) => { const s = getComputedStyle(el); return `${s.outlineStyle} ${s.outlineWidth} ${s.boxShadow}`; });
  expect(outline).not.toBe('none 0px none');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
  const box = (await page.locator('.agr-cell-focus').first().boundingBox())!;
  const header = (await page.locator('.agr-header').first().boundingBox())!;
  const sticky = (await page.locator('.site-header, header').first().boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1); // not under the grid header
  expect(box.y).toBeGreaterThanOrEqual(sticky.y + sticky.height - 1); // not under the site header
});

test('WCAG 2.2 — 2.5.8 target size: interactive grid controls are at least 24×24 CSS px', async ({ page }) => {
  await page.goto('/#/trades');
  await page.waitForTimeout(600);
  const small = await page.locator('.agr-root').first().evaluate((root) => {
    const out: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('button, [role="button"], input[type="checkbox"], a[href]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue; // not rendered
      if (r.width < 24 || r.height < 24) {
        // WCAG 2.5.8 spacing exception: a 24px circle centred on the target must not overlap another target
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const clash = [...root.querySelectorAll<HTMLElement>('button, [role="button"], input[type="checkbox"], a[href]')].some((o) => {
          if (o === el) return false;
          const q = o.getBoundingClientRect();
          const nx = Math.max(q.left, Math.min(cx, q.right));
          const ny = Math.max(q.top, Math.min(cy, q.bottom));
          return Math.hypot(nx - cx, ny - cy) < 12;
        });
        if (clash) out.push(`${el.className || el.tagName} ${Math.round(r.width)}×${Math.round(r.height)} ${el.getAttribute('aria-label') ?? ''}`);
      }
    }
    return [...new Set(out)];
  });
  expect(small).toEqual([]);
});

test('WCAG 1.4.10 reflow: no horizontal page scroll at 320 CSS px (grid scrolls inside itself)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const p of ['trades', 'import', 'governance', 'pricing', 'security']) {
    await page.goto(`/#/${p}`);
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(over, p).toBeLessThanOrEqual(1);
  }
});

test('WCAG 2.3.3 / reduced motion: animations are switched off when the user asks', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/trades');
  await expect(page.locator('.agr-root').first()).toHaveClass(/agr-reduced-motion/);
});

test('WCAG 1.4.12 text spacing: content still fits with increased spacing', async ({ page }) => {
  await page.goto('/#/trades');
  await page.addStyleTag({ content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p { margin-bottom: 2em !important; }' });
  await page.waitForTimeout(300);
  const clipped = await page.locator('button:visible').evaluateAll((els) => els.filter((e) => e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflow === 'hidden').map((e) => e.textContent?.trim()).slice(0, 5));
  expect(clipped).toEqual([]);
});
