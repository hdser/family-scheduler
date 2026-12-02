import { defineConfig, devices } from "@playwright/test";

// The signed-in app against the local Firebase emulators (auth + Firestore).
// Run from app_code/:  npm run test:e2e:emulator
const channel = process.env.PW_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "tests/emulator",
  timeout: 60000,
  fullyParallel: false,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:5174",
    ...devices["Pixel 7"],
    ...(channel ? { channel } : {}),
  },
  webServer: {
    command: "npx vite --mode emulator --port 5174 --strictPort",
    url: "http://localhost:5174",
    reuseExistingServer: false,
  },
});
