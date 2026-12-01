// The board follows the household's time zone, not the phone's: a parent travelling (or a
// phone set to another zone) still sees the household's today, countdowns and calendar times.

import { expect, test } from "@playwright/test";

test.use({ timezoneId: "America/New_York" });

// 23:30 UTC: already Thursday 00:30 in Stockholm, still Wednesday 18:30 in New York.
const MOMENT = new Date("2026-12-02T23:30:00Z");

test("today is the household's today", async ({ page }) => {
  await page.clock.setFixedTime(MOMENT);
  await page.goto("/");
  const sub = page.locator(".topbar .sub").first();
  await expect(sub).toContainText("Thu 3 Dec");
});

test("a household in New York sees New York's today", async ({ page }) => {
  await page.clock.setFixedTime(MOMENT);
  await page.addInitScript(() => {
    window.__demoSetup = ({ house, data }) => ({ house: { ...house, timezone: "America/New_York" }, data });
  });
  await page.goto("/");
  await expect(page.locator(".topbar .sub").first()).toContainText("Wed 2 Dec");
});

test("a calendar file uses the household's time zone", async ({ page }) => {
  await page.clock.setFixedTime(MOMENT);
  await page.goto("/#event=ev-20261017-northside-cup");
  const download = page.waitForEvent("download");
  await page.getByRole("dialog").getByRole("button", { name: /\.ics file/ }).click();
  const file = await (await download).path();
  const text = (await import("node:fs")).readFileSync(file, "utf8");
  expect(text).toContain("DTSTART;TZID=Europe/Stockholm:");
  expect(text).toContain("X-WR-TIMEZONE:Europe/Stockholm");
});
