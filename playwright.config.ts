import { defineConfig, devices } from '@playwright/test';

// Uses an installed Chromium if CHROME_PATH is set (or the sandbox default), otherwise Playwright's own.
const exe = process.env.CHROME_PATH ?? (process.env.CI ? undefined : '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome');
import { existsSync } from 'node:fs';
const executablePath = exe && existsSync(exe) ? exe : undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', launchOptions: { executablePath }, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 }, launchOptions: { executablePath } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true, launchOptions: { executablePath } }, grep: /@mobile/ },
  ],
  webServer: {
    command: 'pnpm --filter @aurum-grid/demo build && pnpm --filter @aurum-grid/demo preview --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
