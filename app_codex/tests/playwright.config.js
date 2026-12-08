import { defineConfig, devices } from '@playwright/test';
const sourceDescriptions = process.env.TS_DESCRIPTION_SOURCE === '1';
const baseURL = sourceDescriptions ? 'http://127.0.0.1:4189' : process.env.TS_TEST_URL || 'http://127.0.0.1:4173';
export default defineConfig({
  testDir: '.',
  outputDir: '../test-results/' + (sourceDescriptions ? 'source' : process.env.RUN_HOUSEHOLD_PHONE === '1' ? 'household' : 'phone'),
  testMatch: process.env.RUN_HOUSEHOLD_PHONE === '1' ? 'household-phone.spec.js' : 'phone.spec.js',
  grep: sourceDescriptions ? /@description|@club-crest/ : undefined,
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  use: {
    ...devices['Pixel 7'],
    baseURL,
    // Full Chromium provides the device notification service. Headless Shell reports
    // Notification.permission as denied even after the browser grants permission.
    channel: process.env.TS_CHROME_CHANNEL || 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: !sourceDescriptions && process.env.TS_TEST_URL
    ? undefined
    : {
        command: sourceDescriptions ? 'node tests/description-server.mjs' : 'npm run dev',
        cwd: new URL('../', import.meta.url).pathname,
        url: baseURL,
        reuseExistingServer: !sourceDescriptions,
      },
});
