// The signed-in app on the local emulators (auth, Firestore, functions):
// first run (set up a household, add the first event), the board on the real database
// (answers saved, offline changes syncing later), and inviting the other parent.

import { expect, test } from "@playwright/test";

const FIRESTORE = "http://127.0.0.1:8085/v1/projects/demo-teamsheet/databases/(default)/documents";
const ADMIN = { Authorization: "Bearer owner" }; // the emulator's rules bypass

// Each test starts with no accounts and an empty database.
test.beforeEach(async ({ request }) => {
  await request.delete("http://127.0.0.1:9099/emulator/v1/projects/demo-teamsheet/accounts");
  await request.delete("http://127.0.0.1:8085/emulator/v1/projects/demo-teamsheet/databases/(default)/documents");
});

async function signIn(page, name, url = "/") {
  await page.goto(url);
  const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Continue with Google" }).click()]);
  // The auth emulator's stand-in for Google's account chooser. Its button does nothing
  // until the page's script has started, so click until the form opens.
  await popup.waitForLoadState("load");
  await expect(async () => {
    await popup.getByText("Add new account").click();
    await expect(popup.locator("#display-name-input")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 20000 });
  await popup.locator("#display-name-input").fill(name);
  await popup.locator("#email-input").fill(`${name.toLowerCase().replace(/\s+/g, ".")}@example.com`);
  await popup.locator("#sign-in").click();
}

async function setUpHousehold(page, name, kids) {
  await expect(page.getByRole("heading", { name: "Set up your family" })).toBeVisible({ timeout: 20000 });
  await page.getByLabel("Household name").fill(name);
  for (const kid of kids) {
    await page.getByPlaceholder("A child's first name").fill(kid);
    await page.getByRole("button", { name: "Add", exact: true }).click();
  }
  await page.getByRole("button", { name: "Create our board" }).click();
}

async function startSample(page) {
  await page.getByRole("link", { name: "Start with a sample family instead" }).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible({ timeout: 20000 });
}

async function get(request, path) {
  return (await request.get(`${FIRESTORE}/${path}`, { headers: ADMIN })).json();
}
async function familyOf(request, uidName) {
  const users = await get(request, "users");
  const u = users.documents.find((d) => d.fields.name?.stringValue === uidName) || users.documents.at(-1);
  return u.fields.defaultFamilyId.stringValue;
}
const field = (doc, f) => doc.fields?.[f]?.stringValue;

test("first run: set up a household, add the first event, then reminders and inviting are offered", async ({ page, request }) => {
  await signIn(page, "Robin Lindqvist");
  await setUpHousehold(page, "The Lindqvists", ["Alva", "Theo"]);

  // Straight into adding the first event, for the kids just named.
  await expect(page.locator("#a-title")).toBeVisible({ timeout: 20000 });
  await expect(page.locator("#a-kid option")).toHaveText(["Alva", "Theo", "Both / family"]);
  await page.locator("#a-title").fill("Maja's birthday party");
  await page.locator("#a-kid").selectOption("alva");
  await page.locator("#a-save").click();

  const fid = await familyOf(request, "Robin Lindqvist");
  await expect.poll(async () => ((await get(request, `families/${fid}/events`)).documents || []).map((d) => field(d, "title"))).toEqual([
    "Maja's birthday party",
  ]);
  const people = (await get(request, `families/${fid}/people`)).documents.map((d) => `${field(d, "kind")}:${field(d, "name")}`);
  expect(people.sort()).toEqual(["adult:Robin", "kid:Alva", "kid:Theo"]);
  expect(field(await get(request, `families/${fid}`), "name")).toBe("The Lindqvists");

  // Only now: reminders and the other parent.
  await expect(page.getByRole("dialog")).toContainText("It's on the board", { timeout: 10000 });
  await expect(page.getByRole("dialog")).toContainText("Invite a parent");
});

test("the sample family: an answer is saved and survives a reload", async ({ page, request }) => {
  await signIn(page, "Robin");
  await startSample(page);
  await page.goto("/#event=ev-20261017-northside-cup");
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Autumn Cup");
  await sheet.locator('[data-att="going"]').click();
  const fid = await familyOf(request, "Robin");
  await expect.poll(async () => field(await get(request, `families/${fid}/events/ev-20261017-northside-cup`), "attend")).toBe("going");

  await page.reload();
  await page.goto("/#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog").locator('[data-att="going"]')).toHaveAttribute("aria-pressed", "true");
});

test("a change made offline is kept and syncs when back online", async ({ page, request, context }) => {
  await signIn(page, "Sam");
  await startSample(page);
  await page.goto("/#event=ev-20261017-northside-cup");
  await expect(page.getByRole("dialog")).toContainText("Autumn Cup");
  const fid = await familyOf(request, "Sam");

  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator("#fts-banner")).toHaveText(/Offline/);
  await page.getByRole("dialog").locator('[data-att="maybe"]').click();
  await expect(page.getByRole("dialog").locator('[data-att="maybe"]')).toHaveAttribute("aria-pressed", "true");
  expect(field(await get(request, `families/${fid}/events/ev-20261017-northside-cup`), "attend")).toBeUndefined();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => field(await get(request, `families/${fid}/events/ev-20261017-northside-cup`), "attend"), { timeout: 20000 }).toBe("maybe");
});

test("inviting the other parent: they open the link, sign in and share the board", async ({ page, browser }) => {
  // No share sheet in the test browser: the link is shown instead.
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
  });
  await signIn(page, "Robin Lindqvist");
  await setUpHousehold(page, "The Lindqvists", ["Alva"]);
  await expect(page.locator("#a-title")).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Invite a parent" }).click();
  const link = page.locator("[data-invite-link]");
  await expect(link).toHaveText(/\/\?invite=[A-Z0-9]{10}$/, { timeout: 20000 });
  const url = await link.textContent();

  const other = await browser.newContext();
  const sam = await other.newPage();
  await signIn(sam, "Sam Lindqvist", url.replace(/^https?:\/\/[^/]+/, ""));
  await expect(sam.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible({ timeout: 20000 });
  await expect(sam.locator(".brand div span")).toHaveText("Alva");
  await sam.getByRole("button", { name: "Account and settings" }).click();
  const settings = sam.getByRole("dialog");
  await expect(settings.locator("[data-members]")).toContainText("Robin Lindqvist");
  await expect(settings.locator("[data-members]")).toContainText("Sam Lindqvist (you)");
  await expect(settings.locator("[data-members]")).toContainText("parent");
  await expect(settings.locator("[data-pid] [data-name]")).toHaveCount(3); // Alva, Robin, and Sam's own person
  await other.close();
});
