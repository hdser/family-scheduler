import { defineConfig, devices } from '@playwright/test';
import { origin } from './spark-emulators.js';

export default defineConfig({
  testDir: '.',
  testMatch: ['spark-phone.spec.js', 'private-*-phone.spec.js', 'desktop-upgrade.spec.js'],
  outputDir: '../test-results/spark',
  workers: 1,
  timeout: 120_000,
  use: {
    ...devices['Pixel 7'],
    baseURL: origin,
    channel: process.env.TS_CHROME_CHANNEL || undefined,
    actionTimeout: 12_000,
    trace: 'retain-on-failure',
  },
});
