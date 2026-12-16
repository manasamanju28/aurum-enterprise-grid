import { test, expect } from '@playwright/test';

test('product tour: header button opens the launch video; it is served, voiced and chapters jump', async ({ page }) => {
  await page.goto('/#/trades');
  await page.getByTestId('watch-demo').click();
  await expect(page).toHaveURL(/#\/tour/);
  await expect(page.locator('h1')).toHaveText('Product tour');
  await expect(page.getByRole('tab')).toHaveCount(0); // one video, no tabs

  const video = page.getByTestId('tour-video');
  await expect(video).toHaveAttribute('poster', /aurum-grid-every-feature-poster\.jpg$/);
  await expect(video).toHaveAttribute('preload', 'metadata');
  const src = await page.locator('[data-testid="tour-video"] source').getAttribute('src');
  const res = await page.request.get(src!, { headers: { Range: 'bytes=0-1023' } });
  expect([200, 206]).toContain(res.status());
  expect(res.headers()['content-type']).toMatch(/video\/mp4/);
  const head = await res.body();
  expect(head.subarray(4, 8).toString()).toBe('ftyp');
  expect(head.includes(Buffer.from('moov'))).toBe(true); // faststart

  const chapters = page.getByTestId('tour-chapter');
  await expect(chapters).toHaveCount(15);
  await chapters.filter({ hasText: 'Pivot tables' }).click();
  await expect(chapters.filter({ hasText: 'Pivot tables' })).toHaveAttribute('aria-current', 'true');
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThanOrEqual(14);
  await video.evaluate((v: HTMLVideoElement) => { v.muted = true; return v.play(); });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(14.5);
  expect(await video.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.videoHeight])).toEqual([1280, 720]);
  await expect(page.getByText('The voiceover follows the chapters above.')).toBeVisible();
  // nothing in the video's text version asks for money
  await expect(page.locator('.tour-transcript')).not.toContainText('$');
});

test('product tour: a shared link opens the video at the right time', async ({ page }) => {
  await page.goto('/#/tour?v=every-feature&t=20');
  const video = page.getByTestId('tour-video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 1 ? Math.round(v.currentTime) : -1), { timeout: 15_000 }).toBe(20);
});

test('landing page banner links to the tour and can be dismissed for good', async ({ page }) => {
  await page.goto('/#/trades');
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
  await page.reload();
  const banner = page.getByTestId('tour-banner');
  await expect(banner).toContainText('2-minute product tour');
  await expect(banner.locator('a')).toHaveAttribute('href', '#/tour?v=every-feature');
  await banner.getByRole('button', { name: 'Hide the product tour banner' }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('tour-banner')).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('aurum-demo.tour-banner.dismissed'));
});
