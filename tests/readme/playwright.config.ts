import { devices } from '@playwright/test';
import base from '../e2e/playwright.config';

process.env.SR_LANG = 'en';

export default {
  ...base,
  testDir: '.',
  outputDir: '../../test-results/readme',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], locale: 'en-GB' } }],
};
