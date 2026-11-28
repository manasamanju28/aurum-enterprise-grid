import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Proves the published bundle runs under a bank-grade Content-Security-Policy:
 * no inline scripts or styles, no eval, and Trusted Types enforced. Any violation fails the test.
 */
const dist = join(__dirname, '..', 'packages', 'aurum-grid', 'dist');
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>CSP test</title>
<link rel="stylesheet" href="/aurum-grid.css"><link rel="stylesheet" href="/page.css"></head>
<body><div id="grid"></div><script src="/aurum-grid.umd.js"></script><script src="/app.js"></script></body></html>`;
const APP = `
window.__violations = [];
document.addEventListener('securitypolicyviolation', (e) => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI));
const { createGrid, registerEnterprise } = window.AurumGrid;
registerEnterprise();
const rows = Array.from({ length: 200 }, (_, i) => ({ id: 'R' + i, desk: ['FX', 'Rates', 'Credit'][i % 3], email: 'user' + i + '@bank.example', amount: 100 + i }));
window.grid = createGrid(document.getElementById('grid'), {
  rowData: rows, getRowId: (p) => p.data.id, statusBar: true, rowGroupPanelShow: 'always',
  columnDefs: [{ field: 'id' }, { field: 'desk', filter: 'set' }, { field: 'email', mask: 'email' }, { field: 'amount', type: 'numericColumn', editable: true }],
});
window.__ready = true;`;

test('library runs under strict CSP + Trusted Types with no violations', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${m.text()} @ ${m.location().url}`); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('http://csp.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const headers = { 'content-security-policy': CSP };
    if (path === '/') return route.fulfill({ status: 200, headers: { ...headers, 'content-type': 'text/html' }, body: PAGE });
    if (path === '/app.js') return route.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: APP });
    if (path === '/page.css') return route.fulfill({ status: 200, headers: { 'content-type': 'text/css' }, body: '#grid{height:500px;width:900px}' });
    if (path === '/aurum-grid.umd.js') return route.fulfill({ status: 200, headers: { 'content-type': 'text/javascript' }, body: readFileSync(join(dist, 'aurum-grid.umd.js')) });
    if (path === '/aurum-grid.css') return route.fulfill({ status: 200, headers: { 'content-type': 'text/css' }, body: readFileSync(join(dist, 'aurum-grid.css')) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto('http://csp.test/');
  await page.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);

  // layout really applied (positions come from CSSOM styles, which CSP allows)
  const r0 = await page.locator('.agr-row[data-row-index="0"]').boundingBox();
  const r1 = await page.locator('.agr-row[data-row-index="1"]').boundingBox();
  expect(r1!.y).toBeGreaterThan(r0!.y + 10);
  const c0 = await page.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="id"]').boundingBox();
  const c1 = await page.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="desk"]').boundingBox();
  expect(c1!.x).toBeGreaterThan(c0!.x + 20);
  // masking, filter popup, sorting and editing all work
  await expect(page.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="email"]')).toHaveText('u•••@•••.example');
  await page.locator('.agr-header-cell[data-col-id="desk"] .agr-header-filter-btn').click();
  await page.getByRole('checkbox', { name: 'Select all' }).uncheck();
  await page.locator('.agr-set-item', { hasText: 'FX' }).locator('input').check();
  await expect(page.locator('.agr-status-bar')).toContainText('67');
  await page.keyboard.press('Escape');
  await page.locator('.agr-header-cell[data-col-id="amount"] .agr-header-label').click();
  await page.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="amount"]').dblclick();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await expect(page.locator('.agr-row[data-row-index="0"] .agr-cell[data-col-id="amount"]')).toHaveText('5');

  const violations = await page.evaluate(() => (window as unknown as { __violations: string[] }).__violations);
  expect(violations).toEqual([]);
  expect(errors.filter((e) => !/favicon/.test(e))).toEqual([]);
});
