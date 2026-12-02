// Export and deletion against the Firestore and Auth emulators (npm run test:emulator in app_code/).

import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);
let data;

before(async () => {
  data = await import("../src/data.js");
  if (emulator && !getApps().length) initializeApp({ projectId: "demo-teamsheet" });
});

const exists = async (path) => (await getFirestore().doc(path).get()).exists;
const joined = (min) => Timestamp.fromMillis(Date.UTC(2026, 10, 1, 12, min));

/** A household with a board, an owner, other members, and what the server keeps for it. */
async function household(fid, { owner, adults = [], viewers = [] }) {
  const db = getFirestore();
  await db.doc(`families/${fid}`).set({ name: `The ${fid}s`, timezone: "Europe/Stockholm", ownerUid: owner, forwardAddress: `${fid}-abc@in.example`, createdAt: joined(0) });
  const members = [[owner, "owner"], ...adults.map((u) => [u, "adult"]), ...viewers.map((u) => [u, "viewer"])];
  for (const [i, [uid, role]] of members.entries()) {
    await db.doc(`families/${fid}/members/${uid}`).set({ uid, role, name: uid, email: `${uid}@example.com`, joinedAt: joined(i) });
    await db.doc(`users/${uid}`).set({ defaultFamilyId: fid, name: uid, notify: { reminders: true } });
    await db.doc(`users/${uid}/devices/phone`).set({ token: `t-${uid}` });
  }
  await db.doc(`families/${fid}/people/alva`).set({ kind: "kid", name: "Alva", order: 1 });
  await db.doc(`families/${fid}/events/ev-1`).set({ title: "Autumn Cup", start: "2026-12-05T09:00", kid: "alva", history: [{ at: "2026-12-01T10:00:00.000Z", text: "Added" }] });
  await db.doc(`families/${fid}/routine/r-1`).set({ title: "Handball", kid: "alva", day: 2, start: "17:00", end: "18:30" });
  await db.doc(`families/${fid}/review/x1`).set({ title: "Maybe a party", status: "pending" });
  await db.doc(`families/${fid}/meta/sync`).set({ log: [{ at: "2026-12-01T10:00:00.000Z", text: "Read 1 email" }] });
  await db.doc(`families/${fid}/feeds/hash1`).set({ kind: "family", label: "Family", createdAt: joined(5) });
  await db.doc(`inboxes/${fid}-abc`).set({ fid });
  await db.doc(`invites/INV${fid}`).set({ fid, role: "adult" });
  await db.doc(`widgetCodes/C${fid}`).set({ fid, uid: owner });
  await db.doc(`widgetTokens/k${fid}`).set({ fid, uid: owner });
  await db.doc(`reminders/${fid}_r1`).set({ fid, sentAt: null });
  await db.doc(`usage/${fid}_202612`).set({ reads: 3, limit: 40 });
}

beforeEach(async () => {
  if (!emulator) return;
  const db = getFirestore();
  for (const col of ["families", "users", "inboxes", "invites", "widgetCodes", "widgetTokens", "reminders", "usage"]) {
    for (const d of (await db.collection(col).get()).docs) await db.recursiveDelete(d.ref);
  }
  const { users } = await getAuth().listUsers();
  if (users.length) await getAuth().deleteUsers(users.map((u) => u.uid));
});

test("the export has the board, people and records, and no ids or secrets", { skip: !emulator }, async () => {
  await household("famD", { owner: "sam", adults: ["robin"] });
  await household("famD2", { owner: "kim" }); // its usage id starts with famD too
  const out = await data.householdExport("famD", new Date("2026-12-02T10:00:00Z"));

  assert.equal(out.format, "team-sheet-household");
  assert.equal(out.household.name, "The famDs");
  assert.equal(out.household.createdAt, "2026-11-01T12:00:00.000Z");
  assert.equal(out.household.ownerUid, undefined);
  assert.deepEqual(Object.keys(out.people), ["alva"]);
  assert.equal(out.board.events["ev-1"].title, "Autumn Cup");
  assert.deepEqual(out.board.events["ev-1"].history, [{ at: "2026-12-01T10:00:00.000Z", text: "Added" }]);
  assert.equal(out.board.routine["r-1"].start, "17:00");
  assert.deepEqual(out.board.todos, {});
  assert.equal(out.review.x1.title, "Maybe a party");
  assert.equal(out.meta.sync.log[0].text, "Read 1 email");
  assert.deepEqual(
    out.members.map((m) => [m.name, m.role, m.owner]),
    [["robin", "adult", false], ["sam", "owner", true]],
  );
  assert.ok(out.members.every((m) => !("uid" in m)));
  assert.deepEqual(out.calendarLinks, [{ kind: "family", label: "Family", personId: null, createdAt: "2026-11-01T12:05:00.000Z" }]);
  assert.deepEqual(Object.keys(out.usage), ["202612"]);
  assert.doesNotMatch(JSON.stringify(out), /hash1|kfamD|CfamD|INVfamD/);
});

test("deleting a household removes it everywhere, and only it", { skip: !emulator }, async () => {
  await household("famE", { owner: "sam", adults: ["robin"] });
  await household("famE2", { owner: "kim" });
  const res = await data.removeHousehold("famE");

  assert.equal(res.members, 2);
  assert.deepEqual(res.removed, { inboxes: 1, invites: 1, widgetCodes: 1, widgetTokens: 1, reminders: 1, usage: 1 });
  for (const path of ["families/famE", "families/famE/events/ev-1", "families/famE/members/sam", "families/famE/feeds/hash1", "inboxes/famE-abc", "usage/famE_202612", "reminders/famE_r1"]) {
    assert.equal(await exists(path), false, path);
  }
  for (const path of ["families/famE2/events/ev-1", "usage/famE2_202612", "widgetTokens/kfamE2"]) assert.equal(await exists(path), true, path);
  // The members keep their accounts, without the household.
  const robin = (await getFirestore().doc("users/robin").get()).data();
  assert.equal(robin.defaultFamilyId, undefined);
  assert.deepEqual(robin.notify, { reminders: true });
});

test("only the owner can delete a household, and only by typing its name", { skip: !emulator }, async () => {
  await household("famF", { owner: "sam", adults: ["robin"] });
  await assert.rejects(data.deleteHousehold.run({ auth: { uid: "robin" }, data: { confirm: "The famFs" } }), /Only the household's owner/);
  await assert.rejects(data.deleteHousehold.run({ auth: { uid: "sam" }, data: { confirm: "famF" } }), /Type the household's name/);
  assert.equal(await exists("families/famF"), true);
  const res = await data.deleteHousehold.run({ auth: { uid: "sam" }, data: { confirm: "  the FAMFs " } });
  assert.equal(res.deleted, true);
  assert.equal(await exists("families/famF"), false);
});

test("deleting an account: first what would happen, then the household passes to the other parent", { skip: !emulator }, async () => {
  await household("famG", { owner: "sam", adults: ["robin", "alex"], viewers: ["gran"] });
  await getAuth().createUser({ uid: "sam", email: "sam@example.com" });

  const preview = await data.removeAccount("sam");
  assert.deepEqual(preview, { confirm: false, households: [{ name: "The famGs", action: "hand-over", toName: "robin" }] });
  assert.equal(await exists("users/sam"), true);

  await data.removeAccount("sam", { confirm: true });
  const fam = (await getFirestore().doc("families/famG").get()).data();
  assert.equal(fam.ownerUid, "robin"); // joined before alex
  assert.equal((await getFirestore().doc("families/famG/members/robin").get()).get("role"), "owner");
  for (const path of ["families/famG/members/sam", "users/sam", "users/sam/devices/phone", "widgetTokens/kfamG", "widgetCodes/CfamG"]) {
    assert.equal(await exists(path), false, path);
  }
  assert.equal(await exists("families/famG/events/ev-1"), true);
  await assert.rejects(getAuth().getUser("sam"), /no user record/i);
});

test("deleting an account: a household with no other parent is deleted; one you joined is left", { skip: !emulator }, async () => {
  await household("famH", { owner: "kim", viewers: ["gran"] });
  await household("famI", { owner: "lee", adults: ["kim"] });
  // kim's own household is famH; famI is found through the member record's uid.
  await getFirestore().doc("users/kim").set({ defaultFamilyId: "famH" });

  const res = await data.removeAccount("kim", { confirm: true });
  assert.deepEqual(
    res.households.map((h) => `${h.name}:${h.action}`).sort(),
    ["The famHs:delete", "The famIs:leave"],
  );
  assert.equal(await exists("families/famH"), false);
  assert.equal(await exists("families/famI/members/kim"), false);
  assert.equal(await exists("families/famI/members/lee"), true);
  assert.equal(await exists("families/famI/events/ev-1"), true);
});

test("deleting an account found only through the household it opens (records made before uids)", { skip: !emulator }, async () => {
  await household("famJ", { owner: "pat" });
  await getFirestore().doc("families/famJ/members/pat").update({ uid: null });
  const res = await data.removeAccount("pat");
  assert.deepEqual(res.households, [{ name: "The famJs", action: "delete" }]);
});
