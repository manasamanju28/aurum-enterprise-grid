import { test, expect, type Page } from '@playwright/test';

const fresh = async (page: Page, route: string) => {
  await page.goto('/#/sponsor');
  await page.evaluate(() => localStorage.clear());
  await page.goto(route);
  await page.reload();
};

test('first visit uses the light theme; a chosen theme is remembered; "Reset demo settings" forgets it', async ({ page }) => {
  await fresh(page, '/#/trades');
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
  const themeSelect = page.locator('header select').first();
  await expect(themeSelect).toHaveValue('ivory');
  await themeSelect.selectOption('aurum');
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'dark');
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('reset-prefs').click();
  await expect(page.locator('html')).toHaveAttribute('data-scheme', 'light');
});

test('grids remember their layout (sorting) across visits', async ({ page }) => {
  await fresh(page, '/#/trades');
  const grid = page.getByRole('grid', { name: 'Trades' });
  const pnlHeader = grid.locator('.agr-header-cell[data-col-id="pnl"]');
  await pnlHeader.locator('.agr-header-label, .agr-header-text').first().click();
  await expect(pnlHeader).toHaveAttribute('aria-sort', /ascending|descending/);
  const sorted = await pnlHeader.getAttribute('aria-sort');
  await page.waitForTimeout(600); // layouts are saved shortly after the last change
  await page.reload();
  await expect(page.getByRole('grid', { name: 'Trades' }).locator('.agr-header-cell[data-col-id="pnl"]')).toHaveAttribute('aria-sort', sorted!);
});

test('integrated charts: ticks survive cell clicks; right-click → Chart N selected rows → Donut opens the chart', async ({ page }) => {
  await fresh(page, '/#/features?f=charts');
  const grid = page.getByRole('grid', { name: 'Trades to chart' });
  const selected = () => grid.locator('.agr-row[aria-selected="true"]').count();
  // the example ticks a few rows when it starts: wait for that before counting
  await expect.poll(selected).toBeGreaterThan(0);
  const start = await selected();
  for (const i of [10, 11, 12]) await grid.locator(`.agr-row[data-row-index="${i}"] .agr-row-checkbox`).click();
  await expect.poll(selected).toBe(start + 3);
  await grid.locator('.agr-row[data-row-index="11"] .agr-cell[data-col-id="desk"]').click();
  await expect.poll(selected).toBe(start + 3); // the reported bug: this click used to clear the ticks
  await grid.locator('.agr-row[data-row-index="11"] .agr-cell[data-col-id="desk"]').click({ button: 'right' });
  const chartItem = page.getByRole('menuitem', { name: new RegExp(`Chart ${start + 3} selected rows`) });
  await expect(chartItem).toBeVisible();
  await chartItem.hover();
  await page.getByRole('menuitem', { name: 'Pie' }).hover();
  await page.getByRole('menuitem', { name: 'Donut' }).click();
  await expect(page.locator('.agc-ic-window, [aria-label="Chart settings"]').first()).toBeVisible();
});

test('features: example grids stay inside their panel and virtualise their rows', async ({ page }) => {
  for (const id of ['charts', 'tree', 'grouping', 'master']) {
    await page.goto(`/#/features?f=${id}`);
    const panel = page.locator('#feature');
    const grid = panel.locator('.agr-root').first();
    await expect(grid).toBeVisible();
    const [p, g] = [await panel.boundingBox(), await grid.boundingBox()];
    expect(g!.y + g!.height, id).toBeLessThanOrEqual(p!.y + p!.height + 1);
    expect(g!.width, id).toBeLessThanOrEqual(p!.width);
    expect(await grid.locator('.agr-row').count(), id).toBeLessThan(120);
  }
});

test('the Feedback tab never covers the navigation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/#/features?f=master');
  const tab = await page.getByTestId('feedback-open').boundingBox();
  for (const link of await page.locator('.feature-nav button').all()) {
    const b = await link.boundingBox();
    if (!b) continue;
    const overlap = b.x < tab!.x + tab!.width && tab!.x < b.x + b.width && b.y < tab!.y + tab!.height && tab!.y < b.y + b.height;
    expect(overlap, await link.innerText()).toBe(false);
  }
});

test('MCP guide: the real server answers sample requests and refuses unknown fields', async ({ page }) => {
  await page.goto('/#/features?f=mcp');
  await expect(page.getByRole('heading', { name: /MCP server: let AI assistants query your data/ })).toBeVisible();
  await expect(page.getByLabel('MCP client configuration').getByText('"mcpServers"')).toBeVisible();
  await page.getByRole('button', { name: 'Total P&L by desk' }).click();
  await expect(page.getByTestId('mcp-reply')).toContainText('total_pnl');
  await page.getByRole('button', { name: "A field that doesn't exist" }).click();
  await expect(page.getByRole('alert')).toContainText('refused');
  await expect(page.getByTestId('mcp-reply')).toContainText('salary');
});

test('AI how-to: plain-English commands change the grid and say what they did', async ({ page }) => {
  await page.goto('/#/features?f=ai-commands');
  await page.getByRole('button', { name: 'Only FX and Rates' }).click();
  await expect(page.locator('.playground-log')).toContainText('desk is FX or Rates');
});

test('framework tabs include Angular, and the choice is remembered', async ({ page }) => {
  await fresh(page, '/#/features?f=charts&tab=code');
  await page.getByTestId('fw-angular').click();
  await expect(page.getByText('<aurum-grid-angular', { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('fw-angular')).toHaveAttribute('aria-selected', 'true');
});

test('nothing on the site asks for money: no prices, trial or Buy button', async ({ page }) => {
  for (const route of ['/#/sponsor', '/#/get-started', '/#/docs?p=licence', '/#/trades']) {
    await page.goto(route);
    await expect(page.locator('h1').first()).toBeVisible();
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/\$\s?\d|per developer|30-day|free trial|Buy now|licence needed/i);
  }
  await expect(page.locator('footer')).toContainText('MIT');
});
