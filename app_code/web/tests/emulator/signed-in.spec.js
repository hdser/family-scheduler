// A new person signs in, gets a household, and the board runs on the real database:
// answers are saved, survive a reload, and a change made offline syncs when back online.

import { expect, test } from "@playwright/test";

const FIRESTORE = "http://127.0.0.1:8085/v1/projects/demo-teamsheet/databases/(default)/documents";
const ADMIN = { Authorization: "Bearer owner" }; // the emulator's rules bypass

// Each test starts with no accounts and an empty database.
test.beforeEach(async ({ request }) => {
  await request.delete("http://127.0.0.1:9099/emulator/v1/projects/demo-teamsheet/accounts");
  await request.delete("http://127.0.0.1:8085/emulator/v1/projects/demo-teamsheet/databases/(default)/documents");
});

async function signIn(page, name) {
  await page.goto("/");
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Continue with Google" }).click()]);
  // The auth emulator's stand-in for Google's account chooser. Its button does nothing
  // until the page's script has started, so click until the form opens.
  await popup.waitForLoadState("load");
  await expect(async () => {
    await popup.getByText("Add new account").click();
    await expect(popup.locator("#display-name-input")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await popup.locator("#display-name-input").fill(name);
  await popup.locator("#email-input").fill(`${name.toLowerCase()}@example.com`);
  await popup.locator("#sign-in").click();
  await expect(page.getByRole("heading", { name: "Up next" })).toBeVisible({ timeout: 20000 });
}

async function readEvent(request, eventId) {
  const users = await (await request.get(`${FIRESTORE}/users`, { headers: ADMIN })).json();
  const fid = users.documents.at(-1).fields.defaultFamilyId.stringValue;
  const res = await request.get(`${FIRESTORE}/families/${fid}/events/${eventId}`, { headers: ADMIN });
  return (await res.json()).fields || {};
}

test("sign in, get a household, and change the board", async ({ page, request }) => {
  await signIn(page, "Robin");
  await expect(page.getByRole("button", { name: "Account and settings" })).toHaveText("R");

  // The sample household's events are in Firestore, and an answer is saved there.
  await page.goto("/#event=ev-20261017-northside-cup");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Autumn Cup");
  await sheet.locator('[data-att="going"]').click();
  await expect.poll(async () => (await readEvent(request, "ev-20261017-northside-cup")).attend?.stringValue).toBe("going");

  // A reload comes back signed in, with the answer.
  await page.reload();
  await page.goto("/#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog").locator('[data-att="going"]')).toHaveAttribute("aria-pressed", "true");
});

test("a change made offline is kept and syncs when back online", async ({ page, request, context }) => {
  await signIn(page, "Sam");
  await page.goto("/#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog")).toContainText("Autumn Cup");

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator("#fts-banner")).toHaveText(/Offline/);
  await page.getByRole("dialog").locator('[data-att="maybe"]').click();
  await expect(page.getByRole("dialog").locator('[data-att="maybe"]')).toHaveAttribute("aria-pressed", "true");
  expect((await readEvent(request, "ev-20261017-northside-cup")).attend?.stringValue).toBeUndefined();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await readEvent(request, "ev-20261017-northside-cup")).attend?.stringValue, { timeout: 20000 }).toBe("maybe");
});
