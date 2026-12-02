// Reminders and change alerts, sent as push notifications.
//
//   onBoardWrite     any change to a household's events, weekly sessions or people re-plans
//                    its reminders (so a moved meeting time moves the reminder and a cancelled
//                    event loses it), and a changed or cancelled event alerts the other parents
//   replanReminders  every 6 hours, for weekly sessions coming into the window
//   sendReminders    every 5 minutes, sends what is due
//
// Planned reminders are documents in reminders/{fid}_{hash}: {fid, key, fireAt, until, title,
// body, url, tag, sentAt}. Each parent decides in Settings whether they get reminders and
// change alerts (users/{uid}.notify). Change alerts wait for the end of quiet hours
// (21:00–07:00, household time) unless the event is today.

import { createHash } from "node:crypto";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { onDocumentWritten } from "firebase-functions/firestore";
import * as logger from "firebase-functions/logger";
import { onSchedule } from "firebase-functions/scheduler";
import { sendToUser } from "./push.js";
import { agenda } from "./shared/plan.js";
import { changeAlert, inQuietHours, quietEnds, reminderPlan } from "./shared/reminders.js";
import { addDays, nowIn, wallToUtcMs } from "./shared/time.js";

const WINDOW_DAYS = 8;
const TOO_LATE_MS = 2 * 3600000; // a reminder more than 2 hours late is dropped, not sent
const PLANNED = new Set(["events", "routine", "people"]);

const reminderId = (fid, key) => `${fid}_${createHash("sha1").update(key).digest("hex").slice(0, 24)}`;

/** Brings a household's planned reminders in line with its board. Returns {planned, removed}. */
export async function replanFamily(fid, at = new Date()) {
  const db = getFirestore();
  const family = await db.doc(`families/${fid}`).get();
  const existing = await db.collection("reminders").where("fid", "==", fid).where("sentAt", "==", null).get();
  if (!family.exists) {
    await Promise.all(existing.docs.map((d) => d.ref.delete()));
    return { planned: 0, removed: existing.size };
  }
  const timezone = family.get("timezone") || "Europe/Stockholm";
  const now = nowIn(timezone, at);
  const today = now.slice(0, 10);
  const to = addDays(today, WINDOW_DAYS);
  const [events, routine, people] = await Promise.all([
    db.collection(`families/${fid}/events`).where("start", ">=", addDays(today, -14)).where("start", "<=", `${addDays(to, 30)}`).get(),
    db.collection(`families/${fid}/routine`).get(),
    db.collection(`families/${fid}/people`).get(),
  ]);
  const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const evs = list(events);
  const items = agenda({ events: evs, routine: list(routine), from: today, to, now, routineDays: WINDOW_DAYS + 1 });
  const names = Object.fromEntries(list(people).map((p) => [p.id, p.name]));
  const plan = reminderPlan({ items, eventsById: Object.fromEntries(evs.map((e) => [e.id, e])), names, now }).filter(
    (r) => r.fireAt <= `${to}T23:59`,
  );

  const wanted = new Map(plan.map((r) => [reminderId(fid, r.key), r]));
  const batch = db.batch();
  let removed = 0;
  for (const d of existing.docs) {
    // Change alerts waiting for quiet hours to end are not part of the plan; keep them.
    if (!wanted.has(d.id) && d.get("kind") !== "change") {
      batch.delete(d.ref);
      removed++;
    }
  }
  for (const [id, r] of wanted) {
    batch.set(db.doc(`reminders/${id}`), {
      fid,
      kind: "reminder",
      key: r.key,
      fireAt: Timestamp.fromMillis(wallToUtcMs(r.fireAt, timezone)),
      until: Timestamp.fromMillis(wallToUtcMs(r.until, timezone)),
      title: r.title,
      body: r.body,
      url: r.url,
      tag: r.tag,
      sentAt: null,
    });
  }
  await batch.commit();
  return { planned: wanted.size, removed };
}

/** Tells the other parents about a changed or cancelled event, now or after quiet hours. */
export async function notifyChange(fid, eventId, before, after, { at = new Date(), send = sendToUser } = {}) {
  const db = getFirestore();
  const family = await db.doc(`families/${fid}`).get();
  if (!family.exists || !after) return { sent: 0 };
  const timezone = family.get("timezone") || "Europe/Stockholm";
  const now = nowIn(timezone, at);
  const people = await db.collection(`families/${fid}/people`).get();
  const names = Object.fromEntries(people.docs.map((d) => [d.id, d.get("name")]));
  const alert = changeAlert(before, { id: eventId, ...after }, { names, now });
  if (!alert) return { sent: 0 };
  // New events are only news when they arrived some other way than through the person (email).
  if (!before && after.source === "manual") return { sent: 0 };
  const author = after.updatedBy || null;
  if (inQuietHours(now) && alert.day !== now.slice(0, 10)) {
    await db.doc(`reminders/${reminderId(fid, `change:${eventId}`)}`).set({
      fid,
      kind: "change",
      key: `change:${eventId}`,
      fireAt: Timestamp.fromMillis(wallToUtcMs(quietEnds(now), timezone)),
      until: Timestamp.fromMillis(wallToUtcMs(`${alert.day}T23:59`, timezone)),
      title: alert.title,
      body: alert.body,
      url: alert.url,
      tag: alert.tag,
      skipUid: author,
      sentAt: null,
    });
    return { sent: 0, deferred: true };
  }
  return sendToMembers(fid, alert, { pref: "changes", skipUid: author, send });
}

/** Sends every planned reminder and deferred alert that is due. */
export async function sendDue({ at = new Date(), send = sendToUser } = {}) {
  const db = getFirestore();
  const due = await db.collection("reminders").where("sentAt", "==", null).where("fireAt", "<=", Timestamp.fromDate(at)).limit(500).get();
  let sent = 0;
  let dropped = 0;
  for (const d of due.docs) {
    const r = d.data();
    const late = at.getTime() - r.fireAt.toMillis() > TOO_LATE_MS || (r.until && r.until.toMillis() < at.getTime());
    if (!late) {
      const res = await sendToMembers(r.fid, r, { pref: r.kind === "change" ? "changes" : "reminders", skipUid: r.skipUid, send, until: r.until });
      sent += res.sent;
    } else dropped++;
    await d.ref.update({ sentAt: FieldValue.serverTimestamp(), dropped: late });
  }
  return { due: due.size, sent, dropped };
}

async function sendToMembers(fid, msg, { pref, skipUid = null, send, until = null }) {
  const db = getFirestore();
  const members = await db.collection(`families/${fid}/members`).get();
  let sent = 0;
  for (const m of members.docs) {
    if (m.id === skipUid) continue;
    const profile = await db.doc(`users/${m.id}`).get();
    const notify = profile.get("notify") || {};
    // Viewers get nothing unless they asked for it; parents get everything unless they turned it off.
    const wants = m.get("role") === "viewer" ? notify[pref] === true : notify[pref] !== false;
    if (!wants) continue;
    const ttl = until ? Math.max(60, Math.round((until.toMillis() - Date.now()) / 1000)) : 3600;
    const res = await send(m.id, { title: msg.title, body: msg.body, url: msg.url, tag: msg.tag, ttlSeconds: ttl });
    sent += res?.sent || 0;
  }
  return { sent };
}

export const onBoardWrite = onDocumentWritten("families/{fid}/{col}/{id}", async (event) => {
  const { fid, col, id } = event.params;
  if (!PLANNED.has(col)) return;
  await replanFamily(fid);
  if (col === "events") {
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    await notifyChange(fid, id, before, after);
  }
});

export const replanReminders = onSchedule({ schedule: "every 6 hours", timeZone: "Europe/Stockholm" }, async () => {
  const families = await getFirestore().collection("families").select().get();
  for (const f of families.docs) {
    try {
      await replanFamily(f.id);
    } catch (e) {
      logger.error("replan", { fid: f.id, error: e?.message });
    }
  }
});

export const sendReminders = onSchedule({ schedule: "every 5 minutes", timeZone: "Europe/Stockholm" }, async () => {
  const res = await sendDue();
  if (res.due) logger.info("reminders", res);
});
