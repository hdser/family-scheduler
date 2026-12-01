// Reminders and change alerts against the Firestore emulator (npm run test:emulator).
// Push delivery is a stand-in that records who would have been notified.

import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let rem;
const FID = "famR";
const AT = new Date("2026-12-02T11:00:00Z"); // 12:00 in Stockholm, Wednesday

before(async () => {
  if (!emulator) return;
  if (!getApps().length) initializeApp({ projectId: "demo-teamsheet" });
  rem = await import("../src/reminders.js");
});

beforeEach(async () => {
  if (!emulator) return;
  const db = getFirestore();
  for (const d of (await db.collection("reminders").where("fid", "==", FID).get()).docs) await d.ref.delete();
  await db.doc(`families/${FID}`).set({ name: "Lindqvists", timezone: "Europe/Stockholm", ownerUid: "robin" });
  await db.doc(`families/${FID}/members/robin`).set({ role: "owner" });
  await db.doc(`families/${FID}/members/sam`).set({ role: "adult" });
  await db.doc(`families/${FID}/members/gran`).set({ role: "viewer" });
  await db.doc("users/robin").set({ notify: {} });
  await db.doc("users/sam").set({ notify: { reminders: false } });
  await db.doc("users/gran").set({ notify: {} });
  await db.doc(`families/${FID}/people/alva`).set({ name: "Alva", kind: "kid", order: 1 });
  await db.doc(`families/${FID}/events/cup`).set({ title: "Autumn Cup", kid: "alva", kind: "tournament", start: "2026-12-05T09:00", end: "2026-12-05T15:00", meet: "08:30", place: "North Arena", status: "confirmed" });
});

const planned = async () =>
  Object.fromEntries((await getFirestore().collection("reminders").where("fid", "==", FID).get()).docs.map((d) => [d.get("key"), d.data()]));
// Records only this household's messages (other test files use the same emulator).
const fake = () => {
  const calls = [];
  return { calls, send: async (uid, msg) => (msg.url === "/#event=cup" && calls.push({ uid, ...msg }), { sent: 1 }) };
};

test("the household's reminders are planned at real moments", { skip: !emulator }, async () => {
  await rem.replanFamily(FID, AT);
  const r = await planned();
  assert.equal(r["ev:cup|eve"].fireAt.toDate().toISOString(), "2026-12-04T18:00:00.000Z"); // 19:00 Stockholm
  assert.equal(r["ev:cup|soon"].fireAt.toDate().toISOString(), "2026-12-05T06:30:00.000Z"); // 07:30, an hour before meeting
});

test("a corrected meeting time moves the reminder; a cancellation removes them, with nothing left behind", { skip: !emulator }, async () => {
  const db = getFirestore();
  await rem.replanFamily(FID, AT);
  await db.doc(`families/${FID}/events/cup`).update({ meet: "07:45" });
  await rem.replanFamily(FID, AT);
  let r = await planned();
  assert.equal(r["ev:cup|soon"].fireAt.toDate().toISOString(), "2026-12-05T05:45:00.000Z");
  assert.equal(Object.keys(r).filter((k) => k.startsWith("ev:cup")).length, 2);
  await db.doc(`families/${FID}/events/cup`).update({ status: "cancelled" });
  const res = await rem.replanFamily(FID, AT);
  r = await planned();
  assert.equal(Object.keys(r).filter((k) => k.startsWith("ev:cup")).length, 0);
  assert.equal(res.removed, 2);
});

test("due reminders go to the parents who want them, once; late ones are dropped", { skip: !emulator }, async () => {
  await rem.replanFamily(FID, AT);
  const f = fake();
  const evening = new Date("2026-12-04T18:01:00Z");
  let res = await rem.sendDue({ at: evening, send: f.send });
  assert.deepEqual(f.calls.map((c) => c.uid), ["robin"]); // Sam turned reminders off; Gran (viewer) didn't ask
  assert.equal(f.calls[0].title, "Alva · Autumn Cup");
  assert.equal(f.calls[0].url, "/#event=cup");
  await rem.sendDue({ at: evening, send: f.send });
  assert.equal(f.calls.length, 1); // not sent twice
  const muchLater = new Date("2026-12-05T10:00:00Z");
  res = await rem.sendDue({ at: muchLater, send: f.send });
  assert.ok(res.dropped >= 1);
  assert.equal(f.calls.length, 1);
});

test("a change alerts the other parents, not the one who made it", { skip: !emulator }, async () => {
  const db = getFirestore();
  const before = (await db.doc(`families/${FID}/events/cup`).get()).data();
  const after = { ...before, meet: "07:45", updatedBy: "robin" };
  const f = fake();
  await rem.notifyChange(FID, "cup", before, after, { at: AT, send: f.send });
  assert.deepEqual(f.calls.map((c) => c.uid), ["sam"]);
  assert.equal(f.calls[0].title, "Changed: Alva · Autumn Cup");
  assert.equal(f.calls[0].body, "meet 07:45 (was 08:30)");
});

test("in quiet hours a change waits until 07:00, unless it is about today", { skip: !emulator }, async () => {
  const db = getFirestore();
  const before = (await db.doc(`families/${FID}/events/cup`).get()).data();
  const night = new Date("2026-12-02T22:00:00Z"); // 23:00 Stockholm
  const f = fake();
  const res = await rem.notifyChange(FID, "cup", before, { ...before, status: "cancelled", updatedBy: "intake" }, { at: night, send: f.send });
  assert.equal(res.deferred, true);
  assert.equal(f.calls.length, 0);
  const waiting = (await planned())["change:cup"];
  assert.equal(waiting.fireAt.toDate().toISOString(), "2026-12-03T06:00:00.000Z"); // 07:00 Stockholm
  await db.doc(`users/sam`).set({ notify: { reminders: false } }); // changes still on for Sam
  const sent = await rem.sendDue({ at: new Date("2026-12-03T06:01:00Z"), send: f.send });
  assert.deepEqual(f.calls.map((c) => c.uid).sort(), ["robin", "sam"]);
  assert.equal(sent.due >= 1, true);
});
