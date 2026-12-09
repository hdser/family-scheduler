// Invitations: a parent creates a link (/?invite=CODE) and sends it however they like
// (the phone's share sheet); whoever opens it and signs in joins the household.
//   createInvite  {role: "adult"|"viewer", personId?}  -> {code, url, expiresAt}
//   acceptInvite  {code}                                -> {fid, role}
// A code works once and for 7 days. "adult" can change the board; "viewer" can only see it.
// An adult who joins gets a person on the board: the one the invite names, an adult with their
// first name that no account has yet (an imported board's other parent), or a new one.

import { randomInt } from "node:crypto";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import { callerHousehold } from "./households.js";
import { personIdFor } from "./shared/people.js";

export { personIdFor };

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const DAYS = 7;
const ROLES = new Set(["adult", "viewer"]);

export const createInvite = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  const { role = "adult", personId = null } = req.data || {};
  const origin = String(req.rawRequest?.headers?.origin || "").replace(/\/$/, "");
  return issueInvite(fid, req.auth.uid, role, personId, origin);
});

export const acceptInvite = onCall(async (req) => {
  if (!req.auth?.uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const t = req.auth.token || {};
  return redeemInvite(req.data?.code, { uid: req.auth.uid, name: t.name || "", email: t.email || "" });
});

export async function issueInvite(fid, uid, role, personId, origin = "") {
  if (!ROLES.has(role)) throw new HttpsError("invalid-argument", "Role must be adult or viewer.");
  const db = getFirestore();
  if (personId) {
    const p = await db.doc(`families/${fid}/people/${personId}`).get();
    if (!p.exists || p.get("kind") !== "adult") throw new HttpsError("invalid-argument", "That person isn't an adult in this household.");
  }
  const code = Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const expiresAt = Timestamp.fromMillis(Date.now() + DAYS * 86400000);
  await db.doc(`invites/${code}`).set({ fid, role, personId: personId || null, createdBy: uid, createdAt: FieldValue.serverTimestamp(), expiresAt });
  return { code, url: `${origin}/?invite=${code}`, expiresAt: expiresAt.toMillis() };
}

export async function redeemInvite(rawCode, user) {
  const code = String(rawCode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!code) throw new HttpsError("invalid-argument", "No invitation code.");
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`invites/${code}`);
    const invite = await tx.get(ref);
    if (!invite.exists) throw new HttpsError("not-found", "This invitation has been used or doesn't exist. Ask for a new link.");
    if (invite.get("expiresAt").toMillis() < Date.now()) {
      throw new HttpsError("deadline-exceeded", "This invitation has expired. Ask for a new link.");
    }
    const fid = invite.get("fid");
    const role = invite.get("role");
    const memberRef = db.doc(`families/${fid}/members/${user.uid}`);
    const existing = await tx.get(memberRef);
    if (existing.exists) {
      tx.set(db.doc(`users/${user.uid}`), { defaultFamilyId: fid }, { merge: true });
      return { fid, role: existing.get("role"), already: true };
    }
    let personId = invite.get("personId");
    if (!personId && role === "adult") {
      const [people, members] = await Promise.all([tx.get(db.collection(`families/${fid}/people`)), tx.get(db.collection(`families/${fid}/members`))]);
      // An adult already on the board with their first name and nobody's account (an imported
      // board's other parent) is them.
      const first = (s) => String(s || "").trim().split(/\s+/)[0].toLowerCase();
      const claimed = new Set(members.docs.map((d) => d.get("personId")).filter(Boolean));
      personId =
        people.docs.find((d) => d.get("kind") === "adult" && !claimed.has(d.id) && first(d.get("name")) && first(d.get("name")) === first(user.name))?.id || null;
    }
    if (!personId && role === "adult") {
      // A person for the new parent, so their work and school times can go on the board.
      const people = await tx.get(db.collection(`families/${fid}/people`));
      personId = personIdFor(user.name || user.email || "parent", people.docs.map((d) => d.id));
      const order = 10 + people.docs.filter((d) => d.get("kind") === "adult").length;
      const name = (user.name || user.email.split("@")[0] || "Parent").split(" ")[0];
      tx.set(db.doc(`families/${fid}/people/${personId}`), { kind: "adult", name, initial: name[0].toUpperCase(), order });
    }
    tx.set(memberRef, {
      uid: user.uid,
      role,
      personId: personId || null,
      name: user.name,
      email: user.email,
      invitedBy: invite.get("createdBy"),
      joinedAt: FieldValue.serverTimestamp(),
    });
    tx.set(db.doc(`users/${user.uid}`), { defaultFamilyId: fid, name: user.name }, { merge: true });
    tx.delete(ref);
    return { fid, role };
  });
}
