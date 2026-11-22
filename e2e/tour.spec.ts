import { test, expect } from '@playwright/test';

test('product tour: header button opens the videos page; every video is served and chapters jump', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('watch-demo').click();
  await expect(page).toHaveURL(/#\/tour/);
  await expect(page.locator('h1')).toHaveText('Product tour');

  const POSTERS: Record<string, string> = { overview: 'aurum-grid-promo', why: 'aurum-grid-why', 'every-feature': 'aurum-grid-every-feature', community: 'aurum-grid-community-guide', enterprise: 'aurum-grid-enterprise-guide' };
  const CHAPTERS: Record<string, number> = { overview: 6, why: 7, 'every-feature': 6, community: 9, enterprise: 11 };
  for (const id of ['overview', 'why', 'every-feature', 'community', 'enterprise']) {
    await page.getByTestId(`video-tab-${id}`).click();
    await expect(page.getByTestId(`video-tab-${id}`)).toHaveAttribute('aria-selected', 'true');
    const video = page.getByTestId('tour-video');
    await expect(video).toHaveAttribute('poster', new RegExp(`${POSTERS[id]}-poster\\.jpg$`));
    await expect(video).toHaveAttribute('preload', 'metadata');
    const src = await page.locator('[data-testid="tour-video"] source').getAttribute('src');
    const res = await page.request.get(src!, { headers: { Range: 'bytes=0-1023' } });
    expect([200, 206]).toContain(res.status());
    expect(res.headers()['content-type']).toMatch(/video\/mp4/);
    const head = await res.body();
    expect(head.subarray(4, 8).toString()).toBe('ftyp');
    expect(head.includes(Buffer.from('moov'))).toBe(true); // faststart
    await expect(page.getByTestId('tour-chapter')).toHaveCount(CHAPTERS[id]);
  }

  const video = page.getByTestId('tour-video');
  const chapters = page.getByTestId('tour-chapter');
  await chapters.filter({ hasText: 'Governance' }).click();
  await expect(chapters.filter({ hasText: 'Governance' })).toHaveAttribute('aria-current', 'true');
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(196);
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(197);
  expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight])).toEqual([1280, 720]); // 720p keeps text sharp at a third less size (Netlify uploads)
  await expect(page.getByRole('heading', { name: /Server-side and live data/ })).toBeVisible(); // text version
});

test('product tour: a shared link opens the right video at the right time', async ({ page }) => {
  await page.goto('/#/tour?v=enterprise&t=73');
  await expect(page.getByTestId('video-tab-enterprise')).toHaveAttribute('aria-selected', 'true');
  const video = page.getByTestId('tour-video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 1 ? Math.round(v.currentTime) : -1), { timeout: 15_000 }).toBe(73);
});

test('landing page banner links to the short tour and can be dismissed for good', async ({ page }) => {
  await page.goto('/#/trades');
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
  await page.reload();
  const banner = page.getByTestId('tour-banner');
  await expect(banner).toContainText('80-second product tour');
  await expect(banner.locator('a')).toHaveAttribute('href', '#/tour?v=overview');
  await banner.getByRole('button', { name: 'Hide the product tour banner' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('tour-banner')).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
});
