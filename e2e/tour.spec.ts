import { test, expect } from '@playwright/test';

test('product tour: header button opens the video page; chapters jump; the video file is served', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('watch-demo').click();
  await expect(page).toHaveURL(/#\/tour/);
  await expect(page.locator('h1')).toHaveText('Product tour');

  const video = page.getByTestId('tour-video');
  await expect(video).toHaveAttribute('poster', /aurum-grid-tour-poster\.jpg$/);
  await expect(video).toHaveAttribute('preload', 'metadata'); // nothing heavy loads until play

  const src = await page.locator('[data-testid="tour-video"] source').getAttribute('src');
  const res = await page.request.get(src!, { headers: { Range: 'bytes=0-1023' } });
  expect([200, 206]).toContain(res.status());
  expect(res.headers()['content-type']).toMatch(/video\/mp4/);
  const head = await res.body();
  expect(head.subarray(4, 8).toString()).toBe('ftyp');
  expect(head.includes(Buffer.from('moov'))).toBe(true); // "faststart": playback starts before the whole file downloads

  const chapters = page.getByTestId('tour-chapter');
  await expect(chapters).toHaveCount(13);
  await expect(chapters.first()).toHaveAttribute('aria-current', 'true');
  await chapters.filter({ hasText: 'Bank controls' }).click();
  await expect(chapters.filter({ hasText: 'Bank controls' })).toHaveAttribute('aria-current', 'true');
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(131);
  // really decodes and plays (muted, so the browser allows it in a test)
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(132);
  expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight])).toEqual([1920, 1080]);

  await expect(page.getByRole('heading', { name: /Integrated charts/ })).toBeVisible(); // text version of every chapter
});

test('product tour: a shared link with ?t= starts at that chapter', async ({ page }) => {
  await page.goto('/#/tour?t=186');
  const video = page.getByTestId('tour-video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 1 ? Math.round(v.currentTime) : -1), { timeout: 15_000 }).toBe(186);
});

test('landing page banner links to the tour and can be dismissed for good', async ({ page }) => {
  await page.goto('/#/trades');
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
  await page.reload();
  const banner = page.getByTestId('tour-banner');
  await expect(banner).toContainText('5½-minute product tour');
  await banner.getByRole('button', { name: 'Hide the product tour banner' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('tour-banner')).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
});
