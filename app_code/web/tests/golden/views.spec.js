// Every view of the sample board on a phone and a desktop, light and dark, at a fixed time.
//   npm run build && npx playwright test -c playwright.golden.config.js --update-snapshots   (reference)
//   npm run build && npx playwright test -c playwright.golden.config.js                      (compare)

import { expect, test } from "@playwright/test";

const NOW = new Date("2026-12-02T09:30:00+01:00"); // a Wednesday
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const DESKTOP = { width: 1280, height: 860, isMobile: false, hasTouch: false, deviceScaleFactor: 1 };

const VIEWS = [
  ["overview", "#overview"],
  ["day", "#cal"],
  ["week", "#week"],
  ["month", "#calendar"],
  ["timetable", "#timetable"],
  ["todos", "#todos"],
  ["agenda", "#agenda"],
  ["clubs", "#clubs"],
  ["event", "#event=ev-20261017-northside-cup"],
  ["add", "#add"],
];

const CASES = [];
for (const [name, hash] of VIEWS) {
  CASES.push({ id: `phone-${name}`, device: PHONE, hash, scheme: "light" });
  CASES.push({ id: `desktop-${name}`, device: DESKTOP, hash, scheme: "light" });
}
for (const name of ["overview", "month", "timetable", "event"]) {
  const hash = VIEWS.find((v) => v[0] === name)[1];
  CASES.push({ id: `phone-${name}-dark`, device: PHONE, hash, scheme: "dark" });
  CASES.push({ id: `desktop-${name}-dark`, device: DESKTOP, hash, scheme: "dark" });
}

for (const c of CASES) {
  test(c.id, async ({ browser }) => {
    const { width, height, ...device } = c.device;
    const context = await browser.newContext({ ...device, viewport: { width, height }, colorScheme: c.scheme });
    const page = await context.newPage();
    // Web fonts come from the network; leave them out so the comparison is stable.
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.clock.setFixedTime(NOW);
    await page.goto(`/${c.hash}`);
    await expect(page.locator(".skeleton")).toHaveCount(0);
    if (c.hash.startsWith("#event") || c.hash === "#add") await expect(page.locator(".drawer")).toBeVisible();
    await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot(`${c.id}.png`, { fullPage: true });
    await context.close();
  });
}
