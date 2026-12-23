import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

// The browsers lie next to the other tools. Firefox does not start from the redirected AppData
// folder of a packaged app.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(
  import.meta.dirname,
  '..',
  '..',
  '.tools',
  'browsers',
);

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results',
  fullyParallel: true,
  workers: 5,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    trace: 'off',
    screenshot: 'off',
    ignoreHTTPSErrors: true,
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
  ],
});
