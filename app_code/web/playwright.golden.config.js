import { defineConfig } from "@playwright/test";

// Pixel comparisons of every view of the sample board, used while restructuring the
// board: take the reference once (`--update-snapshots`) before a change, then every
// step must match it. References depend on the machine's fonts, so they are kept out
// of git (tests/golden/__screens__/) and not run in CI.
const channel = process.env.PW_CHANNEL ?? "chrome";

export default defineConfig({
  testDir: "tests/golden",
  snapshotPathTemplate: "tests/golden/__screens__/{arg}{ext}",
  timeout: 30000,
  fullyParallel: true,
  reporter: "list",
  expect: { toHaveScreenshot: { maxDiffPixels: 0, animations: "disabled", caret: "hide" } },
  use: {
    baseURL: "http://localhost:4317",
    ...(channel ? { channel } : {}),
    timezoneId: "Europe/Stockholm",
    locale: "en-GB",
    serviceWorkers: "block",
  },
  webServer: {
    command: "npx vite preview",
    url: "http://localhost:4317",
    reuseExistingServer: false,
  },
});
