import { defineConfig, devices } from "@playwright/test";

// Runs against the production build (`npm run build` first), because the service
// worker (offline, share into the app) only runs there. Uses the installed Google
// Chrome unless PW_CHANNEL says otherwise ("" = Playwright's own Chromium).
const channel = process.env.PW_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30000,
  fullyParallel: false,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:4317",
    ...devices["Pixel 7"],
    ...(channel ? { channel } : {}),
    serviceWorkers: "allow",
  },
  webServer: {
    command: "npx vite preview",
    url: "http://localhost:4317",
    reuseExistingServer: false,
  },
});
