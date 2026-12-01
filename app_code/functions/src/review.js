// "Needs review": what email intake didn't apply by itself, waiting for a parent.
//   applyReview {id}    applies it (a cancellation cancels the event it names)
//   dismissReview {id}  drops it

import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import { callerHousehold } from "./households.js";
import { appendLog, applyItem } from "./intake.js";
import { matchEvents, SAME_EVENT } from "./shared/match.js";

export const applyReview = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  return applyReviewed(fid, String(req.data?.id || ""), req.auth.uid);
});

export const dismissReview = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  await getFirestore().doc(`families/${fid}/review/${safeId(req.data?.id)}`).delete();
  return { ok: true };
});

const safeId = (id) => {
  if (!/^[a-zA-Z0-9-]{1,80}$/.test(String(id || ""))) throw new HttpsError("invalid-argument", "Which item?");
  return id;
};

export async function applyReviewed(fid, id, uid, at = new Date()) {
  const db = getFirestore();
  const ref = db.doc(`families/${fid}/review/${safeId(id)}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Already handled.");
  const r = snap.data();
  if (r.kind !== "item" || !r.item) {
    await ref.delete();
    return { line: null };
  }
  const item = r.item;
  let decision;
  if (item.op === "cancel" || item.op === "update") {
    if (!item.target || !(await db.doc(`families/${fid}/events/${item.target}`).get()).exists) {
      throw new HttpsError("failed-precondition", "That event isn't on the board any more.");
    }
    decision = { op: item.op, target: item.target };
  } else {
    // Added while it waited? Then this is an update of that event.
    const events = (await db.collection(`families/${fid}/events`).where("start", ">=", String(item.date || "")).limit(100).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    const best = item.date ? matchEvents(item, events)[0] : null;
    decision = best && best.score >= SAME_EVENT ? { op: "update", target: best.event.id } : { op: "add" };
    if (!item.date) throw new HttpsError("failed-precondition", "It has no date. Add it by hand instead.");
  }
  const people = await db.collection(`families/${fid}/people`).get();
  const names = Object.fromEntries(people.docs.map((d) => [d.id, d.get("name")]));
  const line = await applyItem(fid, item, decision, { source: "email", from: r.from, key: id, at, names });
  await ref.delete();
  if (line) await appendLog(fid, [`${line} (checked by a parent)`], at);
  return { line };
}
