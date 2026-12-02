// The page as the demo Android app runs it: the app offers window.TeamSheetNative (here a
// stand-in), edits stay on the phone, the Today widget gets the agenda, and shares arrive
// through window.__teamsheetShare.

import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.TeamSheetNative = { saveAgenda: (json) => (window.__agenda = JSON.parse(json)) };
  });
});

const today = (page) => page.getByRole("heading", { name: "Today", exact: true, level: 1 });

test("the widget gets the agenda, with names and links", async ({ page }) => {
  await page.goto("/");
  await expect(today(page)).toBeVisible();
  await expect(page.locator("#fts-banner")).toHaveText("Sample family · edits stay on this phone");
  await expect.poll(() => page.evaluate(() => window.__agenda?.items?.length || 0)).toBeGreaterThan(0);
  const feed = await page.evaluate(() => window.__agenda);
  expect(feed.household).toBe("Lindqvist Team Sheet");
  expect(feed.items[0].who).toMatch(/Alva|Theo|Family/);
  expect(feed.items[0].link).toMatch(/^#(event|routine)=/);
  // No service worker inside the app: its files are already on the phone.
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
});

test("an answer stays after the app is closed and opened again; Start over resets", async ({ page }) => {
  await page.goto("/#event=ev-20261017-northside-cup");
  await page.getByRole("dialog").locator('[data-att="going"]').click();
  await page.waitForTimeout(400); // saved after a short pause
  await page.goto("/?again=1#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog").locator('[data-att="going"]')).toHaveAttribute("aria-pressed", "true");

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start over with the sample family" }).click();
  await expect(today(page)).toBeVisible();
  await page.goto("/?again=2#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog").locator('[data-att="going"]')).toHaveAttribute("aria-pressed", "false");
});

test("Share → Team Sheet from another app opens the add sheet", async ({ page }) => {
  await page.goto("/");
  await expect(today(page)).toBeVisible();
  await page.evaluate(() => window.__teamsheetShare({ text: "Party at Maja's on Saturday 14:00", files: [] }));
  await expect(page.locator("#a-paste")).toHaveValue("Party at Maja's on Saturday 14:00");
});
