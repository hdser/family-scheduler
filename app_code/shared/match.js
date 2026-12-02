// Which existing events a new item (read from a message or an email) is probably about.
// A port of the board's fillCandidates, so the add sheet and email intake agree:
// same day 3 points (a day apart 1), same club 2, same kind 1, a shared word in the title 1,
// a shared word in the place 1. Scores of 4 or more count as "the same event".

import { wallMs } from "./time.js";

export const SAME_EVENT = 4;

const words = (t) =>
  String(t || "")
    .toLowerCase()
    .replace(/[^a-z0-9åäöéü ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3);

/** Candidates for {date, kid, club, kind, title, place}, best first, with scores of 2 or more. */
export function matchEvents(item, events) {
  if (!item.date) return [];
  const d0 = wallMs(item.date);
  const tw = words(item.title);
  const pw = words(item.place);
  return events
    .filter((e) => {
      if (e.hidden || e.cancelsRoutine || e.overrideRoutine || !e.start) return false;
      if (item.kid && e.kid && item.kid !== e.kid && item.kid !== "both" && e.kid !== "both") return false;
      return Math.abs(Math.round((wallMs(String(e.start).slice(0, 10)) - d0) / 864e5)) <= 3;
    })
    .map((e) => {
      const days = Math.abs(Math.round((wallMs(String(e.start).slice(0, 10)) - d0) / 864e5));
      const score =
        (days === 0 ? 3 : days === 1 ? 1 : 0) +
        (item.club && e.club === item.club ? 2 : 0) +
        (item.kind && e.kind === item.kind ? 1 : 0) +
        (words(e.title).some((w) => tw.includes(w)) ? 1 : 0) +
        (item.place && e.place && words(e.place).some((w) => pw.includes(w)) ? 1 : 0);
      return { event: e, score };
    })
    .filter((c) => c.score >= 2)
    .sort((a, b) => b.score - a.score);
}
