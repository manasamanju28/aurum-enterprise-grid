import { defineConfig, devices } from '@playwright/test';

// Uses an installed Chromium if CHROME_PATH is set (or the sandbox default), otherwise Playwright's own.
const exe = process.env.CHROME_PATH ?? (process.env.CI ? undefined : '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome');
import { existsSync } from 'node:fs';
const executablePath = exe && existsSync(exe) ? exe : undefined;

const ENGINES = {
  firefox: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 1000 } },
  webkit: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 1000 } },
  msedge: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1440, height: 1000 } },
  'safari-mobile': { ...devices['iPhone 15'] },
} as const;
const EXTRA = (process.env.BROWSERS ?? '')
  .split(',')
  .map((b) => b.trim())
  .filter((b): b is keyof typeof ENGINES => b in ENGINES)
  .map((name) => ({ name, use: ENGINES[name], ...(name === 'safari-mobile' ? { grep: /@mobile/ } : {}) }));

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:4173', launchOptions: { executablePath }, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 }, launchOptions: { executablePath } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true, launchOptions: { executablePath } }, grep: /@mobile/ },
    // Other engines, chosen with BROWSERS=firefox,webkit,msedge,safari-mobile (run in CI; see .github/workflows/browsers.yml)
    ...EXTRA,
  ],
  webServer: {
    command: 'pnpm --filter @aurum-grid/demo build && pnpm --filter @aurum-grid/demo preview --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
