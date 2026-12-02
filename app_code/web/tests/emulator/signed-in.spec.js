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
  if (process.env.SHOW_CONSOLE) page.on("console", (m) => console.log(`[browser] ${m.text()}`));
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

test("the sample family: reminders are planned, and an answer is saved and survives a reload", async ({ page, request }) => {
  await signIn(page, "Robin");
  await startSample(page);
  // The board's changes reach the server's trigger, which plans the household's reminders.
  const fidNow = await familyOf(request, "Robin");
  await expect
    .poll(async () => ((await get(request, "reminders")).documents || []).filter((d) => field(d, "fid") === fidNow).length, { timeout: 30000 })
    .toBeGreaterThan(0);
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
  await expect(page.locator("#fts-banner")).toHaveText("Offline · 1 change waiting to sync");
  expect(field(await get(request, `families/${fid}/events/ev-20261017-northside-cup`), "attend")).toBeUndefined();

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => field(await get(request, `families/${fid}/events/ev-20261017-northside-cup`), "attend"), { timeout: 20000 }).toBe("maybe");
  await expect(page.locator("#fts-banner")).toBeHidden({ timeout: 20000 }); // nothing left waiting
});

// Robin sets up the household (with a first event) and invites Sam, who signs in on another phone.
async function twoParents(page, browser, firstEvent = "Football match") {
  // No share sheet in the test browser: the link is shown instead.
  await page.addInitScript(() => {
    delete Navigator.prototype.share;
  });
  await signIn(page, "Robin Lindqvist");
  await setUpHousehold(page, "The Lindqvists", ["Alva"]);
  await expect(page.locator("#a-title")).toBeVisible({ timeout: 20000 });
  if (firstEvent) {
    await page.locator("#a-title").fill(firstEvent);
    await page.locator("#a-save").click();
    await expect(page.getByRole("dialog")).toContainText("It's on the board", { timeout: 10000 });
  }
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Invite a parent" }).click();
  const link = page.locator("[data-invite-link]");
  await expect(link).toHaveText(/\/\?invite=[A-Z0-9]{10}$/, { timeout: 20000 });
  const url = await link.textContent();
  await page.keyboard.press("Escape");

  const other = await browser.newContext();
  const sam = await other.newPage();
  await signIn(sam, "Sam Lindqvist", url.replace(/^https?:\/\/[^/]+/, ""));
  await expect(sam.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible({ timeout: 20000 });
  return { sam, other };
}

test("inviting the other parent: they open the link, sign in and share the board", async ({ page, browser }) => {
  const { sam, other } = await twoParents(page, browser, null);
  await expect(sam.locator(".brand div span")).toHaveText("Alva");
  await sam.getByRole("button", { name: "Account and settings" }).click();
  const settings = sam.getByRole("dialog");
  await expect(settings.locator("[data-members]")).toContainText("Robin Lindqvist");
  await expect(settings.locator("[data-members]")).toContainText("Sam Lindqvist (you)");
  await expect(settings.locator("[data-members]")).toContainText("parent");
  await expect(settings.locator("[data-pid] [data-name]")).toHaveCount(3); // Alva, Robin, and Sam's own person
  await other.close();
});

test("two parents change the same event while both are offline: both changes are kept", async ({ page, browser, context, request }) => {
  const { sam, other } = await twoParents(page, browser);
  const fid = await familyOf(request, "Robin Lindqvist");
  const ev = (await get(request, `families/${fid}/events`)).documents[0];
  const id = ev.name.split("/").pop();

  await context.setOffline(true);
  await other.setOffline(true);

  // Robin answers Going.
  await page.goto(`/#event=${id}`);
  await page.getByRole("dialog").locator('[data-att="going"]').click();
  await expect(page.getByRole("dialog")).toContainText("Going · answered by Robin");
  await expect(page.locator("#fts-banner")).toContainText(/Offline|change/);

  // Sam adds a note to the same event.
  await sam.goto(`/#event=${id}`);
  await sam.getByRole("dialog").getByRole("button", { name: "Edit" }).click();
  await sam.locator("#a-notes").fill("Bring shin pads");
  await sam.locator("#a-save").click();

  // Nothing has reached the server yet.
  expect(field(await get(request, `families/${fid}/events/${id}`), "attend")).toBeUndefined();

  await context.setOffline(false);
  await other.setOffline(false);
  await expect
    .poll(async () => {
      const d = await get(request, `families/${fid}/events/${id}`);
      return [field(d, "attend"), field(d, "notes"), field(d, "attendBy")];
    }, { timeout: 30000 })
    .toEqual(["going", "Bring shin pads", "robin"]);

  // And each phone sees the other's change, with who answered.
  await sam.goto(`/?again=1#event=${id}`);
  await expect(sam.getByRole("dialog")).toContainText("Going · answered by Robin", { timeout: 20000 });
  await other.close();
});

test("signing out removes the household's data from the phone", async ({ page }) => {
  await signIn(page, "Robin");
  await startSample(page);
  const before = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(before.some((n) => n.startsWith("firestore/"))).toBe(true);

  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible({ timeout: 20000 });
  const after = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(after.filter((n) => n.startsWith("firestore/"))).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("teamsheet-ui"))).toBeNull();
});

test("a private calendar link for the family: calendar apps can read it until it is stopped", async ({ page, request }) => {
  await signIn(page, "Robin");
  await startSample(page);
  await page.getByRole("button", { name: "Account and settings" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Add the family calendar" }).click();
  const link = sheet.locator("[data-feed-link] .fts-link");
  await expect(link).toHaveText(/\/api\/ics\/[A-Za-z0-9]+\.[A-Za-z0-9_-]+\.ics$/, { timeout: 20000 });
  await expect(sheet.getByRole("link", { name: "Add to Google Calendar" })).toHaveAttribute("href", /calendar\.google\.com.*cid=webcal/);
  const token = (await link.textContent()).split("/api/ics/")[1];

  // In production Hosting forwards /api/ to the function; here we call the emulated function.
  const feedUrl = `http://127.0.0.1:5001/demo-teamsheet/europe-west1/api/ics/${token}`;
  const res = await request.get(feedUrl);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/calendar");
  const ics = await res.text();
  expect(ics).toContain("BEGIN:VCALENDAR");
  expect(ics).toMatch(/SUMMARY:Alva · /);

  await expect(sheet.locator("[data-feeds]")).toContainText("Family");
  await sheet.locator("[data-feeds]").getByRole("button", { name: "Stop sharing" }).click();
  await expect(sheet.locator("[data-feeds]")).not.toContainText("Family", { timeout: 20000 });
  expect((await request.get(feedUrl)).status()).toBe(404);
});

// The functions emulator answers reading requests with a stand-in for Claude
// (functions/src/claude-stand-in.js), so these run without an API key.
import { createHmac } from "node:crypto";
import fs from "node:fs";

const intakeSecret = () =>
  /INTAKE_SECRET=(.*)/.exec(fs.readFileSync(new URL("../../../functions/.secret.local", import.meta.url), "utf8"))[1].trim();
async function sendEmail(request, { to, from, subject, text, id }) {
  const raw = `From: ${from}\r\nTo: ${to}\r\nSubject: ${subject}\r\nMessage-ID: <${id}@mail>\r\nDate: Wed, 2 Dec 2026 10:00:00 +0100\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`;
  const body = JSON.stringify({ to, from, raw: Buffer.from(raw).toString("base64") });
  return request.post("http://127.0.0.1:5001/demo-teamsheet/europe-west1/api/intake", {
    data: body,
    headers: { "content-type": "application/json", "x-teamsheet-signature": createHmac("sha256", intakeSecret()).update(body).digest("hex") },
  });
}

test("fill in from a message: the server reads it and the form is filled in", async ({ page, request }) => {
  await signIn(page, "Robin");
  await setUpHousehold(page, "The Lindqvists", ["Alva"]);
  await expect(page.locator("#a-paste")).toBeVisible({ timeout: 20000 });
  await page.locator("#a-paste").fill("Maja's birthday party\nSaturday at Maja's");
  await page.locator("#a-fill").click();
  await expect(page.locator("#a-title")).toHaveValue("Maja's birthday party", { timeout: 20000 });
  await page.locator("#a-save").click();
  const fid = await familyOf(request, "Robin");
  await expect.poll(async () => ((await get(request, `families/${fid}/events`)).documents || []).map((d) => field(d, "title"))).toEqual(["Maja's birthday party"]);
});

test("email: a parent's forward goes on the board; a stranger's waits for review; Gmail's confirmation shows", async ({ page, request }) => {
  await signIn(page, "Robin Lindqvist");
  await setUpHousehold(page, "The Lindqvists", ["Alva"]);
  await expect(page.locator("#a-title")).toBeVisible({ timeout: 20000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account and settings" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Get an address" }).click();
  await expect(page.getByRole("heading", { name: "Today", exact: true, level: 1 })).toBeVisible({ timeout: 20000 }); // reloaded
  await page.getByRole("button", { name: "Account and settings" }).click();
  const address = (await page.getByRole("dialog").locator("[data-forward]").textContent()).trim();
  expect(address).toMatch(/^lindqvists-[a-z0-9]{6}@in\.teamsheet\.test$/);
  await page.keyboard.press("Escape");
  const fid = await familyOf(request, "Robin Lindqvist");

  // From Robin (a parent here): applied straight away.
  let res = await sendEmail(request, { to: address, from: "robin.lindqvist@example.com", subject: "Fwd: Autumn Cup", text: "Autumn Cup call-up", id: "e1" });
  expect(res.status()).toBe(200);
  expect((await res.json()).applied).toBe(1);
  await expect.poll(async () => ((await get(request, `families/${fid}/events`)).documents || []).map((d) => field(d, "title"))).toEqual(["Autumn Cup call-up"]);

  // From someone else: waits under "From email".
  const later = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  res = await sendEmail(request, { to: address, from: "someone@else.example", subject: "Party", text: `Pizza party ${later}`, id: "e2" });
  expect((await res.json()).review).toBe(1);
  await expect(page.locator("#fts-banner")).toContainText("1 thing from email to check", { timeout: 20000 });
  await page.locator("#fts-banner [data-review]").click();
  await expect(page.getByRole("dialog")).toContainText("Add: Pizza party");
  await expect(page.getByRole("dialog")).toContainText("isn't on your trusted list");
  await page.getByRole("dialog").getByRole("button", { name: "Apply" }).click();
  await expect.poll(async () => ((await get(request, `families/${fid}/events`)).documents || []).map((d) => field(d, "title")).sort()).toEqual([
    "Autumn Cup call-up",
    "Pizza party",
  ]);
  await expect(page.locator("#fts-banner")).not.toContainText("from email", { timeout: 20000 });

  // An address nobody uses is refused; a bad signature is refused.
  res = await sendEmail(request, { to: "nobody-zzzzzz@in.teamsheet.test", from: "a@b.c", subject: "x", text: "x", id: "e3" });
  expect(res.status()).toBe(404);
  const bad = await request.post("http://127.0.0.1:5001/demo-teamsheet/europe-west1/api/intake", { data: "{}", headers: { "content-type": "application/json", "x-teamsheet-signature": "00" } });
  expect(bad.status()).toBe(401);

  // Gmail's forwarding confirmation appears in Settings.
  await sendEmail(request, {
    to: address,
    from: "forwarding-noreply@google.com",
    subject: "(#987654321) Gmail Forwarding Confirmation - Receive Mail from robin.lindqvist@example.com",
    text: "Confirmation code: 987654321\r\nhttps://mail-settings.google.com/mail/vf-test-link",
    id: "e4",
  });
  await page.getByRole("button", { name: "Account and settings" }).click();
  await expect(page.getByRole("dialog").locator("[data-gmail]")).toContainText("987654321", { timeout: 20000 });
});

test("a one-day school import is added next to the weekly timetable, never replacing it", async ({ page, request }) => {
  await signIn(page, "Robin");
  await startSample(page);
  const fid = await familyOf(request, "Robin");
  const weekly = async () => ((await get(request, `families/${fid}/timetable`)).documents || []).filter((d) => field(d, "person") === "alva" && !field(d, "date")).length;
  const before = await weekly();
  expect(before).toBeGreaterThan(0);

  await page.goto("/#timetable");
  await page.getByRole("button", { name: "Add slots" }).click();
  const day = new Date(Date.now() + 8 * 86400000).toISOString().slice(0, 10);
  await page.locator("#i-text").fill(`Class party ${day}`);
  await page.getByRole("button", { name: "Read it" }).click();
  await expect(page.locator(".imp-row")).toHaveCount(1, { timeout: 20000 });
  await expect(page.locator("#i-replace")).toHaveCount(0); // no "replace the weekly slots" for a dated item
  await page.getByRole("button", { name: /Save 1/ }).click();

  await expect
    .poll(async () => ((await get(request, `families/${fid}/timetable`)).documents || []).filter((d) => field(d, "date") === day).length, { timeout: 20000 })
    .toBe(1);
  expect(await weekly()).toBe(before);
});

test("your data: download everything, then delete the account and its household", async ({ page, request }) => {
  await signIn(page, "Sam Lindqvist");
  await startSample(page);
  const fid = await familyOf(request, "Sam Lindqvist");

  await page.getByRole("button", { name: "Account and settings" }).click();
  const sheet = page.getByRole("dialog");
  const [download] = await Promise.all([page.waitForEvent("download"), sheet.getByRole("button", { name: "Download everything" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^team-sheet-.+-\d{4}-\d{2}-\d{2}\.json$/);
  const saved = JSON.parse(fs.readFileSync(await download.path(), "utf8"));
  expect(saved.format).toBe("team-sheet-household");
  expect(Object.keys(saved.board.events).length).toBeGreaterThan(0);
  expect(saved.members.map((m) => m.role)).toEqual(["owner"]);

  // Nobody else can take the household over, so the app says it goes too, before anything happens.
  await sheet.getByRole("button", { name: "Delete my account" }).click();
  await expect(sheet.locator("[data-danger]")).toContainText("is deleted with everything on it");
  expect((await get(request, `families/${fid}`)).fields).toBeTruthy();
  await sheet.locator("[data-danger]").getByRole("button", { name: "Delete my account" }).click();

  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible({ timeout: 20000 });
  expect((await get(request, `families/${fid}`)).error?.code).toBe(404);
  expect((await get(request, "users")).documents || []).toEqual([]);
  const accounts = await (await request.post("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-teamsheet/accounts:query", { headers: ADMIN, data: {} })).json();
  expect(accounts.userInfo || []).toEqual([]);
  // The sign-in screen links the terms and privacy pages.
  await expect(page.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/privacy.html");
});

test("deleting the household: only after typing its name; the owner starts over", async ({ page, request }) => {
  await signIn(page, "Kim");
  await startSample(page);
  const fid = await familyOf(request, "Kim");
  const name = field(await get(request, `families/${fid}`), "name");

  await page.getByRole("button", { name: "Account and settings" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Delete the household" }).click();
  await sheet.getByLabel("Type the household's name to confirm").fill("not it");
  await sheet.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(page.locator("#toastRoot .toast")).toContainText("Type the household's name");
  expect((await get(request, `families/${fid}`)).fields).toBeTruthy();

  await sheet.getByLabel("Type the household's name to confirm").fill(name);
  await sheet.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(page.getByRole("heading", { name: "Set up your family" })).toBeVisible({ timeout: 20000 });
  expect((await get(request, `families/${fid}`)).error?.code).toBe(404);
});
