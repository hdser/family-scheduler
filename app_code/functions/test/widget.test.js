// Widget pairing and feed against the Firestore emulator (npm run test:emulator in app_code/).
// Skipped when no emulator is running.

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let w;

before(async () => {
  if (!emulator) return;
  if (!getApps().length) initializeApp({ projectId: "demo-teamsheet" });
  w = await import("../src/widget.js");
  const db = getFirestore();
  const fid = "famW";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Stockholm" }).format(new Date());
  const later = (days, time) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return `${d.toISOString().slice(0, 10)}T${time}`;
  };
  await db.doc(`families/${fid}`).set({ name: "Lindqvist", timezone: "Europe/Stockholm", ownerUid: "u1" });
  await db.doc(`families/${fid}/people/alva`).set({ name: "Alva", colour: "#8A1C3F", kind: "kid" });
  await db.doc(`families/${fid}/events/ev-cup`).set({ title: "Autumn Cup", kid: "alva", kind: "tournament", start: later(2, "09:00"), end: later(2, "15:00"), meet: "08:30", status: "confirmed" });
  await db.doc(`families/${fid}/events/ev-gone`).set({ title: "Cancelled match", kid: "alva", kind: "match", start: later(1, "10:00"), status: "cancelled" });
  await db.doc(`families/${fid}/events/ev-old`).set({ title: "Old", kid: "alva", kind: "match", start: "2020-01-01T10:00" });
  await db.doc(`widgetCodes/GOODCODE`).set({ fid, uid: "u1", expiresAt: Timestamp.fromMillis(Date.now() + 60000) });
  await db.doc(`widgetCodes/OLDCODE1`).set({ fid, uid: "u1", expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
});

test("a one-time code becomes a widget key once, and the key reads the agenda", { skip: !emulator }, async () => {
  const key = await w.redeemCode("goodcode", "Pixel 9");
  assert.ok(key && key.length > 30);
  assert.equal(await w.redeemCode("GOODCODE"), null, "a code works only once");
  assert.equal(await w.redeemCode("OLDCODE1"), null, "an expired code doesn't work");

  const hh = await w.widgetHousehold(key);
  assert.equal(hh.fid, "famW");
  assert.equal(await w.widgetHousehold("not-a-key"), null);

  const feed = await w.widgetAgenda(hh.fid, 7);
  assert.equal(feed.household, "Lindqvist");
  assert.deepEqual(feed.items.map((i) => i.title), ["Autumn Cup"]);
  assert.equal(feed.items[0].who, "Alva");
  assert.equal(feed.items[0].meet, "08:30");
  assert.equal(feed.items[0].link, "#event=ev-cup");
});

test("the AI allow-list", async () => {
  const { allowed } = await import("../src/ai.js");
  assert.equal(allowed("a@x.com", true, ""), false, "empty means nobody");
  assert.equal(allowed("A@x.com", true, "a@x.com, b@y.com"), true);
  assert.equal(allowed("a@x.com", false, "a@x.com"), false, "the address must be verified");
  assert.equal(allowed("c@z.com", false, "*"), true);
});
