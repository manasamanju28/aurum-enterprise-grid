// Usage: node scripts/shoot.mjs <outDir> [route...]  — screenshots demo pages (wide + narrow) and reports console errors
import { chromium } from '@playwright/test';
const [out, ...routes] = process.argv.slice(2);
const exe = process.env.CHROME_PATH || '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const browser = await chromium.launch({ executablePath: exe });
const base = process.env.BASE_URL || 'http://localhost:4173';
for (const r of routes.length ? routes : ['trades']) {
  for (const [w, h, tag] of [[1440, 1000, 'wide'], [390, 844, 'narrow']]) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await page.goto(`${base}/#/${r}`);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${out}/${r.replace(/[^\w]/g, '_')}-${tag}.png`, fullPage: tag === 'wide' });
    const real = errs.filter((e) => !e.includes('ERR_TUNNEL_CONNECTION_FAILED'));
    console.log(r, tag, real.length ? 'ERRORS: ' + real.join(' | ') : 'ok');
    await page.close();
  }
}
await browser.close();
