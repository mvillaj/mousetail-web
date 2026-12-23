import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { AUTH_FILE } from './e2e/constants';

// Locally the Clerk keys are in the root .env; CI sets them as job env vars.
if (existsSync('.env')) process.loadEnvFile('.env');

// Off the dev ports so a run never collides with or reuses a `pnpm dev` on your real database.
const API_PORT = Number(process.env.E2E_API_PORT ?? 4310);
const WEB_PORT = Number(process.env.E2E_WEB_PORT ?? 5310);
const E2E_DB = resolve('server/data/e2e.db');

export default defineConfig({
  testDir: './e2e',
  // One worker: tests share one Clerk user and database (per CI run; see e2e/constants.ts).
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  globalSetup: './e2e/global.setup.ts',
  globalTeardown: './e2e/global.teardown.ts',
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    // CI uploads its report from a public repo, and a trace records session tokens.
    trace: process.env.CI ? 'off' : 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'signed-out', testMatch: /signed-out\/.*\.spec\.ts/, use: devices['Desktop Chrome'] },
    { name: 'auth', testMatch: /auth\.setup\.ts/, use: devices['Desktop Chrome'] },
    {
      name: 'signed-in',
      testMatch: /signed-in\/.*\.spec\.ts/,
      dependencies: ['auth'],
      use: { ...devices['Desktop Chrome'], storageState: AUTH_FILE },
    },
  ],
  webServer: [
    {
      // Fresh database per run; migrations create the schema and /auth/me provisions the bench.
      command: `rm -f ${E2E_DB} ${E2E_DB}-wal ${E2E_DB}-shm && pnpm --filter @brewlab/server start`,
      url: `http://localhost:${API_PORT}/api/health`,
      reuseExistingServer: false,
      env: {
        PORT: String(API_PORT),
        BREWLAB_DB: E2E_DB,
        // One address runs the whole suite and would exceed 600 requests per 15 minutes.
        BREWLAB_GLOBAL_RATE_LIMIT: '100000',
        // Never spend real model calls: no key and no `ant auth login` credentials.
        ANTHROPIC_API_KEY: '',
        ANTHROPIC_AUTH_TOKEN: '',
        ANTHROPIC_FEDERATION_RULE_ID: '',
        ANTHROPIC_CONFIG_DIR: resolve('e2e/.no-anthropic'),
      },
    },
    {
      command: `pnpm --filter @brewlab/client exec vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      env: { API_URL: `http://localhost:${API_PORT}` },
    },
  ],
});
