// The board for other family sizes than the sample's two kids and two adults.

import { expect, test } from "@playwright/test";

const SHOTS = process.env.FAMILY_SHOTS; // set to a folder to keep screenshots for a look

// A fixed Tuesday noon: the sample week is moved onto this week, and Tuesday has timed
// sessions for every child, so the day view always has lanes to show.
const TUESDAY = new Date("2026-12-01T12:00:00+01:00");

async function open(page, setup, hash = "") {
  await page.clock.setFixedTime(TUESDAY);
  await page.addInitScript(setup);
  await page.goto(`/${hash}`);
  await expect(page.locator(".skeleton")).toHaveCount(0);
}

test("one kid: one lane, no kid filter needed, the kid's colour everywhere", async ({ page }) => {
  await open(page, () => {
    window.__demoSetup = ({ house, data }) => {
      house.people = house.people.filter((p) => p.id !== "theo");
      for (const col of ["events", "routine", "todos", "timetable"]) {
        for (const [id, v] of Object.entries(data[col] || {})) if (v.kid === "theo" || v.person === "theo") delete data[col][id];
      }
      return { house, data };
    };
  }, "#cal");
  await expect(page.locator(".brand div span")).toHaveText("Alva");
  await page.getByRole("button", { name: "Day", exact: true }).first().click();
  await expect(page.locator(".dlanes-h span[class^=ln]")).toHaveCount(1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/one-kid-day.png`, fullPage: true });
});

test("three kids and three adults: three lanes, three filters, new colours", async ({ page }) => {
  await open(page, () => {
    window.__demoSetup = ({ house, data }) => {
      house.people.push({ id: "ella", kind: "kid", name: "Ella", initial: "E", order: 3 });
      house.people.push({ id: "kim", kind: "adult", name: "Kim", initial: "K", order: 12 });
      // Give Ella a weekly session on every weekday at 16:00, and a party on the sample week's Saturday.
      for (let day = 1; day <= 7; day++) {
        data.routine[`r-ella-${day}`] = { kid: "ella", club: "seals", label: "Dance", day, start: "16:00", end: "17:00", place: "Studio" };
      }
      const sat = Object.values(data.events).find((e) => /T09:00/.test(e.start))?.start.slice(0, 10);
      data.events["m-ella-party"] = { title: "Ella's party", kid: "ella", kind: "social", start: `${sat}T14:00`, end: `${sat}T16:00`, status: "confirmed", source: "manual" };
      data.timetable["tt-ella-1"] = { person: "ella", kind: "school", label: "School", day: 1, start: "08:30", end: "13:30" };
      data.timetable["tt-kim-1"] = { person: "kim", kind: "work", label: "Work", day: 2, start: "09:00", end: "17:00" };
      return { house, data };
    };
  }, "#cal");
  await expect(page.locator(".brand div span")).toHaveText("Alva, Theo & Ella");
  // The kid filter offers everyone plus three kids, in one row.
  const filters = page.locator(".seg.kids button");
  await expect(filters).toHaveCount(4);
  const tops = await filters.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  // Day view: three lanes, and Ella's session is drawn in her own colour.
  await page.getByRole("button", { name: "Day", exact: true }).first().click();
  await expect(page.locator(".dlanes-h span[class^=ln]")).toHaveCount(3);
  const block = page.locator(".blk.ella").first();
  await expect(block).toBeVisible();
  const colour = await block.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(colour).not.toBe("rgba(0, 0, 0, 0)");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/three-kids-day.png`, fullPage: true });
  // The add form can be for Ella.
  await page.goto("/?fresh=1#add"); // a new page load, not just a new hash
  await expect(page.locator("#a-kid option")).toHaveText(["Alva", "Theo", "Ella", "Both / family"]);
  // School & work lists every person.
  await page.goto("/?fresh=2#timetable");
  await expect(page.locator("body")).toContainText("Kim");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/three-kids-timetable.png`, fullPage: true });
});
