// What the board commits the family to between two dates: dated events plus the weekly
// sessions that actually happen. A port of scripts/calendar_plan.py (the rules the
// calendar sync has used since October 2026), so the widget, reminders and calendar
// feeds all agree with each other. test/plan.test.js checks it against the Python.

import { addDays, addMinutes, hasTime, isoWeekday, wallMs } from "./time.js";

/** Assumed length when an event has a start but no end. */
export const DEFAULT_MINUTES = { match: 90, tournament: 300, training: 90, team: 120, meet: 150, fan: 150, social: 120 };

/** An event counts when it isn't tentative or declined, and an optional one only when someone is going. */
export function committed(e) {
  return e.status !== "tentative" && e.attend !== "not" && (!e.optional || e.attend === "going");
}

/** Weekly sessions that take place on one date, after skips, switches and "yields to" rules. */
export function routineDay(ymd, routine, events) {
  const dow = isoWeekday(ymd);
  const marks = events.filter((e) => (e.cancelsRoutine || e.overrideRoutine) && String(e.start).slice(0, 10) === ymd);
  const out = routine
    .filter((r) => Number(r.day) === dow)
    .map((r) => ({
      ...r,
      _s: `${ymd}T${r.start}`,
      _e: `${ymd}T${r.end}`,
      _cancel: marks.some((m) => m.cancelsRoutine === r.id),
      _override: marks.some((m) => m.overrideRoutine === r.id),
    }));
  for (const o of out) {
    if (o._cancel) continue;
    if (out.some((x) => x.yieldsTo === o.id && x._override && !x._cancel)) {
      o._cancel = true;
      continue;
    }
    if (o.yieldsTo && !o._override && out.some((x) => x.id === o.yieldsTo && !x._cancel)) o._cancel = true;
  }
  return out.filter((o) => !o._cancel);
}

/**
 * Everything the family is committed to from `from` to `to` (inclusive dates), sorted by start.
 * `now` is household wall-clock time; anything already over is left out.
 * Weekly sessions are expanded at most `routineDays` days ahead (the calendar sync used 3 weeks).
 */
export function agenda({ events = [], routine = [], from, to, now, routineDays = 21 }) {
  const items = [];
  for (const e of events) {
    if (e.cancelsRoutine || e.overrideRoutine || e.hidden) continue;
    if (e.status === "cancelled" || e.status === "tentative") continue;
    if (!committed(e) || !e.start) continue;
    const timed = hasTime(e.start);
    const day = String(e.start).slice(0, 10);
    let end = e.end || null;
    if (!timed) {
      const last = end ? String(end).slice(0, 10) : day;
      if (last < from || day > to) continue;
    } else {
      if (day < from || day > to) continue;
      if (!end) end = addMinutes(e.start, DEFAULT_MINUTES[e.kind] ?? 90);
      if (end < now) continue;
    }
    items.push({
      key: `ev:${e.id}`,
      type: "event",
      id: e.id,
      kid: e.kid || "both",
      title: e.title || "",
      kind: e.kind || "other",
      start: e.start,
      end,
      timed,
      meet: timed && e.meet && `${day}T${e.meet}` < e.start ? e.meet : null,
      place: e.place || "",
      link: `#event=${encodeURIComponent(e.id)}`,
    });
  }
  const lastRoutineDay = [to, addDays(from, routineDays - 1)].sort()[0];
  for (let d = from; d <= lastRoutineDay; d = addDays(d, 1)) {
    for (const r of routineDay(d, routine, events)) {
      if (r._e < now) continue;
      items.push({
        key: `r:${r.id}:${d}`,
        type: "routine",
        id: r.id,
        kid: r.kid || "both",
        title: r.label || "",
        kind: "training",
        start: r._s,
        end: r._e,
        timed: true,
        meet: null,
        place: r.place || "",
        link: `#routine=${encodeURIComponent(r.id)}@${d}`,
      });
    }
  }
  return items.sort((a, b) => wallMs(a.start) - wallMs(b.start) || a.key.localeCompare(b.key));
}

/** A person's slots on one date, as the board shows them (dated ones, and weekly ones in range). */
export function slotsOn(timetable, person, ymd) {
  const dow = isoWeekday(ymd);
  return timetable.filter((s) => {
    if (s.person !== person) return false;
    if (s.date) return s.date === ymd;
    if (Number(s.day) !== dow) return false;
    if (s.from && ymd < s.from) return false;
    if (s.to && ymd > s.to) return false;
    return true;
  });
}

/**
 * One person's work from `from` to `to`, with shifts that touch on the same day merged into
 * one block (one calendar entry and one reminder per working day, as the old sync did).
 */
export function workBlocks(timetable, person, from, to) {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const shifts = slotsOn(timetable, person, d)
      .filter((s) => s.kind === "work" && s.start && s.end)
      .map((s) => ({ start: s.start, end: s.end, label: s.label || "Work", place: s.place || "" }))
      .sort((a, b) => a.start.localeCompare(b.start));
    for (const s of shifts) {
      const last = out.at(-1);
      if (last && last.date === d && s.start <= last.endTime) {
        if (s.end > last.endTime) last.endTime = s.end;
        if (s.place && !last.places.includes(s.place)) last.places.push(s.place);
      } else {
        out.push({ date: d, startTime: s.start, endTime: s.end, label: s.label, places: s.place ? [s.place] : [] });
      }
    }
  }
  return out.map((b) => ({
    key: `w:${b.date}:${b.startTime.replace(":", "")}`,
    start: `${b.date}T${b.startTime}`,
    end: `${b.date}T${b.endTime}`,
    label: b.label,
    place: b.places.join(", "),
  }));
}
