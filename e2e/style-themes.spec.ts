import { test, expect } from '@playwright/test';

// Neumorphism, liquid glass and claymorphism: readable text, depth applied, popups placed correctly,
// and pinned cells stay solid so scrolled text never shows through.
// rgb()/rgba() give 0-255 channels; color(srgb r g b / a) gives 0-1 channels
const parse = (c: string) => {
  const n = (c.match(/[\d.]+/g) ?? []).map(Number);
  if (/^color\(srgb/.test(c)) return [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1];
  return n;
};
const lum = (c: string) => {
  const [r, g, b] = parse(c).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
// flatten a semi-transparent background onto the colour behind it, as the eye sees it
const flatten = (c: string, under: string) => {
  const [r, g, b, a = 1] = parse(c); const [ur, ug, ub] = parse(under);
  return `rgb(${r * a + ur * (1 - a)}, ${g * a + ug * (1 - a)}, ${b * a + ub * (1 - a)})`;
};

for (const theme of ['neumorphism', 'liquid-glass', 'claymorphism']) {
  test(`${theme}: legible, has depth, popups placed, pinned cells solid`, async ({ page }) => {
    await page.goto('/#/trades');
    await page.getByTestId('app-theme').selectOption(theme);
    const root = page.locator('.agr-root').first();
    await expect(root).toHaveAttribute('data-agr-theme', theme);

    // depth: the grid casts a shadow (or a glass rim)
    expect(await root.evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');

    // text contrast on a body cell and a header cell, against what is actually drawn (worst case: black page)
    const cell = page.locator('.agr-row .agr-cell[data-col-id="trader"]').first();
    const [fg, rowBg] = await cell.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('.agr-row')!).backgroundColor]);
    expect(ratio(fg, flatten(rowBg, 'rgb(0, 0, 0)'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(fg, flatten(rowBg, 'rgb(255, 255, 255)'))).toBeGreaterThanOrEqual(4.5);
    const header = page.locator('.agr-header-cell[data-col-id="desk"]').first();
    const hfg = await header.evaluate((el) => getComputedStyle(el).color);
    const hbg = await page.locator('.agr-header').first().evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(ratio(hfg, flatten(hbg, 'rgb(255, 255, 255)'))).toBeGreaterThanOrEqual(4.5);

    // the filter popup opens directly below its header (the popup box, not its inner content)
    await header.hover();
    await header.locator('.agr-header-filter-btn').click();
    const popup = page.locator('.agr-popup').filter({ has: page.locator('.agr-filter-popup') }).first();
    await expect(popup).toBeVisible();
    const pb = (await popup.boundingBox())!;
    const hb = (await header.boundingBox())!;
    expect(pb.y - (hb.y + hb.height)).toBeGreaterThanOrEqual(0);
    expect(pb.y - (hb.y + hb.height)).toBeLessThanOrEqual(8);
    await page.keyboard.press('Escape');

    // pinned cells are fully opaque (no scrolled text bleeding through)
    const pinned = page.locator('.agr-row .agr-cell.agr-pinned-right, .agr-row .agr-cell.agr-pinned-left').first();
    if (await pinned.count()) {
      const bg = await pinned.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(parse(bg)[3] ?? 1).toBe(1);
    }
  });
}
