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

const PAGES = ['trades', 'dashboard', 'people', 'import', 'ai', 'studio', 'tour', 'governance', 'themes', 'features', 'gantt', 'insights', 'pricing', 'security'];
/** Grid display options live in the Trades "View" menu. */
const viewOption = async (page: Page, testId: string) => { await page.getByTestId('view-menu').click(); await page.getByTestId(testId).click(); };

test('every navigation item loads its page without errors', async ({ page }) => {
  const errors = await collectErrors(page);
  await page.setViewportSize({ width: 1288, height: 800 });
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  // one header row; every page is reachable from it: Docs and Pricing directly, the rest from a labelled panel
  const header = await page.locator('.app-header').boundingBox();
  expect(header!.height).toBeLessThan(70);
  const MENUS: Record<string, string[]> = {
    Product: ['All features', 'Product tour', 'Get started', 'Themes', 'Usage insights'],
    'Live demos': ['Trades', 'Finance', 'People', 'Big data', 'Gantt', 'Import', 'AI Lab', 'AI Studio'],
    Trust: ['Governance', 'Security', 'Quality & speed', 'Accessibility'],
  };
  for (const name of ['Docs', 'Pricing']) {
    await nav.getByRole('link', { name, exact: true }).click();
    await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('h1')).toBeVisible();
  }
  for (const [menu, pages] of Object.entries(MENUS)) {
    for (const name of pages) {
      const button = nav.getByRole('button', { name: new RegExp(`^${menu}`) });
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      const link = nav.getByRole('group', { name: menu }).getByRole('link', { name: new RegExp(`^${name.replace(/[&]/g, '\\$&')}`) });
      await link.click();
      await expect(page.locator('h1')).toBeVisible();
      await expect(button).toHaveAttribute('aria-expanded', 'false');
      await expect(button).toHaveClass(/is-here/);
    }
  }
  // Escape closes a panel and returns focus to its button
  const product = nav.getByRole('button', { name: /^Product/ });
  await product.click();
  await page.keyboard.press('Escape');
  await expect(product).toHaveAttribute('aria-expanded', 'false');
  await expect(product).toBeFocused();
  expect(errors).toEqual([]);
});

test('theme switching applies a coordinated, legible palette (dark & high-contrast)', async ({ page }) => {
  await page.goto('/#/trades');
  const sel = page.getByTestId('app-theme');
  // The "Theme:" text is visually hidden below 1480 px to make room for the navigation; the select keeps its name.
  await expect(page.getByRole('combobox', { name: 'Theme:' })).toBeVisible();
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

test('Theme builder: base theme replaces every token and the preview follows', async ({ page }) => {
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
    await page.reload();
    await viewOption(page, 'pnl-chart-toggle');
    const bar = page.getByTestId('pnl-chart').locator('[aria-label="Chart controls"]');
    await expect(bar).toBeVisible();
    const label = bar.getByText('Chart:', { exact: true });
    const select = bar.getByLabel('Chart:');
    const [lb, sb] = [await label.boundingBox(), await select.boundingBox()];
    expect(Math.abs(lb!.y + lb!.height / 2 - (sb!.y + sb!.height / 2))).toBeLessThan(3);
    expect(sb!.x - (lb!.x + lb!.width)).toBeLessThan(16);
    const boxes = await bar.locator('.agc-control').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ top: r.top, h: r.height, left: r.left, right: r.right })));
    for (const b of boxes) expect(b.h).toBe(boxes[0].h);
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      if (Math.abs(boxes[i].top - boxes[j].top) < 2) expect(boxes[i].right <= boxes[j].left || boxes[j].right <= boxes[i].left).toBe(true);
    }
    await select.selectOption('line');
    await expect(page.getByTestId('pnl-chart').locator('.agc-line')).toHaveCount(1);
  }
});

test('row drag: opaque preview with identifying text, labelled drop target, synced data', async ({ page }) => {
  await page.goto('/#/features?f=drag');
  const grid = page.locator('.agr-root').first();
  const handle = grid.locator('.agr-row[data-row-index="0"] .agr-row-drag-handle');
  const target = grid.locator('.agr-row[data-row-index="3"]');
  await expect(handle).toBeVisible(); // boundingBox() does not wait for the grid to draw
  await expect(target).toBeVisible();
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
  await page.getByTestId('grid-search').fill('EURUSD');
  await expect(status).toContainText('Filtered:');
  await page.getByTestId('grid-search').fill('');
  await page.getByRole('button', { name: 'Losing trades' }).click();
  await expect(page.locator('.ask-result')).toContainText('P&L below 0');
  await grid.locator('.agr-viewport').evaluate((el) => { el.scrollLeft = el.scrollWidth; });
  const firstPnl = await grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="pnl"]').textContent();
  expect(firstPnl!.trim().startsWith('-')).toBe(true);
  await grid.locator('.agr-header-cell[data-col-id="quantity"] .agr-header-label').click();
  await expect(grid.locator('.agr-header-cell[data-col-id="quantity"]')).toHaveAttribute('aria-sort', 'ascending');
  // checkbox selection updates toolbar actions
  await grid.locator('.agr-row[data-row-index="0"] .agr-row-checkbox').check();
  await expect(grid.locator('.agr-status-bar')).toContainText('Selected: 1');
  // edit with validation
  const cell = grid.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="price"]');
  await cell.dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('-1');
  await page.keyboard.press('Enter');
  await expect(grid.locator('.agr-cell-error')).toHaveText('Price must be positive');
  await page.keyboard.press('Escape');
  await cell.dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('123.45');
  await page.keyboard.press('Enter');
  await expect(cell).toHaveText('123.45');
  await expect(page.getByRole('button', { name: 'Undo edit' })).toBeEnabled();
});

test('integrated P&L chart filters the grid; WebSocket feed validates and reports status', async ({ page }) => {
  await page.goto('/#/trades');
  await viewOption(page, 'pnl-chart-toggle');
  await page.getByTestId('pnl-chart').locator('.agc-mark').first().click();
  await expect(page.locator('.agr-header-cell[data-col-id="desk"]')).toHaveClass(/agr-header-filtered/);
  await page.getByTestId('stream-toggle').click();
  await expect(page.getByText(/Simulator live · \d+ updates\/s/)).toBeVisible();
  await page.getByTestId('stream-toggle').click();
  await expect(page.getByText('Disconnected')).toBeVisible();
  await page.getByLabel('WebSocket URL').fill('ws://feed.example.com/trades');
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('alert')).toContainText('wss');
});

test('chart placement: selection chart and integrated P&L chart are separate', async ({ page }) => {
  await page.goto('/#/trades');
  await viewOption(page, 'sel-chart-toggle');
  const sel = page.getByTestId('selection-chart');
  await expect(sel).toContainText('Select rows to chart them');
  await expect(page.getByTestId('pnl-chart')).toHaveCount(0);
  const grid = page.locator('.agr-root').first();
  for (const i of [0, 1, 2]) await grid.locator(`.agr-row[data-row-index="${i}"] .agr-row-checkbox`).check();
  await expect(sel.locator('.agc-mark')).toHaveCount(3);
  // beside: same row as the grid; above: stacked above it
  const gb = await grid.boundingBox();
  let sb = await sel.boundingBox();
  expect(sb!.x).toBeGreaterThan(gb!.x + gb!.width - 2);
  await viewOption(page, 'chart-placement');
  sb = await sel.boundingBox();
  const gb2 = await grid.boundingBox();
  expect(sb!.y + sb!.height).toBeLessThanOrEqual(gb2!.y + 1);
  // the P&L chart opens independently and the selection chart keeps its placement
  await viewOption(page, 'pnl-chart-toggle');
  await expect(page.getByTestId('pnl-chart')).toBeVisible();
  await expect(sel).toHaveClass(/is-above/);
  await sel.getByRole('button', { name: 'Close selection chart' }).click();
  await expect(sel).toHaveCount(0);
  await expect(page.getByTestId('pnl-chart')).toBeVisible();
});

test('Ask the grid: commands with row count, undo, saved prompts; questions go to Copilot', async ({ page }) => {
  await page.goto('/#/trades');
  await page.evaluate(() => localStorage.clear());
  await page.getByTestId('ask-input').fill('Desk FX or Rates, sort by pnl desc');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const res = page.getByTestId('ask-result');
  await expect(res).toContainText('desk is FX or Rates');
  await expect(res).toContainText(/[\d,]+ rows shown/);
  await page.getByRole('button', { name: 'Top 10 P&L' }).click();
  await expect(res).toContainText('10 rows shown');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(res).toContainText('Undid');
  await page.getByTestId('ask-input').fill('Only EMEA');
  await page.getByRole('button', { name: 'Save prompt' }).click();
  await expect(page.getByRole('button', { name: 'Remove saved prompt Only EMEA' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove saved prompt Only EMEA' }).click();
  await expect(page.getByRole('button', { name: 'Remove saved prompt Only EMEA' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Which desk made the most money?' }).click();
  const copilot = page.getByTestId('copilot');
  await expect(copilot).toBeVisible();
  await expect(copilot.locator('.msg-user')).toContainText('Which desk made the most money?');
  await expect(copilot.locator('.reply-chart, .reply-table').first()).toBeVisible();
  await page.keyboard.press('Escape');
});

test('Copilot: Ctrl+I, quick prompts, slash commands, new conversation', async ({ page }) => {
  await page.goto('/#/trades');
  await page.locator('body').press('ControlOrMeta+i');
  const c = page.getByTestId('copilot');
  await expect(c).toBeVisible();
  await c.getByRole('button', { name: /Quick prompts/ }).click();
  await expect(c.locator('.qp-title').first()).toBeVisible();
  await c.getByRole('textbox', { name: 'Message' }).fill('/');
  await expect(c.getByRole('listbox', { name: 'Commands' })).toBeVisible();
  await c.getByRole('textbox', { name: 'Message' }).fill('/help');
  await c.getByRole('textbox', { name: 'Message' }).press('Enter');
  await c.getByRole('textbox', { name: 'Message' }).press('Enter');
  await expect(c.locator('.msg-user').last()).toContainText('/help');
  await c.getByRole('button', { name: 'New conversation' }).click();
  await expect(c.locator('.msg-user')).toHaveCount(0);
  await c.getByRole('button', { name: 'Close AI panel' }).click();
  await expect(c).toHaveCount(0);
});

test('AI Options menu: provider, markdown, keyboard and outside click', async ({ page }) => {
  await page.goto('/#/trades');
  const btn = page.getByRole('button', { name: /AI Options/ });
  await btn.click();
  const menu = page.getByRole('menu', { name: 'AI options' });
  await expect(menu.getByRole('menuitemradio', { name: /Local rules/ })).toHaveAttribute('aria-checked', 'true');
  await expect(menu.getByRole('menuitem', { name: /Open in Claude/ })).toHaveAttribute('href', /^https:\/\/claude\.ai\/new\?q=/);
  await expect(menu.getByRole('menuitem', { name: /Open in ChatGPT/ })).toHaveAttribute('rel', /noopener/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(btn).toBeFocused();
  await btn.click();
  await page.locator('h1').click();
  await expect(menu).toHaveCount(0);
  await btn.click();
  await menu.getByRole('menuitem', { name: /View as Markdown/ }).click();
  await expect(page.getByRole('textbox', { name: 'Page as Markdown' })).toHaveValue(/Trade blotter/);
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  // invalid gateway is rejected, local rules stay active
  await btn.click();
  await menu.getByRole('menuitem', { name: /Add secure gateway/ }).click();
  await page.getByLabel('Name').fill('Bad');
  await page.getByLabel('Endpoint (https)').fill('http://evil.example.com/ask');
  await page.getByRole('button', { name: 'Add gateway' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await btn.click();
  await expect(menu.getByText('Active: Local rules')).toBeVisible();
});

test('nested context menu: flyout opens beside parent, keyboard and Escape', async ({ page }) => {
  await page.goto('/#/trades');
  await page.locator('.agr-row[data-row-index="2"] .agr-cell[data-col-id="desk"]').click({ button: 'right' });
  const root = page.getByRole('menu').first();
  const exp = root.getByRole('menuitem', { name: /Export/ });
  await exp.hover();
  const sub = page.locator('.agr-menu-flyout');
  await expect(sub).toBeVisible();
  const [pb, sb] = [await root.boundingBox(), await sub.boundingBox()];
  expect(sb!.x >= pb!.x + pb!.width - 4 || sb!.x + sb!.width <= pb!.x + 4).toBe(true);
  expect(sb!.x + sb!.width).toBeLessThanOrEqual(1440);
  await sub.getByRole('menuitem').first().hover();
  await expect(sub).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sub).toBeHidden();
  await expect(root).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('Finance dashboard: tabs, cross-filter, AI widget, layout editing, reset and persistence', async ({ page }) => {
  await page.goto('/#/dashboard');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  // Overview shows a focused set of widgets; other views are one click away
  await expect(page.locator('.widget')).toHaveCount(6);
  await page.getByRole('tab', { name: /Breakdown/ }).click();
  await expect(page.getByRole('tab', { name: /Breakdown/ })).toHaveAttribute('aria-selected', 'true');
  const deskChart = page.locator('.widget', { hasText: 'P&L by desk and region' });
  await deskChart.locator('.agc-mark').first().click();
  await expect(page.locator('.chip-active')).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear all' }).click();
  await expect(page.locator('.chip-active')).toHaveCount(0);
  await page.getByTestId('region-filter').selectOption('EMEA');
  await page.getByLabel('Build a widget:').fill('Trades by status');
  await page.getByRole('button', { name: /Generate with AI/ }).click();
  await expect(page.locator('.widget')).toHaveCount(7);
  await page.getByText('Why these widgets were chosen').click();
  await page.getByRole('tab', { name: /Overview/ }).click();
  await page.getByTestId('edit-layout').click();
  const before = await page.locator('.widget').first().boundingBox();
  await page.getByRole('button', { name: /^Move Total P&L/ }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  expect((await page.locator('.widget').first().boundingBox())!.y).toBeGreaterThan(before!.y);
  await page.waitForTimeout(500);
  await page.reload();
  await page.getByRole('tab', { name: /Breakdown/ }).click();
  await expect(page.locator('.widget')).toHaveCount(7);
  await page.getByRole('button', { name: 'Reset layout' }).click();
  await expect(page.locator('.widget')).toHaveCount(6);
});

test('People dashboard: KPIs, department filter and org tree', async ({ page }) => {
  await page.goto('/#/people');
  await expect(page.locator('.widget', { hasText: 'Employees' }).locator('.kpi-value').first()).toHaveText(/\d+/);
  await page.getByTestId('dept-filter').selectOption('Risk');
  await expect(page.locator('.widget', { hasText: 'Headcount by department' }).locator('.agc-mark')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Organisation' }).click();
  await expect(page.getByRole('treegrid', { name: 'Organisation tree' }).or(page.getByRole('grid', { name: 'Organisation tree' }))).toContainText('Risk');
});

test('dashboards do not clip or overflow at narrow widths @mobile', async ({ page }) => {
  for (const p of ['dashboard', 'people']) {
    await page.goto(`/#/${p}`);
    await page.waitForTimeout(500);
    const bad = await page.locator('.widget').evaluateAll((ws) => ws.filter((w) => w.scrollWidth > w.clientWidth + 1 || w.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(bad, p).toBe(0);
  }
});

test('AI lab: charts, recommender, and the data-quality agent with approval and undo', async ({ page }) => {
  await page.goto('/#/ai');
  await expect(page.getByTestId('ai-mode')).toContainText('Local deterministic rules are active');
  await expect(page.locator('.chart-card')).toHaveCount(5);
  await page.getByRole('button', { name: /stackedColumn/ }).click();
  await expect(page.getByRole('button', { name: /stackedColumn/ })).toHaveAttribute('aria-pressed', 'true');
  const agent = page.getByTestId('copilot');
  await expect(agent).toBeVisible();
  const grid = page.getByRole('grid', { name: 'Messy orders' });
  const before = await grid.getAttribute('aria-rowcount');
  await agent.getByRole('button', { name: 'Fix all fixable issues' }).click();
  const approve = agent.getByRole('button', { name: /^Approve \d+ change/ });
  await expect(approve).toBeVisible();
  await approve.click();
  await expect(agent.getByText(/Fixed \d+ cell/)).toBeVisible();
  await expect(grid).not.toHaveAttribute('aria-rowcount', before!);
  await agent.getByRole('button', { name: 'Undo fixes' }).click();
  await expect(grid).toHaveAttribute('aria-rowcount', before!);
});

test('import studio: CSV upload, inferred schema, editable grid, POST then ordered PUT', async ({ page }) => {
  await page.goto('/#/features?f=import');
  await page.getByTestId('import-file').setInputFiles({ name: 'trades.csv', mimeType: 'text/csv', buffer: Buffer.from('Trade ID,Notional (USD),Trade date,__proto__\nT-1,"1,000",2026-01-02,a\nT-2,2500,2026-01-03,b\n') });
  await expect(page.locator('.chip-static', { hasText: 'notionalUsd' })).toContainText('number');
  await expect(page.locator('.chip-static', { hasText: 'Trade date' })).toContainText('date');
  await expect(page.locator('.chip-static', { hasText: 'proto_' })).toBeVisible();
  await expect(page.getByTestId('sync-status')).toContainText(/Created|Saved/);
  const cell = page.getByRole('grid', { name: 'Imported data' }).locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="notionalUSD"]');
  await cell.dblclick();
  await expect(page.locator('.agr-cell-editor')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('4200');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sync-status')).toContainText(/saved \(revision [1-9]/i, { timeout: 8000 });
  await expect(page.getByRole('log', { name: 'Server requests' })).toContainText('PUT');
  await expect(page.getByLabel('Grid payload JSON')).toContainText('4200');
  await page.getByTestId('sync-target').selectOption('local');
  await expect(page.getByTestId('sync-status')).toContainText('Remote saving is off');
  await page.getByTestId('import-file').setInputFiles({ name: 'bad.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
  await expect(page.getByRole('alert').first()).toBeVisible();
});

test('feature catalog: Preview/Code tabs; code runs and edits re-run', async ({ page }) => {
  await page.goto('/#/features?f=formulas');
  await page.getByTestId('tab-code').click();
  const editor = page.getByRole('textbox', { name: /formulas\.js source/ });
  await expect(editor).toHaveValue(/createGrid/);
  const host = page.locator('.playground-host');
  await expect(host.locator('.agr-header-cell', { hasText: 'Total' })).toBeVisible();
  const src = await editor.inputValue();
  await editor.fill(src.replace("headerName: 'Total'", "headerName: 'Grand total'"));
  await page.getByRole('button', { name: /Run/ }).click();
  await expect(host.locator('.agr-header-cell', { hasText: 'Grand total' })).toBeVisible();
  await editor.fill('this is not javascript (');
  await page.getByRole('button', { name: /Run/ }).click();
  await expect(page.locator('.playground-result').getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(host.locator('.agr-header-cell', { hasText: 'Total' })).toBeVisible();
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.getByText('Apply formula')).toBeVisible();
});

test('features: pivot, infinite scrolling error state, master/detail', async ({ page }) => {
  await page.goto('/#/features?f=pivot');
  // as in AG Grid, each pivot key is a column group header with the value columns under it
  await expect(page.locator('.agr-header-group-cell, .agr-header-cell', { hasText: 'APAC' }).first()).toBeVisible();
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

test('integrated chart window: right-click selected rows, opens over the grid with a chart-type panel', async ({ page }) => {
  await page.goto('/#/trades');
  const grid = page.locator('.agr-root').first();
  for (const i of [0, 1, 2, 3]) await grid.locator(`.agr-row[data-row-index="${i}"] .agr-row-checkbox`).check();
  await grid.locator('.agr-row[data-row-index="1"] .agr-cell[data-col-id="desk"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Chart 4 selected rows/ }).hover();
  await page.getByRole('menuitem', { name: 'Pie', exact: true }).hover();
  await page.getByRole('menuitem', { name: 'Donut' }).click();
  const dlg = page.getByRole('dialog', { name: /P&L by desk/i });
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('4 selected rows');
  await expect(dlg.getByRole('button', { name: 'Donut' })).toHaveAttribute('aria-pressed', 'true');
  // the window sits on top of the grid
  const [gb, db] = [await grid.boundingBox(), await dlg.boundingBox()];
  // the window sits over the grid: it overlaps the grid's rows on screen
  expect(db!.y + db!.height).toBeGreaterThan(gb!.y);
  expect(db!.y).toBeLessThan(gb!.y + gb!.height);
  expect(db!.x + db!.width / 2).toBeGreaterThan(gb!.x);
  // at least 20 chart types in the gallery, and switching renders them
  expect(await dlg.locator('.agc-ic-type').count()).toBeGreaterThanOrEqual(20);
  for (const name of ['Sunburst', 'Box plot', 'Nightingale rose', 'Radial bar', 'Pyramid', '100% stacked bar', 'Treemap']) {
    await dlg.getByRole('button', { name, exact: true }).click();
    await expect(dlg.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await dlg.locator('.agc-ic-chart svg *').count()).toBeGreaterThan(3);
  }
  // reopen from the toolbar button
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  await page.getByTestId('open-chart-window').click();
  await expect(page.getByRole('dialog')).toContainText('4 selected rows');
  // arrow hides and shows the panel
  await page.getByRole('button', { name: 'Hide chart settings' }).click();
  await expect(page.locator('.agc-ic-panel')).toBeHidden();
  await page.getByRole('button', { name: 'Show chart settings' }).click();
  await page.getByRole('tab', { name: 'Set up' }).click();
  await expect(page.getByRole('tabpanel')).toContainText('Series');
  await page.getByRole('button', { name: 'Close chart' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('AI Copilot builds a chart from a plain-English request', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('ask-ai-fab').click();
  const c = page.getByTestId('copilot');
  const box = c.getByRole('textbox', { name: 'Message' });
  await box.fill('Show P&L by desk as a donut chart');
  await box.press('Enter');
  await expect(c.locator('.reply-chart[data-chart-type="donut"]')).toBeVisible();
  await c.locator('.reply-chart').last().getByLabel('Chart type').selectOption('treemap');
  await expect(c.locator('.reply-chart[data-chart-type="treemap"]')).toBeVisible();
  await box.fill('heatmap of notional by desk and region');
  await box.press('Enter');
  await expect(c.locator('.reply-chart[data-chart-type="heatmap"]')).toBeVisible();
});

test('on phones every page is one tap away under "All pages" @mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/trades');
  const toggle = page.getByTestId('nav-toggle');
  await expect(toggle).toBeVisible();
  await expect(toggle).toContainText('All pages (20)');
  await toggle.click();
  const nav = page.getByRole('navigation', { name: 'Demo pages' });
  for (const name of ['All features', 'Docs', 'Security', 'Privacy', 'Quality & speed', 'Usage insights']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  await nav.getByRole('link', { name: 'All features', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('Feature catalog');
  await expect(nav).toBeHidden();
});
