import { defineConfig, devices } from '@playwright/test';

// The main suite runs on the dev server, which has no service worker. These run on production builds.
export default defineConfig({
  testDir: './e2e/updates',
  globalSetup: './e2e/updates/builds.ts',
  fullyParallel: true,
  workers: 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: devices['Desktop Chrome'],
});
