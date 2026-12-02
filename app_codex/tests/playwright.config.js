import { defineConfig, devices } from '@playwright/test';
const baseURL = process.env.TS_TEST_URL || 'http://127.0.0.1:4173';
export default defineConfig({
  testDir: '.',
  testMatch: process.env.RUN_HOUSEHOLD_PHONE === '1' ? 'household-phone.spec.js' : 'phone.spec.js',
  fullyParallel: true,
  workers: 2,
  timeout: 30000,
  use: {
    ...devices['Pixel 7'],
    baseURL,
    channel: process.env.TS_CHROME_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: process.env.TS_TEST_URL
    ? undefined
    : {
        command: 'npm run dev',
        cwd: new URL('../', import.meta.url).pathname,
        url: baseURL,
        reuseExistingServer: true,
      },
});
