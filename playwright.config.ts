import { defineConfig, devices } from '@playwright/test';
import { loadEnvFile } from './e2e/envfile';

/**
 * The console's end-to-end suite (Task 20). It runs in the Task 0 image,
 * mcr.microsoft.com/playwright:v1.65.1-noble, against the env contract a
 * harness writes (e2e/harness, e2e-env.json):
 *
 * - npm run e2e:local starts the harness itself and passes the file as
 *   OSC_E2E_ENV_FILE;
 * - with OSC_E2E_MODE=standalone and no OSC_E2E_SERVER_URL (CI's e2e
 *   jobs), globalSetup starts the harness;
 * - otherwise (the server's console smoke test, Task 21) the variables are
 *   already set.
 *
 * The browser is Task 0's (R-CN20, R4-5): the bundled Chromium in its new
 * headless mode, channel 'chromium'. WebKit, also in the image, runs only the
 * specs that carry a WebKit check (the loopback sign-in, the leave guard and
 * the deep links: Task 20's carries 3, 5 and 7) and the kept session, which
 * rests on each browser's own storage events and history state.
 *
 * workers is 3 for every project together (R4-2): each running test holds at
 * most one browser context, so at most three editor feeds are open against
 * the server's cap of 4, WebKit's included. config.spec runs alone, after
 * main: any stream PUT changes the whole-config ETag.
 *
 * No trace, video or screenshot is kept: they would hold credentials and
 * tokens.
 */
loadEnvFile(process.env.OSC_E2E_ENV_FILE);

const chromium = { ...devices['Desktop Chrome'], channel: 'chromium' };
const WEBKIT_SPECS = /(loopback|leave-guard|deep-links|stay-signed-in)\.spec\.ts$/;

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts$/,
  workers: 3,
  forbidOnly: process.env.CI !== undefined && process.env.CI !== '',
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  // CI's e2e-ladder job: a skipped test fails the run.
  reporter: process.env.OSC_E2E_NO_SKIP === '1' ? [['list'], ['./e2e/no-skip-reporter.ts']] : [['list']],
  globalSetup: './e2e/global-setup.ts',
  use: {
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    {
      name: 'main',
      testIgnore: [/config\.spec\.ts$/, /a11y\.spec\.ts$/],
      fullyParallel: false,
      use: chromium,
    },
    {
      name: 'config',
      testMatch: /config\.spec\.ts$/,
      dependencies: ['main'],
      workers: 1,
      use: chromium,
    },
    {
      name: 'a11y-light',
      testMatch: /a11y\.spec\.ts$/,
      use: { ...chromium, colorScheme: 'light' },
    },
    {
      name: 'a11y-dark',
      testMatch: /a11y\.spec\.ts$/,
      use: { ...chromium, colorScheme: 'dark' },
    },
    // The axe scan at a phone's and a tablet's width (2026-12-17), one theme each.
    {
      name: 'a11y-phone',
      testMatch: /a11y\.spec\.ts$/,
      use: { ...chromium, colorScheme: 'light', viewport: { width: 375, height: 812 } },
    },
    {
      name: 'a11y-tablet',
      testMatch: /a11y\.spec\.ts$/,
      use: { ...chromium, colorScheme: 'dark', viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'webkit',
      testMatch: WEBKIT_SPECS,
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
