// Which reminders the household should get, worked out from the agenda (plan.js).
// The timings are the ones the board's calendar sync used (docs/decisions.md, 2026-10-10):
//   matches, cups, parties and other events: 19:00 the evening before, and an hour before
//     (before the meeting time when there is one)
//   trainings and weekly sessions: an hour before
//   all-day events: 18:00 the evening before
//   a reply deadline nobody has answered: 18:00 the day before
// Times are household wall clock; the server turns them into real moments.

import { addDays, addMinutes } from "./time.js";

/**
 * @param {object} o
 * @param {Array} o.items  agenda() items
 * @param {object} o.eventsById  the events, for reply deadlines and notes
 * @param {object} o.names  person id -> name
 * @param {string} o.now  household wall clock "YYYY-MM-DDTHH:MM"
 * @returns {Array<{key, fireAt, title, body, url, tag, until}>}  fireAt/until are wall clock
 */
export function reminderPlan({ items, eventsById = {}, names = {}, now }) {
  const out = [];
  const add = (r) => r.fireAt > now && out.push(r);
  for (const it of items) {
    const who = it.kid === "both" ? "Family" : names[it.kid] || "";
    const title = who ? `${who} · ${it.title}` : it.title;
    const url = `/${it.link}`;
    const place = it.place ? ` · ${it.place}` : "";
    const day = it.start.slice(0, 10);
    if (!it.timed) {
      add({ key: `${it.key}|eve`, fireAt: `${addDays(day, -1)}T18:00`, title, body: `Tomorrow${place}`, url, tag: it.key, until: `${day}T23:59` });
      continue;
    }
    const time = it.start.slice(11, 16);
    const at = it.meet ? `${day}T${it.meet}` : it.start;
    const when = it.meet ? `meet ${it.meet}, starts ${time}` : `at ${time}`;
    const training = it.type === "routine" || it.kind === "training";
    if (!training) {
      add({ key: `${it.key}|eve`, fireAt: `${addDays(day, -1)}T19:00`, title, body: `Tomorrow ${when}${place}`, url, tag: it.key, until: at });
    }
    add({
      key: `${it.key}|soon`,
      fireAt: addMinutes(at, -60),
      title,
      body: `${it.meet ? `Meet at ${it.meet}` : `Starts at ${time}`}${place}`,
      url,
      tag: it.key,
      until: at,
    });
  }
  for (const e of Object.values(eventsById)) {
    if (!e.rsvpBy || e.attend || e.status === "cancelled" || e.hidden) continue;
    const who = e.kid === "both" ? "Family" : names[e.kid] || "";
    add({
      key: `rsvp:${e.id}`,
      fireAt: `${addDays(e.rsvpBy, -1)}T18:00`,
      title: `Reply by tomorrow: ${who ? `${who} · ` : ""}${e.title}`,
      body: "Going, maybe or not going?",
      url: `/#event=${encodeURIComponent(e.id)}`,
      tag: `rsvp:${e.id}`,
      until: `${e.rsvpBy}T23:59`,
    });
  }
  return out.sort((a, b) => a.fireAt.localeCompare(b.fireAt) || a.key.localeCompare(b.key));
}

/** Whether a household wall-clock time falls in quiet hours (by default 21:00–07:00). */
export function inQuietHours(wall, from = "21:00", to = "07:00") {
  const t = wall.slice(11, 16);
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

/** The end of the quiet hours a wall-clock time falls in. */
export function quietEnds(wall, from = "21:00", to = "07:00") {
  const day = wall.slice(0, 10);
  const t = wall.slice(11, 16);
  return from > to && t >= from ? `${addDays(day, 1)}T${to}` : `${day}T${to}`;
}

const WATCHED = ["start", "end", "meet", "place", "status"];

/**
 * What to tell the other parents when an event changes, or null if nothing they need to know.
 * Only upcoming events (within 14 days); answers, notes and to-dos don't alert.
 */
export function changeAlert(before, after, { names = {}, now }) {
  if (!after) return null;
  const e = after;
  const day = String(e.start || "").slice(0, 10);
  if (!day || day < now.slice(0, 10) || day > addDays(now.slice(0, 10), 14)) return null;
  const who = e.kid === "both" ? "Family" : names[e.kid] || "";
  const title = `${who ? `${who} · ` : ""}${e.title}`;
  const url = `/#event=${encodeURIComponent(e.id)}`;
  const tag = `ev:${e.id}`;
  const dayLabel = (s) => String(s || "").slice(0, 10);
  const timeOf = (s) => (String(s || "").length > 10 ? String(s).slice(11, 16) : "all day");
  if (!before) {
    // New on the board: only worth a note when it didn't come from the person looking.
    return { title: `New: ${title}`, body: `${dayLabel(e.start)} ${timeOf(e.start)}${e.place ? ` · ${e.place}` : ""}`, url, tag, day };
  }
  if (e.status === "cancelled" && before.status !== "cancelled") {
    return { title: `Cancelled: ${title}`, body: `${dayLabel(e.start)}${e.cancelReason ? ` · ${e.cancelReason}` : ""}`, url, tag, day };
  }
  const changed = WATCHED.filter((k) => (before[k] ?? "") !== (e[k] ?? "") && k !== "status");
  if (!changed.length) return null;
  const parts = [];
  if (changed.includes("start")) {
    parts.push(dayLabel(before.start) !== dayLabel(e.start) ? `now ${dayLabel(e.start)} ${timeOf(e.start)}` : `now ${timeOf(e.start)} (was ${timeOf(before.start)})`);
  }
  if (changed.includes("meet")) parts.push(e.meet ? `meet ${e.meet}${before.meet ? ` (was ${before.meet})` : ""}` : "no meeting time");
  if (changed.includes("place")) parts.push(`at ${e.place || "a new place"}`);
  if (!parts.length && changed.includes("end")) parts.push(`until ${timeOf(e.end)}`);
  return { title: `Changed: ${title}`, body: parts.join(" · "), url, tag, day };
}
