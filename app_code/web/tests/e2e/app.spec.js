// The phone experience on the sample board (no account): the board runs inside the app,
// links from the widget and notifications open the right item, Android shares land in
// the add sheet, and the app opens offline.

import { expect, test } from "@playwright/test";

const thisWeekday = (isoDay) => {
  // The sample board is moved onto the current week; find this week's date for a weekday (1 = Monday).
  const d = new Date();
  const dow = d.getDay() || 7;
  d.setDate(d.getDate() + (isoDay - dow));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

async function controlled(page) {
  await page.goto("/");
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready) && true);
  await page.reload();
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

test("the sample board opens on a phone", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible();
  await expect(page.locator("#fts-banner")).toHaveText(/Sample board/);
  await expect(page.getByRole("button", { name: "Account and settings" })).toBeVisible();
});

test("the settings sheet opens from the account button", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Account and settings" }).click();
  await expect(page.getByRole("dialog")).toContainText("Home-screen widget");
  await expect(page.getByRole("dialog")).toContainText("Appearance");
});

test("a widget or notification link opens the event", async ({ page }) => {
  await page.goto("/#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog")).toContainText("Autumn Cup");
  await expect(page).toHaveURL(/\/$/);
});

test("a widget link opens a weekly session on its date", async ({ page }) => {
  await page.goto(`/#routine=r-northside-tue@${thisWeekday(2)}`);
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("the back gesture closes a sheet and stays in the app", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible();
  await page.goto("/#todos");
  await page.getByRole("button", { name: "Account and settings" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "To-dos" })).toBeVisible();
  // Closing with the × doesn't leave an extra step behind: back then goes to the previous view.
  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForFunction(() => !history.state?.sheet);
  await expect(page).toHaveURL(/#todos$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
});

test("who is at work during an activity shows in its sheet, not only on hover", async ({ page }) => {
  await page.addInitScript(() => {
    window.__demoSetup = ({ house, data }) => {
      data.timetable["tt-sam-work"] = { person: "sam", kind: "work", label: "Work", day: 2, start: "12:00", end: "18:00" };
      return { house, data };
    };
  });
  await page.goto(`/#routine=r-northside-tue@${thisWeekday(2)}`);
  await expect(page.getByRole("dialog")).toContainText("Sam at work 12:00–18:00");
});

test("#add opens the add sheet", async ({ page }) => {
  await page.goto("/#add");
  await expect(page.locator("#a-paste")).toBeVisible();
});

test("sharing a screenshot and text from another app opens them in the add sheet", async ({ page }) => {
  await controlled(page);
  // What Android does on "Share → Team Sheet": a multipart POST to the manifest's share_target.
  await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 40 });
    canvas.getContext("2d").fillRect(0, 0, 20, 20);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
    const form = Object.assign(document.createElement("form"), { method: "POST", action: "/share", enctype: "multipart/form-data" });
    const text = Object.assign(document.createElement("input"), { name: "text", value: "Party at Maja's on Saturday 14:00" });
    const file = Object.assign(document.createElement("input"), { type: "file", name: "media" });
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "invite.png", { type: "image/png" }));
    file.files = dt.files;
    form.append(text, file);
    document.body.append(form);
    form.submit();
  });
  await expect(page.locator("#a-paste")).toHaveValue("Party at Maja's on Saturday 14:00");
  await expect(page.locator("#a-files")).toContainText(/invite|Shared|1/);
  await expect(page).not.toHaveURL(/share=/);
  // On the sample board there is no server to read it, and the app says so.
  await expect(page.locator("#toastRoot")).toContainText("needs an account");
  // The shared items are removed once opened.
  expect(await page.evaluate(async () => (await (await caches.open("share-inbox")).keys()).length)).toBe(0);
});

test("shared while offline: kept, and read once back online", async ({ page, context }) => {
  await controlled(page);
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await page.evaluate(() => {
    const form = Object.assign(document.createElement("form"), { method: "POST", action: "/share", enctype: "multipart/form-data" });
    form.append(Object.assign(document.createElement("input"), { name: "text", value: "Training moved to 18:00 on Thursday" }));
    document.body.append(form);
    form.submit();
  });
  await expect(page.locator("#a-paste")).toHaveValue("Training moved to 18:00 on Thursday");
  await expect(page.locator("#fts-banner")).toContainText("1 shared item to read later");
  // Closing the form doesn't lose it.
  await page.keyboard.press("Escape");
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("#fts-banner")).toContainText("1 shared item waiting");
  await page.locator("#fts-banner [data-read-shares]").click();
  await expect(page.locator("#a-paste")).toHaveValue("Training moved to 18:00 on Thursday");
  // Reading it now (the sample board has no server, and says so) takes it out of the inbox.
  await expect(page.locator("#toastRoot")).toContainText("needs an account");
  await expect(page.locator("#fts-banner")).not.toContainText("shared item");
});

test("the app opens offline once it has been visited", async ({ page, context }) => {
  await controlled(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible();
  await expect(page.locator("#fts-banner")).toHaveText(/Offline/);
  await context.setOffline(false);
});

test("the manifest makes it installable and a share target", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest.display).toBe("standalone");
  expect(manifest.share_target.action).toBe("/share");
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
});
