// Writing an imported household to Firestore (Admin SDK, so the security rules don't apply).

import { FieldValue } from "firebase-admin/firestore";
import { BOARD_COLLECTIONS } from "./lib.js";

/**
 * Writes {household, people, board} as a household owned by `owner` ({uid, name, email}).
 * `into`: an existing household of theirs whose people and board are replaced instead
 * (members, settings made in the app, and the forwarding address stay).
 * Returns {fid, previous}: previous is the household they opened before, if it was another.
 */
export async function writeHousehold(db, data, { owner, personId = null, into = null }) {
  const profile = db.doc(`users/${owner.uid}`);
  const previous = (await profile.get()).get("defaultFamilyId") || null;
  let fam;
  if (into) {
    fam = db.doc(`families/${into}`);
    const snap = await fam.get();
    if (!snap.exists) throw new Error(`There's no household ${into}.`);
    if (snap.get("ownerUid") !== owner.uid) throw new Error(`Household ${into} isn't ${owner.email}'s.`);
    for (const col of ["people", ...BOARD_COLLECTIONS]) await db.recursiveDelete(fam.collection(col));
    await fam.set({ ...data.household, importedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (personId) await fam.collection("members").doc(owner.uid).set({ personId }, { merge: true });
  } else {
    fam = db.collection("families").doc();
    await fam.set({ ...data.household, ownerUid: owner.uid, createdAt: FieldValue.serverTimestamp(), importedAt: FieldValue.serverTimestamp() });
    await fam.collection("members").doc(owner.uid).set({
      uid: owner.uid,
      role: "owner",
      personId,
      name: owner.name || "",
      email: owner.email || "",
      joinedAt: FieldValue.serverTimestamp(),
    });
  }

  const writer = db.bulkWriter();
  for (const [id, p] of Object.entries(data.people)) writer.set(fam.collection("people").doc(id), p);
  for (const col of BOARD_COLLECTIONS) {
    for (const [id, doc] of Object.entries(data.board[col])) {
      // Marked as the owner's, so the import doesn't send them a "New: …" note per event.
      writer.set(fam.collection(col).doc(id), col === "events" ? { ...doc, updatedBy: owner.uid } : doc);
    }
  }
  await writer.close();
  await profile.set({ defaultFamilyId: fam.id, name: owner.name || "" }, { merge: true });

  // Read back what's there, so a partial import can't pass for a whole one.
  const counts = {};
  for (const col of ["people", ...BOARD_COLLECTIONS]) {
    const want = Object.keys(col === "people" ? data.people : data.board[col]).length;
    const got = (await fam.collection(col).count().get()).data().count;
    counts[col] = got;
    if (got !== want) throw new Error(`${col}: wrote ${want}, found ${got}.`);
  }
  return { fid: fam.id, previous: previous && previous !== fam.id ? previous : null, counts };
}

/** The owner's person on the board: given, the one the export names, or the adult with their name. */
export function ownerPerson(data, { me = null, ownerName = "" } = {}) {
  const adults = Object.entries(data.people).filter(([, p]) => p.kind === "adult");
  if (me) {
    if (!adults.some(([id]) => id === me)) throw new Error(`--me ${me} isn't an adult on the board (${adults.map(([id]) => id).join(", ")}).`);
    return me;
  }
  if (data.ownerPersonId && data.people[data.ownerPersonId]) return data.ownerPersonId;
  const first = (s) => String(s || "").trim().split(/\s+/)[0].toLowerCase();
  for (const name of [data.owner, ownerName]) {
    const hit = adults.find(([, p]) => first(p.name) === first(name));
    if (name && hit) return hit[0];
  }
  return null;
}
