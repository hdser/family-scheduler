// Calendar feeds against the Firestore emulator (npm run test:emulator in app_code/).

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let feeds;

before(async () => {
  if (!emulator) return;
  if (!getApps().length) initializeApp({ projectId: "demo-teamsheet" });
  feeds = await import("../src/feeds.js");
  const db = getFirestore();
  await db.doc("families/famF").set({ name: "Lindqvists", timezone: "Europe/Stockholm", ownerUid: "u1" });
  await db.doc("families/famF/people/alva").set({ name: "Alva", kind: "kid", order: 1 });
  await db.doc("families/famF/people/sam").set({ name: "Sam", kind: "adult", order: 10 });
  await db.doc("families/famF/events/ev-cup").set({ title: "Autumn Cup", kid: "alva", kind: "tournament", start: "2026-12-05T09:00", end: "2026-12-05T15:00", meet: "08:30", place: "North Arena", status: "confirmed", notes: "Packed lunch" });
  await db.doc("families/famF/events/ev-off").set({ title: "Cancelled", kid: "alva", kind: "match", start: "2026-12-06T10:00", status: "cancelled" });
  await db.doc("families/famF/routine/r-hb-tue").set({ kid: "alva", label: "Handball", day: 2, start: "17:00", end: "18:30", place: "North Arena" });
  await db.doc("families/famF/timetable/w1").set({ person: "sam", kind: "work", date: "2026-12-03", start: "07:00", end: "15:00", place: "Ward 5" });
});

const AT = new Date("2026-12-02T08:00:00Z");

test("the family feed: commitments, starting at the meeting time; cancelled ones left out", { skip: !emulator }, async () => {
  const { url, id } = await feeds.issueFeed("famF", "u1", { kind: "family" }, "https://teamsheet.example");
  assert.match(url, /^https:\/\/teamsheet\.example\/api\/ics\/famF\.[A-Za-z0-9_-]+\.ics$/);
  const token = url.split("/api/ics/")[1];
  const ics = await feeds.feedCalendar(token, "https://teamsheet.example", AT);
  assert.match(ics, /SUMMARY:Alva · Autumn Cup/);
  assert.match(ics, /DTSTART:20261205T073000Z/); // meet 08:30 Stockholm = 07:30 UTC
  assert.match(ics, /DESCRIPTION:Meet 08:30 · starts 09:00\\nPacked lunch/);
  assert.match(ics, /URL:https:\/\/teamsheet\.example\/#event=ev-cup/);
  assert.match(ics, /SUMMARY:Alva · Handball/);
  assert.doesNotMatch(ics, /Cancelled/);

  // Stop sharing: the link no longer works.
  await getFirestore().doc(`families/famF/feeds/${id}`).delete();
  assert.equal(await feeds.feedCalendar(token, "", AT), null);
});

test("the work feed: one adult's shifts", { skip: !emulator }, async () => {
  const { url } = await feeds.issueFeed("famF", "u1", { kind: "work", personId: "sam" });
  const ics = await feeds.feedCalendar(url.split("/api/ics/")[1], "", AT);
  assert.match(ics, /X-WR-CALNAME:Sam – work/);
  assert.match(ics, /DTSTART:20261203T060000Z\r\nDTEND:20261203T140000Z/);
  assert.match(ics, /LOCATION:Ward 5/);
  await assert.rejects(feeds.issueFeed("famF", "u1", { kind: "work", personId: "alva" }), /for an adult/);
});

test("a made-up or malformed link finds nothing", { skip: !emulator }, async () => {
  assert.equal(await feeds.feedCalendar("famF.notarealsecretnotarealsecret.ics"), null);
  assert.equal(await feeds.feedCalendar("../../etc"), null);
});
