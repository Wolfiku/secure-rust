import { defineConfig } from 'vitest/config';

// The browser tests in tests/e2e belong to Playwright.
// Deriving keys is slow on purpose, a busy machine needs more than the usual five seconds.
export default defineConfig({
  test: { include: ['{packages,apps}/**/*.test.{ts,tsx}'], testTimeout: 30_000 },
});
