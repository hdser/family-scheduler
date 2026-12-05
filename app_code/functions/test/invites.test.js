// Invitations against the Firestore emulator (npm run test:emulator in app_code/).

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let inv;

before(async () => {
  inv = await import("../src/invites.js");
  if (!emulator) return;
  if (!getApps().length) initializeApp({ projectId: "demo-teamsheet" });
  const db = getFirestore();
  await db.doc("families/famI").set({ name: "Lindqvist", ownerUid: "owner1", timezone: "Europe/Stockholm" });
  await db.doc("families/famI/members/owner1").set({ role: "owner" });
  await db.doc("families/famI/people/alva").set({ kind: "kid", name: "Alva", order: 1 });
  await db.doc("families/famI/people/sam").set({ kind: "adult", name: "Sam", order: 10 });
});

test("person ids are safe to use as class names and unique", async () => {
  assert.equal(inv.personIdFor("Åsa Öberg"), "asaoberg");
  assert.equal(inv.personIdFor("Sam", ["sam"]), "sam2");
  assert.equal(inv.personIdFor("2Pac", ["p2pac"]), "p2pac2");
  assert.equal(inv.personIdFor("2Pac"), "p2pac");
  assert.equal(inv.personIdFor("!!!"), "p");
});

test("a parent's invitation adds them, once, with a person of their own", { skip: !emulator }, async () => {
  const db = getFirestore();
  const { code, url } = await inv.issueInvite("famI", "owner1", "adult", null, "https://teamsheet.example");
  assert.match(url, /^https:\/\/teamsheet\.example\/\?invite=[A-Z0-9]{10}$/);

  const res = await inv.redeemInvite(code.toLowerCase(), { uid: "robin1", name: "Robin Lindqvist", email: "robin@example.com" });
  assert.deepEqual(res, { fid: "famI", role: "adult" });
  const member = (await db.doc("families/famI/members/robin1").get()).data();
  assert.equal(member.role, "adult");
  assert.equal(member.personId, "robinlindqvist");
  assert.equal((await db.doc("families/famI/people/robinlindqvist").get()).get("name"), "Robin");
  assert.equal((await db.doc("users/robin1").get()).get("defaultFamilyId"), "famI");

  await assert.rejects(inv.redeemInvite(code, { uid: "someone", name: "X", email: "x@example.com" }), /used or doesn't exist/);
});

test("a viewer joins without a person; an invite can name an existing adult", { skip: !emulator }, async () => {
  const db = getFirestore();
  const viewer = await inv.issueInvite("famI", "owner1", "viewer", null);
  await inv.redeemInvite(viewer.code, { uid: "gran1", name: "Gran", email: "gran@example.com" });
  const gran = (await db.doc("families/famI/members/gran1").get()).data();
  assert.equal(gran.role, "viewer");
  assert.equal(gran.personId, null);

  const forSam = await inv.issueInvite("famI", "owner1", "adult", "sam");
  await inv.redeemInvite(forSam.code, { uid: "sam1", name: "Sam L", email: "sam@example.com" });
  assert.equal((await db.doc("families/famI/members/sam1").get()).get("personId"), "sam");

  await assert.rejects(inv.issueInvite("famI", "owner1", "adult", "alva"), /isn't an adult/);
  await assert.rejects(inv.issueInvite("famI", "owner1", "owner", null), /Role must be/);
});

test("an imported board's other parent joins as the adult with their name, once", { skip: !emulator }, async () => {
  const db = getFirestore();
  await db.doc("families/famK").set({ name: "Imported", ownerUid: "sam9", timezone: "Europe/Stockholm" });
  await db.doc("families/famK/members/sam9").set({ uid: "sam9", role: "owner", personId: "sam" });
  await db.doc("families/famK/people/sam").set({ kind: "adult", name: "Sam", order: 10 });
  await db.doc("families/famK/people/robin").set({ kind: "adult", name: "Robin", order: 11 });

  const first = await inv.issueInvite("famK", "sam9", "adult", null);
  await inv.redeemInvite(first.code, { uid: "robin9", name: "robin Berg", email: "robin@example.com" });
  assert.equal((await db.doc("families/famK/members/robin9").get()).get("personId"), "robin");

  // Robin is taken now; another Robin gets a person of their own.
  const second = await inv.issueInvite("famK", "sam9", "adult", null);
  await inv.redeemInvite(second.code, { uid: "robin8", name: "Robin Ek", email: "ek@example.com" });
  assert.equal((await db.doc("families/famK/members/robin8").get()).get("personId"), "robinek");
  assert.equal((await db.collection("families/famK/people").get()).size, 3);
});

test("an expired invitation doesn't work", { skip: !emulator }, async () => {
  const db = getFirestore();
  await db.doc("invites/OLDINVITE1").set({ fid: "famI", role: "adult", createdBy: "owner1", expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await assert.rejects(inv.redeemInvite("OLDINVITE1", { uid: "late1", name: "Late", email: "late@example.com" }), /expired/);
  assert.equal((await db.doc("families/famI/members/late1").get()).exists, false);
});
