import { defineConfig } from 'vitest/config';

// The browser tests in tests/e2e belong to Playwright.
export default defineConfig({ test: { include: ['{packages,apps}/**/*.test.{ts,tsx}'] } });
