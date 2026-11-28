import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

/** The production website (apps/demo/dist) must run under the CSP shipped in netlify.toml. */
const dist = join(__dirname, '..', 'apps', 'demo', 'dist');
const toml = readFileSync(join(__dirname, '..', 'netlify.toml'), 'utf8');
const CSP = /Content-Security-Policy = "([^"]+)"/.exec(toml)![1] + (process.env.EXTRA_CSP ?? '');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };

test.skip(!existsSync(join(dist, 'index.html')), 'run `pnpm --filter @aurum-grid/demo build` first');

test('website pages load under the production CSP without violations', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://aurum.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = join(dist, path === '/' ? 'index.html' : path);
    if (!file.startsWith(dist) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': CSP }, body: readFileSync(file) });
  });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
  await page.addInitScript(() => {
    (window as unknown as { __v: string[] }).__v = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __v: string[] }).__v.push(`${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`));
  });
  for (const r of ['trades', 'dashboard', 'people', 'import', 'ai', 'studio', 'governance', 'features', 'gantt', 'themes', 'insights', 'tour', 'pricing', 'security', 'privacy']) {
    await page.goto(`https://aurum.test/#/${r}`);
    await expect(page.locator('h1')).toBeVisible();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { __v: string[] }).__v), r).toEqual([]);
  }
  // grid layout really applied under the CSP
  await page.goto('https://aurum.test/#/trades');
  const r0 = await page.locator('.agr-row[data-row-index="0"]').first().boundingBox();
  const r1 = await page.locator('.agr-row[data-row-index="1"]').first().boundingBox();
  expect(r1!.y).toBeGreaterThan(r0!.y + 10);
  expect(errors).toEqual([]);
});

test('PDF in any language (HarfBuzz WebAssembly) works under the production CSP', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.route('https://aurum.test/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = join(dist, path === '/' ? 'index.html' : path);
    if (!file.startsWith(dist) || !existsSync(file)) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': CSP }, body: readFileSync(file) });
  });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, body: '' }));
  await page.addInitScript(() => {
    (window as unknown as { __v: string[] }).__v = [];
    document.addEventListener('securitypolicyviolation', (e) => (window as unknown as { __v: string[] }).__v.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto('https://aurum.test/#/features?f=exports');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PDF in any language/ }).click()]);
  const pdf = readFileSync((await dl.path())!).toString('latin1');
  expect(pdf.startsWith('%PDF-')).toBe(true);
  // Devanagari and Kannada were shaped (ActualText is only written for shaped complex-script runs)
  expect(pdf).toContain('/ActualText');
  expect(await page.evaluate(() => (window as unknown as { __v: string[] }).__v)).toEqual([]);
  expect(errors).toEqual([]);
});
