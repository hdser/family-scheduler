// Your data: a household's export, and deleting a household or an account.
//   exportHousehold  owner or parent: everything kept about the household, as one JSON file
//   deleteHousehold  owner, who types the household's name: the board and everything the
//                    server keeps for it (address, invitations, widget keys, reminders, usage)
//   deleteAccount    anyone signed in: their sign-in, phones and settings. A household they own
//                    passes to the parent who joined first, or is deleted if there is none.
//                    Called first without {confirm: true}, it only says what would happen.
// The export is also what tools/migrate/import.mjs reads back, so it doubles as a backup.

import { getAuth } from "firebase-admin/auth";
import { FieldPath, FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import { callerHousehold } from "./households.js";

export const EXPORT_FORMAT = "team-sheet-household";
export const BOARD_COLLECTIONS = ["events", "todos", "routine", "clubs", "timetable", "breaks"];
// Kept by the server under families/{fid}/; exported, but not restored.
const RECORD_COLLECTIONS = ["review", "intake", "meta"];
// Top-level collections whose documents belong to one household (they carry its fid).
const BY_FID = ["inboxes", "invites", "widgetCodes", "widgetTokens", "reminders"];

export const exportHousehold = onCall({ timeoutSeconds: 120, memory: "512MiB" }, async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  return householdExport(fid);
});

export const deleteHousehold = onCall({ timeoutSeconds: 300 }, async (req) => {
  const { fid, role } = await callerHousehold(req.auth);
  if (role !== "owner") throw new HttpsError("permission-denied", "Only the household's owner can delete it.");
  const family = await getFirestore().doc(`families/${fid}`).get();
  if (norm(req.data?.confirm) !== norm(family.get("name"))) {
    throw new HttpsError("invalid-argument", "Type the household's name exactly to confirm.");
  }
  return removeHousehold(fid);
});

export const deleteAccount = onCall({ timeoutSeconds: 300 }, async (req) => {
  if (!req.auth?.uid) throw new HttpsError("unauthenticated", "Sign in first.");
  return removeAccount(req.auth.uid, { confirm: req.data?.confirm === true });
});

const norm = (s) => String(s || "").trim().toLowerCase();

/** Firestore values as plain JSON: times become ISO strings. */
function plain(value) {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}
const byId = (snap) => Object.fromEntries(snap.docs.map((d) => [d.id, plain(d.data())]));

/** Everything kept about one household. Secrets (feed links, widget keys) are left out. */
export async function householdExport(fid, at = new Date()) {
  const db = getFirestore();
  const fam = db.doc(`families/${fid}`);
  const family = await fam.get();
  if (!family.exists) throw new HttpsError("not-found", "No such household.");
  const { ownerUid, ...household } = plain(family.data());
  const [people, members, feeds, usage, ...rest] = await Promise.all([
    fam.collection("people").get(),
    fam.collection("members").get(),
    fam.collection("feeds").get(),
    usageDocs(fid).get(),
    ...[...BOARD_COLLECTIONS, ...RECORD_COLLECTIONS].map((c) => fam.collection(c).get()),
  ]);
  const board = Object.fromEntries(BOARD_COLLECTIONS.map((c, i) => [c, byId(rest[i])]));
  const records = Object.fromEntries(RECORD_COLLECTIONS.map((c, i) => [c, byId(rest[BOARD_COLLECTIONS.length + i])]));
  return {
    format: EXPORT_FORMAT,
    version: 1,
    exportedAt: at.toISOString(),
    household,
    people: byId(people),
    members: members.docs.map((d) => {
      const { name = "", email = "", role, personId = null, joinedAt = null } = plain(d.data());
      return { name, email, role, personId, joinedAt, owner: d.id === ownerUid };
    }),
    board,
    ...records,
    calendarLinks: feeds.docs.map((d) => {
      const { kind, label, personId = null, createdAt = null } = plain(d.data());
      return { kind, label, personId, createdAt };
    }),
    usage: Object.fromEntries(usage.docs.map((d) => [d.id.slice(fid.length + 1), plain(d.data())])),
  };
}

// usage/{fid}_{YYYYMM}: the ids start with the household's id.
function usageDocs(fid) {
  return getFirestore()
    .collection("usage")
    .where(FieldPath.documentId(), ">=", `${fid}_`)
    .where(FieldPath.documentId(), "<", `${fid}_`);
}

async function deleteAll(query) {
  const db = getFirestore();
  let n = 0;
  for (;;) {
    const snap = await query.limit(400).get();
    if (snap.empty) return n;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
  }
}

/** Deletes a household: its board, its records, and what the server keeps for it elsewhere. */
export async function removeHousehold(fid) {
  const db = getFirestore();
  const fam = db.doc(`families/${fid}`);
  const members = await fam.collection("members").get();
  const removed = {};
  for (const col of BY_FID) removed[col] = await deleteAll(db.collection(col).where("fid", "==", fid));
  removed.usage = await deleteAll(usageDocs(fid));
  await db.recursiveDelete(fam);
  // Members' phones open onboarding next time instead of a household that is gone.
  for (const m of members.docs) {
    const user = db.doc(`users/${m.id}`);
    const profile = await user.get();
    if (profile.get("defaultFamilyId") === fid) await user.update({ defaultFamilyId: FieldValue.delete() });
  }
  return { deleted: true, members: members.size, removed };
}

/** The households a person belongs to, with their role in each. */
async function membershipsOf(uid) {
  const db = getFirestore();
  const found = new Map();
  const group = await db.collectionGroup("members").where("uid", "==", uid).get();
  for (const d of group.docs) found.set(d.ref.parent.parent.id, d.get("role"));
  // Member records made before they carried the uid: the person's own household.
  const fid = (await db.doc(`users/${uid}`).get()).get("defaultFamilyId");
  if (fid && !found.has(fid)) {
    const m = await db.doc(`families/${fid}/members/${uid}`).get();
    if (m.exists) found.set(fid, m.get("role"));
  }
  return [...found].map(([fid, role]) => ({ fid, role }));
}

/** What deleting this person's account does to each of their households, in order. */
async function accountPlan(uid) {
  const db = getFirestore();
  const plan = [];
  for (const { fid, role } of await membershipsOf(uid)) {
    const family = await db.doc(`families/${fid}`).get();
    const name = family.get("name") || "Household";
    if (role !== "owner") {
      plan.push({ fid, name, action: "leave" });
      continue;
    }
    const others = (await db.collection(`families/${fid}/members`).where("role", "==", "adult").get()).docs
      .filter((d) => d.id !== uid)
      .sort((a, b) => (a.get("joinedAt")?.toMillis?.() || 0) - (b.get("joinedAt")?.toMillis?.() || 0));
    plan.push(
      others.length
        ? { fid, name, action: "hand-over", to: others[0].id, toName: others[0].get("name") || others[0].get("email") || "the other parent" }
        : { fid, name, action: "delete" },
    );
  }
  return plan;
}

/** Deletes a person's account. Without {confirm: true}, only says what would happen. */
export async function removeAccount(uid, { confirm = false } = {}) {
  const db = getFirestore();
  const plan = await accountPlan(uid);
  const households = plan.map(({ fid, to, ...p }) => p); // ids stay on the server
  if (!confirm) return { confirm: false, households };

  for (const step of plan) {
    const fam = db.doc(`families/${step.fid}`);
    if (step.action === "delete") {
      await removeHousehold(step.fid);
      continue;
    }
    if (step.action === "hand-over") {
      const batch = db.batch();
      batch.update(fam, { ownerUid: step.to });
      batch.update(fam.collection("members").doc(step.to), { role: "owner" });
      await batch.commit();
    }
    await fam.collection("members").doc(uid).delete();
  }
  // Widget keys and codes this person made.
  await deleteAll(db.collection("widgetTokens").where("uid", "==", uid));
  await deleteAll(db.collection("widgetCodes").where("uid", "==", uid));
  await db.recursiveDelete(db.doc(`users/${uid}`)); // settings and phones (push tokens)
  try {
    await getAuth().deleteUser(uid);
  } catch (e) {
    if (e?.code !== "auth/user-not-found") throw e;
  }
  return { confirm: true, households };
}
