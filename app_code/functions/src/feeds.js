// Private calendar feeds: a link any calendar app can subscribe to (Google Calendar,
// Samsung Calendar, Outlook), refreshed by the app every few hours.
//   family: what the household is committed to (the same rules as the widget and reminders),
//           events from a week ago to 90 days ahead, weekly sessions 3 weeks ahead
//   work:   one adult's work, one block per working day, 90 days ahead
// The link is /api/ics/<fid>.<secret>.ics; only a hash of the secret is stored, under
// families/{fid}/feeds/{hash}. Removing that document ("Stop sharing") ends the link.
// Feeds carry no reminders: calendar apps ignore them in subscriptions; the app sends its own.

import { createHash, randomBytes } from "node:crypto";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import { callerHousehold } from "./households.js";
import { buildCalendar } from "./shared/ics.js";
import { agenda, workBlocks } from "./shared/plan.js";
import { addDays, nowIn } from "./shared/time.js";

const hash = (s) => createHash("sha256").update(s).digest("hex");
const AHEAD = 90;
const BEHIND = 7;

export const createFeed = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  const origin = String(req.rawRequest?.headers?.origin || "").replace(/\/$/, "");
  return issueFeed(fid, req.auth.uid, req.data || {}, origin);
});

export const revokeFeed = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  const id = String(req.data?.id || "");
  if (!/^[a-f0-9]{64}$/.test(id)) throw new HttpsError("invalid-argument", "Which feed?");
  await getFirestore().doc(`families/${fid}/feeds/${id}`).delete();
  return { ok: true };
});

export async function issueFeed(fid, uid, { kind = "family", personId = null }, origin = "") {
  if (!["family", "work"].includes(kind)) throw new HttpsError("invalid-argument", "A feed is for the family or for work.");
  const db = getFirestore();
  let label = "Family";
  if (kind === "work") {
    const p = personId && (await db.doc(`families/${fid}/people/${personId}`).get());
    if (!p?.exists || p.get("kind") !== "adult") throw new HttpsError("invalid-argument", "Work feeds are for an adult on the board.");
    label = `${p.get("name")} – work`;
  }
  const secret = randomBytes(18).toString("base64url");
  const id = hash(secret);
  await db.doc(`families/${fid}/feeds/${id}`).set({ kind, personId: kind === "work" ? personId : null, label, createdBy: uid, createdAt: FieldValue.serverTimestamp() });
  const path = `/api/ics/${fid}.${secret}.ics`;
  return { id, label, url: `${origin}${path}`, webcal: origin ? `${origin.replace(/^https?:/, "webcal:")}${path}` : "" };
}

/** The calendar file for a feed link, or null if the link doesn't exist (any more). */
export async function feedCalendar(token, origin = "", at = new Date()) {
  const m = /^([A-Za-z0-9]{1,40})\.([A-Za-z0-9_-]{20,40})(?:\.ics)?$/.exec(String(token || ""));
  if (!m) return null;
  const [, fid, secret] = m;
  const db = getFirestore();
  const feedRef = db.doc(`families/${fid}/feeds/${hash(secret)}`);
  const [feed, family] = await Promise.all([feedRef.get(), db.doc(`families/${fid}`).get()]);
  if (!feed.exists || !family.exists) return null;
  const timezone = family.get("timezone") || "Europe/Stockholm";
  const today = nowIn(timezone, at).slice(0, 10);
  const from = addDays(today, -BEHIND);
  const to = addDays(today, AHEAD);
  const name = family.get("name") || "Team Sheet";
  const appLink = (link) => (origin ? `${origin}/${link}` : undefined);
  feedRef.update({ lastFetchedAt: FieldValue.serverTimestamp() }).catch(() => {});

  if (feed.get("kind") === "work") {
    const timetable = await db.collection(`families/${fid}/timetable`).where("person", "==", feed.get("personId")).get();
    const blocks = workBlocks(timetable.docs.map((d) => d.data()), feed.get("personId"), from, to);
    return buildCalendar({
      name: feed.get("label") || "Work",
      timezone,
      items: blocks.map((b) => ({ uid: `${b.key}.${fid}@teamsheet`, title: b.label, start: b.start, end: b.end, timed: true, place: b.place })),
    });
  }

  const [events, routine, people] = await Promise.all([
    db.collection(`families/${fid}/events`).where("start", ">=", addDays(from, -14)).where("start", "<=", `${to}`).get(),
    db.collection(`families/${fid}/routine`).get(),
    db.collection(`families/${fid}/people`).get(),
  ]);
  const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const who = Object.fromEntries(list(people).map((p) => [p.id, p.name]));
  const byId = Object.fromEntries(list(events).map((e) => [e.id, e]));
  const items = agenda({ events: list(events), routine: list(routine), from, to, now: `${from}T00:00` });
  return buildCalendar({
    name,
    timezone,
    items: items.map((i) => {
      const e = i.type === "event" ? byId[i.id] : null;
      const day = i.start.slice(0, 10);
      const lines = [];
      if (i.meet) lines.push(`Meet ${i.meet} · starts ${i.start.slice(11, 16)}`);
      if (e?.notes) lines.push(e.notes);
      if (e?.attend === "going") lines.push("✓ Going");
      return {
        uid: `${i.key}.${fid}@teamsheet`,
        title: `${i.kid === "both" ? "Family" : who[i.kid] || ""} · ${i.title}`.replace(/^ · /, ""),
        // On the calendar the block starts when they need to be there.
        start: i.meet ? `${day}T${i.meet}` : i.start,
        end: i.end,
        timed: i.timed,
        place: i.place,
        description: lines.join("\n"),
        url: appLink(i.link),
      };
    }),
  });
}
