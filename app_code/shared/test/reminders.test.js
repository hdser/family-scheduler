import { test } from "node:test";
import assert from "node:assert/strict";
import { agenda } from "../plan.js";
import { changeAlert, inQuietHours, quietEnds, reminderPlan } from "../reminders.js";

const names = { alva: "Alva", theo: "Theo" };
const events = [
  { id: "cup", title: "Autumn Cup", kid: "alva", kind: "tournament", start: "2026-12-05T09:00", end: "2026-12-05T15:00", meet: "08:30", place: "North Arena", status: "confirmed" },
  { id: "camp", title: "Camp", kid: "theo", kind: "camp", start: "2026-12-07", end: "2026-12-08", status: "confirmed" },
  { id: "party", title: "Maja's party", kid: "alva", kind: "social", start: "2026-12-12T14:00", rsvpBy: "2026-12-04", status: "confirmed" },
];
const routine = [{ id: "r-hb-thu", kid: "alva", label: "Handball", day: 4, start: "17:00", end: "18:30", place: "North Arena" }];
const plan = (now, evs = events) =>
  reminderPlan({ items: agenda({ events: evs, routine, from: now.slice(0, 10), to: "2026-12-13", now }), eventsById: Object.fromEntries(evs.map((e) => [e.id, e])), names, now });

test("the board's reminder times", () => {
  const r = Object.fromEntries(plan("2026-12-02T12:00").map((x) => [x.key, x]));
  // A cup: the evening before at 19:00, and an hour before the meeting time.
  assert.equal(r["ev:cup|eve"].fireAt, "2026-12-04T19:00");
  assert.equal(r["ev:cup|eve"].body, "Tomorrow meet 08:30, starts 09:00 · North Arena");
  assert.equal(r["ev:cup|soon"].fireAt, "2026-12-05T07:30");
  assert.equal(r["ev:cup|soon"].title, "Alva · Autumn Cup");
  assert.equal(r["ev:cup|soon"].url, "/#event=cup");
  // A training: only an hour before.
  assert.equal(r["r:r-hb-thu:2026-12-03|soon"].fireAt, "2026-12-03T16:00");
  assert.equal(r["r:r-hb-thu:2026-12-03|eve"], undefined);
  // All day: 18:00 the evening before.
  assert.equal(r["ev:camp|eve"].fireAt, "2026-12-06T18:00");
  // An unanswered reply deadline: 18:00 the day before.
  assert.equal(r["rsvp:party"].fireAt, "2026-12-03T18:00");
});

test("past reminders are left out, and answering removes the reply reminder", () => {
  const keys = plan("2026-12-04T20:00").map((x) => x.key);
  assert.ok(!keys.includes("ev:cup|eve"));
  assert.ok(keys.includes("ev:cup|soon"));
  const answered = events.map((e) => (e.id === "party" ? { ...e, attend: "going" } : e));
  assert.ok(!plan("2026-12-02T12:00", answered).some((x) => x.key === "rsvp:party"));
});

test("a moved meeting time moves the reminder; a cancelled event has none", () => {
  const moved = events.map((e) => (e.id === "cup" ? { ...e, meet: "07:45" } : e));
  assert.equal(plan("2026-12-02T12:00", moved).find((x) => x.key === "ev:cup|soon").fireAt, "2026-12-05T06:45");
  const cancelled = events.map((e) => (e.id === "cup" ? { ...e, status: "cancelled" } : e));
  assert.ok(!plan("2026-12-02T12:00", cancelled).some((x) => x.key.startsWith("ev:cup")));
});

test("quiet hours", () => {
  assert.equal(inQuietHours("2026-12-02T22:30"), true);
  assert.equal(inQuietHours("2026-12-03T06:59"), true);
  assert.equal(inQuietHours("2026-12-03T07:00"), false);
  assert.equal(quietEnds("2026-12-02T22:30"), "2026-12-03T07:00");
  assert.equal(quietEnds("2026-12-03T05:00"), "2026-12-03T07:00");
});

test("change alerts: moved, cancelled, new; answers and far-off events don't alert", () => {
  const now = "2026-12-02T12:00";
  const cup = events[0];
  assert.deepEqual(changeAlert(cup, { ...cup, start: "2026-12-05T10:00", meet: "09:30" }, { names, now }), {
    title: "Changed: Alva · Autumn Cup",
    body: "now 10:00 (was 09:00) · meet 09:30 (was 08:30)",
    url: "/#event=cup",
    tag: "ev:cup",
    day: "2026-12-05",
  });
  assert.equal(changeAlert(cup, { ...cup, status: "cancelled", cancelReason: "Hall closed" }, { names, now }).title, "Cancelled: Alva · Autumn Cup");
  assert.equal(changeAlert(null, cup, { names, now }).title, "New: Alva · Autumn Cup");
  assert.equal(changeAlert(cup, { ...cup, attend: "going", notes: "x" }, { names, now }), null);
  assert.equal(changeAlert(cup, { ...cup, start: "2027-02-05T10:00" }, { names, now }), null);
});
