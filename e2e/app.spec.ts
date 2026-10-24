import { test, expect, type Page } from '@playwright/test';

const ignorable = (t: string) => t.includes('ERR_TUNNEL_CONNECTION_FAILED') || t.includes('fonts.g');
async function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !ignorable(m.text())) errors.push(m.text()); });
  return errors;
}
const rgb = (s: string) => s.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
function contrast(a: string, b: string) {
  const L = (c: number[]) => { const [r, g, bl] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
  const [x, y] = [L(rgb(a)), L(rgb(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const PAGES = ['trades', 'dashboard', 'people', 'ai', 'themes', 'features', 'gantt', 'license'];

test('every navigation item loads its page without errors', async ({ page }) => {
  const errors = await collectErrors(page);
  await page.goto('/');
  for (const name of ['Trades', 'Dashboard', 'People', 'AI Lab', 'Theme Studio', 'Features', 'Gantt', 'License']) {
    await page.getByRole('navigation', { name: 'Demo pages' }).getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('h1')).toBeVisible();
  }
  expect(errors).toEqual([]);
});

test('theme switching applies a coordinated, legible palette (dark & high-contrast)', async ({ page }) => {
  await page.goto('/#/trades');
  const sel = page.getByTestId('app-theme');
  await expect(page.getByText('Theme:', { exact: true }).first()).toBeVisible();
  for (const theme of ['dark', 'high-contrast', 'light', 'aurum']) {
    await sel.selectOption(theme);
    const header = page.locator('.agr-header-cell').first();
    const cell = page.locator('.agr-row .agr-cell').nth(2);
    const [hfg, hbg] = await header.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
    const [cfg, rowBg] = await cell.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('.agr-row')!).backgroundColor]);
    expect(contrast(hfg, hbg), `${theme} header`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(cfg, rowBg), `${theme} row`).toBeGreaterThanOrEqual(4.5);
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const gridTheme = await page.locator('.agr-root').first().getAttribute('data-agr-theme');
    expect(gridTheme).toBe(theme);
    if (theme === 'dark' || theme === 'high-contrast') expect(rgb(bodyBg).reduce((a, b) => a + b)).toBeLessThan(120);
  }
});

test('Theme Studio: base theme replaces every token and the preview follows', async ({ page }) => {
  await page.goto('/#/themes');
  await page.getByTestId('studio-theme').selectOption('light');
  await page.getByTestId('studio-theme').selectOption('dark');
  const preview = page.getByTestId('studio-preview');
  const header = preview.locator('.agr-header-cell').first();
  const [fg, bg] = await header.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
  expect(rgb(bg).reduce((a, b) => a + b)).toBeLessThan(150); // dark header
  expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5); // not dark-on-dark
  await expect(page.getByRole('button', { name: 'Dark', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // swatches use the same selection path
  await page.getByRole('button', { name: 'High contrast' }).click();
  await expect(page.getByTestId('studio-theme')).toHaveValue('high-contrast');
  await expect(page.getByText('Contrast: all pairs pass AA')).toBeVisible();
  // editing a token updates the live CSS variable
  await page.getByLabel('Accent', { exact: true }).fill('#ff00ff');
  await expect(preview.locator('.agr-root')).toHaveAttribute('style', /--agr-accent: #ff00ff/);
});

test('chart toolbar: inline "Chart:" label and aligned controls that wrap cleanly', async ({ page }) => {
  for (const width of [1440, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/#/trades');
    const bar = page.locator('.chart-toolbar').first();
    await expect(bar).toBeVisible();
    const label = bar.getByText('Chart:', { exact: true });
    const select = bar.getByLabel('Chart:');
    const [lb, sb] = [await label.boundingBox(), await select.boundingBox()];
    expect(Math.abs(lb!.y + lb!.height / 2 - (sb!.y + sb!.height / 2))).toBeLessThan(3); // same line
    expect(sb!.x - (lb!.x + lb!.width)).toBeLessThan(16); // adjacent
    const boxes = await bar.locator('.agc-control').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, h: r.height, left: r.left, right: r.right })));
    for (const b of boxes) expect(b.h).toBe(boxes[0].h);
    // no overlaps within a row
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      if (Math.abs(boxes[i].top - boxes[j].top) < 2) expect(boxes[i].right <= boxes[j].left || boxes[j].right <= boxes[i].left).toBe(true);
    }
    await select.selectOption('line');
    await expect(page.locator('.agc-line')).toHaveCount(1);
  }
});

test('row drag: opaque preview with identifying text, labelled drop target, synced data', async ({ page }) => {
  await page.goto('/#/features?f=drag');
  const grid = page.locator('.agr-root').first();
  const handle = grid.locator('.agr-row[data-row-index="0"] .agr-row-drag-handle');
  const target = grid.locator('.agr-row[data-row-index="3"]');
  const hb = (await handle.boundingBox())!;
  const tb = (await target.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + 20, tb.y + tb.height * 0.75, { steps: 8 });
  const ghost = page.getByTestId('row-drag-ghost');
  await expect(ghost).toBeVisible();
  await expect(ghost).toContainText('Write release notes');
  await expect(ghost).toContainText('Owner');
  const style = await ghost.evaluate((el) => { const cs = getComputedStyle(el); return { opacity: cs.opacity, bg: cs.backgroundColor }; });
  expect(style.opacity).toBe('1');
  expect(style.bg).not.toMatch(/rgba\(.*, 0(\.\d+)?\)$/);
  await expect(page.getByTestId('row-drop-indicator')).toContainText(/Drop before/);
  // source row stays fully opaque (not faded)
  const srcOpacity = await grid.locator('.agr-row-drag-source').evaluate((el) => getComputedStyle(el).opacity);
  expect(srcOpacity).toBe('1');
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect(page.getByTestId('drag-order')).toContainText('I2 → I3 → I4 → I1');
  await expect(grid.locator('.agr-row[data-row-index="3"]')).toContainText('Write release notes');
});

test('row drag: invalid while sorted, cancels cleanly with Escape', async ({ page }) => {
  await page.goto('/#/features?f=drag');
  await page.getByRole('button', { name: /Sort by points/ }).click();
  const grid = page.locator('.agr-root').first();
  const hb = (await grid.locator('.agr-row[data-row-index="0"] .agr-row-drag-handle').boundingBox())!;
  await page.mouse.move(hb.x + 5, hb.y + 5);
  await page.mouse.down();
  await page.mouse.move(hb.x + 30, hb.y + 120, { steps: 6 });
  await expect(page.getByTestId('row-drop-indicator')).toContainText("Can't drop here");
  await expect(page.getByTestId('row-drag-ghost')).toHaveClass(/agr-ghost-invalid/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('row-drag-ghost')).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByTestId('drag-order')).toContainText('I1 → I2 → I3');
});

test('row drag: keyboard reordering', async ({ page }) => {
  await page.goto('/#/features?f=drag');
  const grid = page.locator('.agr-root').first();
  await grid.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="owner"]').click();
  await page.keyboard.press('Alt+Shift+ArrowUp');
  await expect(page.getByTestId('drag-order')).toContainText('I2 → I1 → I3');
});

test('blotter: quick filter, column filter, sorting, selection and editing', async ({ page }) => {
  await page.goto('/#/trades');
  const grid = page.locator('.agr-root').first();
  const status = grid.locator('.agr-status-bar');
  await page.getByLabel('Search:').fill('EURUSD');
  await expect(status).toContainText('Filtered:');
  await page.getByLabel('Search:').fill('');
  await page.getByRole('button', { name: 'Losing trades' }).click();
  await expect(page.locator('.ask-result')).toContainText('P&L below 0');
  await grid.locator('.agr-viewport').evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  const firstPnl = await grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="pnl"]').textContent();
  expect(firstPnl!.trim().startsWith('-')).toBe(true);
  await grid.locator('.agr-header-cell[data-col-id="quantity"]').click();
  await expect(grid.locator('.agr-header-cell[data-col-id="quantity"]')).toHaveAttribute('aria-sort', 'ascending');
  // checkbox selection updates toolbar actions
  await grid.locator('.agr-row[data-row-index="0"] .agr-row-checkbox').check();
  await expect(page.getByText('1 selected')).toBeVisible();
  // edit with validation
  const cell = grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="price"]');
  await cell.dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('-1');
  await page.keyboard.press('Enter');
  await expect(grid.locator('.agr-cell-error')).toHaveText('Price must be positive');
  await page.keyboard.press('Escape');
  await cell.dblclick();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('123.45');
  await page.keyboard.press('Enter');
  await expect(cell).toHaveText('123.45');
  await expect(page.getByRole('button', { name: 'Undo edit' })).toBeEnabled();
});

test('chart click filters the grid and live stream reports status', async ({ page }) => {
  await page.goto('/#/trades');
  const bars = page.locator('.chart-host, .panel').locator('.agc-mark');
  await bars.first().click();
  await expect(page.locator('.agr-header-cell[data-col-id="desk"]')).toHaveClass(/agr-header-filtered/);
  await page.getByTestId('stream-toggle').click();
  await expect(page.getByText(/Live · \d+ updates\/s/)).toBeVisible();
  await page.getByTestId('stream-toggle').click();
  await expect(page.getByText('Stream paused')).toBeVisible();
});

test('dashboard: cross-filter chips, clear all, and layout editing', async ({ page }) => {
  await page.goto('/#/dashboard');
  const deskChart = page.locator('.widget', { hasText: 'P&L by desk' });
  await deskChart.locator('.agc-mark').first().click();
  const chip = page.locator('.chip-active');
  await expect(chip).toHaveCount(1);
  const tradesKpi = page.locator('.widget', { hasText: 'Trades' }).first();
  await expect(tradesKpi.locator('.kpi-value')).not.toHaveText('6,000');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(chip).toHaveCount(0);
  await page.getByTestId('edit-layout').click();
  const handle = page.getByRole('button', { name: /^Move Total P&L/ });
  const before = await page.locator('.widget').first().boundingBox();
  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  const after = await page.locator('.widget').first().boundingBox();
  expect(after!.y).toBeGreaterThan(before!.y);
  await page.getByRole('combobox', { name: 'Add widget:' }).selectOption('text');
  await expect(page.locator('.widget')).toHaveCount(12);
});

test('dashboard save and restore', async ({ page }) => {
  await page.goto('/#/dashboard');
  await page.locator('.widget', { hasText: 'Notional by region' }).locator('.agc-mark').first().dispatchEvent('click'); // slice centroid can fall in the donut hole
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(page.locator('.chip-active')).toHaveCount(0);
  await page.getByRole('button', { name: 'Restore saved' }).click();
  await expect(page.locator('.chip-active')).toHaveCount(1);
});

test('AI lab: offline answers, data-quality issues and unconfigured provider state', async ({ page }) => {
  await page.goto('/#/ai');
  await page.getByLabel('Question:').fill('which desk made the most money?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.locator('.ask-result')).toContainText('has the highest');
  await page.getByLabel('Dataset:').selectOption('dirty');
  await expect(page.getByText(/duplicate tradeId/)).toBeVisible();
  await page.getByRole('button', { name: 'External LLM' }).click();
  await expect(page.getByText('No provider is configured, so questions are answered offline.')).toBeVisible();
  await page.getByLabel('Endpoint:').fill('http://insecure.example.com/v1');
  await page.getByLabel('Model:').fill('m');
  await page.getByRole('button', { name: 'Use this provider' }).click();
  await expect(page.getByRole('alert')).toContainText('https');
  await page.getByLabel('Question:').fill('what is the meaning of life');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.locator('.ask-result.is-error')).toBeVisible();
});

test('features: pivot, infinite scrolling error state, master/detail', async ({ page }) => {
  await page.goto('/#/features?f=pivot');
  await expect(page.locator('.agr-header-cell', { hasText: 'APAC' })).toBeVisible();
  await page.goto('/#/features?f=infinite');
  await page.getByRole('button', { name: 'Simulate server errors' }).click();
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.locator('.agr-overlay')).toContainText('Server returned 503');
  await page.getByRole('button', { name: 'Simulate server errors' }).click();
  await page.locator('.agr-overlay').getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.agr-row[data-row-index="0"]')).toContainText('T1');
  await page.goto('/#/features?f=master');
  await page.locator('.agr-group-toggle').first().click();
  await expect(page.locator('.agr-row-detail .agr-root')).toBeVisible();
});

test('gantt: keyboard moves a bar and dependants reschedule', async ({ page }) => {
  await page.goto('/#/gantt');
  const bar = page.locator('.agg-bar[data-task-id="B1"]');
  await bar.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('status').filter({ hasText: /rescheduled/ }).first()).toBeVisible();
});

test('keyboard navigation and ARIA on the grid', async ({ page }) => {
  await page.goto('/#/features?f=a11y');
  const vp = page.locator('.agr-viewport').first();
  await vp.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(vp).toHaveAttribute('aria-activedescendant', /-r1-desk/);
  await expect(vp).toHaveAttribute('aria-rowcount', '101');
  await page.keyboard.press(' ');
  await expect(page.locator('.agr-row[data-row-index="1"]')).toHaveAttribute('aria-selected', 'true');
});

test('narrow layout has no horizontal page overflow @mobile', async ({ page }) => {
  for (const p of PAGES) {
    await page.goto(`/#/${p}`);
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, p).toBeLessThanOrEqual(1);
  }
});
