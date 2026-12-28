import { defineConfig } from '@playwright/test';
import { apiOrigin, webOrigin } from './settings.mjs';

export default defineConfig({
  testDir: 'tests',
  outputDir: '.results',
  // The files tell one story: the orders of the first file are shown on the pages that the second one looks at.
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: '.report', open: 'never' }]],
  use: {
    baseURL: webOrigin,
    actionTimeout: 10_000,
    // E2E_BROWSER=chrome uses the Chrome on this computer, instead of the browser from `npm run browser -w e2e`.
    ...(process.env.E2E_BROWSER ? { channel: process.env.E2E_BROWSER } : {}),
  },
  webServer: [
    { command: 'node startApi.mjs', url: `${apiOrigin}/health`, timeout: 120_000, reuseExistingServer: false },
    { command: 'node startWebsite.mjs', url: webOrigin, timeout: 180_000, reuseExistingServer: false },
  ],
});
