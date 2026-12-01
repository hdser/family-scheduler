// Connecting the Android widget, and what it shows.
//
// The widget can't use the web app's sign-in (the Android app can't read Chrome's
// storage), so it gets its own key: the signed-in web page asks for a one-time code
// (createWidgetCode), hands it to the app, and the app swaps it for a key
// (POST /api/widget/token). The key can only read this household's agenda, and is
// revoked by deleting it (DELETE /api/widget/token, or removing it in Firestore).

import { createHash, randomBytes, randomInt } from "node:crypto";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { onCall } from "firebase-functions/https";
import { callerHousehold } from "./households.js";
import { WIDGET_MAX_DAYS, widgetFeed } from "./shared/widget-feed.js";
import { addDays, nowIn } from "./shared/time.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
const CODE_MINUTES = 10;

export const hashKey = (key) => createHash("sha256").update(key).digest("hex");

export const createWidgetCode = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth);
  const code = Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
  const expiresAt = Timestamp.fromMillis(Date.now() + CODE_MINUTES * 60000);
  await getFirestore().doc(`widgetCodes/${code}`).set({ fid, uid: req.auth.uid, expiresAt, createdAt: FieldValue.serverTimestamp() });
  return { code, expiresAt: expiresAt.toMillis() };
});

/** Swaps a one-time code for a widget key. Returns the key, or null if the code is unknown or used up. */
export async function redeemCode(code, device) {
  const db = getFirestore();
  const key = randomBytes(32).toString("base64url");
  const ok = await db.runTransaction(async (tx) => {
    const ref = db.doc(`widgetCodes/${String(code).toUpperCase().replace(/[^A-Z0-9]/g, "")}`);
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    tx.delete(ref);
    if (snap.get("expiresAt").toMillis() < Date.now()) return false;
    tx.set(db.doc(`widgetTokens/${hashKey(key)}`), {
      fid: snap.get("fid"),
      uid: snap.get("uid"),
      device: String(device || "").slice(0, 80),
      createdAt: FieldValue.serverTimestamp(),
      lastUsedAt: FieldValue.serverTimestamp(),
    });
    return true;
  });
  return ok ? key : null;
}

/** The household behind a widget key, or null. */
export async function widgetHousehold(key) {
  if (!key) return null;
  const ref = getFirestore().doc(`widgetTokens/${hashKey(key)}`);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const last = snap.get("lastUsedAt")?.toMillis?.() || 0;
  if (Date.now() - last > 6 * 3600000) ref.update({ lastUsedAt: FieldValue.serverTimestamp() }).catch(() => {});
  return { fid: snap.get("fid"), ref };
}

/** What the widget shows: the next commitments, already worked out, with names and colours. */
export async function widgetAgenda(fid, days = 7) {
  const db = getFirestore();
  const family = await db.doc(`families/${fid}`).get();
  if (!family.exists) return null;
  const timezone = family.get("timezone") || "Europe/Stockholm";
  const from = nowIn(timezone).slice(0, 10);
  const to = addDays(from, Math.max(1, Math.min(WIDGET_MAX_DAYS, days)) - 1);
  // Only the events that can matter (multi-day ones may have started up to two weeks ago).
  const [events, routine, people] = await Promise.all([
    db.collection(`families/${fid}/events`).where("start", ">=", addDays(from, -14)).where("start", "<=", `${to}\uf8ff`).get(),
    db.collection(`families/${fid}/routine`).get(),
    db.collection(`families/${fid}/people`).get(),
  ]);
  const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return widgetFeed({ family: family.data(), events: list(events), routine: list(routine), people: list(people), days });
}
