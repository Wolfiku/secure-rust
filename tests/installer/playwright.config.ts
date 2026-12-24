import { devices } from '@playwright/test';
import base from '../e2e/playwright.config';

export default {
  ...base,
  testDir: '.',
  outputDir: '../../test-results/installer',
  workers: 1,
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
};
