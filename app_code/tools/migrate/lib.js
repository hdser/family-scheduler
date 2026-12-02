// Turning a board's data into a Team Sheet household, for import.mjs.
//
// Two kinds of input:
//   - the old claude.ai board: an ArtifactData dump (a folder of <collection>/<id>.json, or
//     one JSON file {collection: {id: doc}}), plus the family's private/family.json for the
//     household's settings and its people
//   - a Team Sheet export (Settings → Your data → Download), which has both
// Either way the result is {household, people, board, skipped}: what import.mjs writes.

import fs from "node:fs";
import path from "node:path";
import { PERSON_ID } from "../../shared/people.js";

export const BOARD_COLLECTIONS = ["events", "todos", "routine", "clubs", "timetable", "breaks"];
export const EXPORT_FORMAT = "team-sheet-household";

/** A dump folder or JSON file, as {collection: {id: doc}}. */
export function loadDump(file) {
  const stat = fs.statSync(file);
  if (!stat.isDirectory()) return JSON.parse(fs.readFileSync(file, "utf8"));
  const out = {};
  for (const col of fs.readdirSync(file, { withFileTypes: true })) {
    if (!col.isDirectory()) continue;
    const dir = path.join(file, col.name);
    out[col.name] = {};
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort()) {
      out[col.name][f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    }
  }
  return out;
}

const isExport = (x) => x?.format === EXPORT_FORMAT;

/** Whatever was given, as {household, people, board, skipped}. */
export function normalize(input, familyConfig = null) {
  if (isExport(input)) return fromExport(input);
  if (!familyConfig) throw new Error("A board dump needs the family's settings too (--family private/family.json).");
  return fromBoard(input, familyConfig);
}

/** The old board's dump and private/family.json. */
export function fromBoard(dump, cfg) {
  const b = cfg.board || {};
  const household = clean({
    name: b.title || "Our family",
    timezone: b.timezone || "Europe/Stockholm",
    locale: "en",
    area: b.home_area,
    fillContext: b.fill_context,
    examples: cfg.examples?.party ? { party: cfg.examples.party } : undefined,
    league: cfg.league?.team_prefix || cfg.league?.team_match ? clean({ teamPrefix: cfg.league.team_prefix, teamMatch: cfg.league.team_match }) : undefined,
    clubs: (cfg.clubs || []).map((c) => clean({ id: c.id, logoName: c.logo_name, sport: c.sport, match: c.match })),
  });
  const people = {};
  (cfg.kids || []).forEach((k, i) => {
    people[k.id] = clean({ kind: "kid", name: k.name, initial: k.initial || k.name[0].toUpperCase(), order: i + 1 });
  });
  (cfg.adults || []).forEach((a, i) => {
    people[a.id] = { kind: "adult", name: a.name, initial: a.name[0].toUpperCase(), order: 10 + i };
  });
  const board = Object.fromEntries(BOARD_COLLECTIONS.map((c) => [c, dump[c] || {}]));
  const skipped = Object.keys(dump).filter((c) => !BOARD_COLLECTIONS.includes(c));
  return { household, people, board, skipped, owner: cfg.owner?.name || "" };
}

/** A Team Sheet export. The forwarding address isn't restored: a new one is made in Settings. */
export function fromExport(exp) {
  const { forwardAddress, createdAt, sample, ...household } = exp.household || {};
  const owner = (exp.members || []).find((m) => m.owner);
  const board = Object.fromEntries(BOARD_COLLECTIONS.map((c) => [c, exp.board?.[c] || {}]));
  const skipped = ["review", "intake", "meta", "members", "calendarLinks", "usage"].filter((k) => exp[k] && Object.keys(exp[k]).length);
  return { household, people: exp.people || {}, board, skipped, ownerPersonId: owner?.personId || null };
}

function clean(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ""));
}

/** What's wrong with it, as sentences; empty when it can be imported. */
export function problems({ household, people, board }) {
  const out = [];
  if (!household.name) out.push("The household has no name.");
  if (!household.timezone) out.push("The household has no time zone.");
  try {
    new Intl.DateTimeFormat("en", { timeZone: household.timezone });
  } catch {
    out.push(`"${household.timezone}" isn't a time zone.`);
  }
  const ids = Object.keys(people);
  if (!ids.length) out.push("There's nobody on the board (no kids or adults).");
  for (const id of ids) {
    if (!PERSON_ID.test(id) || id === "both") out.push(`"${id}" can't be a person's id (lower-case letters and digits, not "both").`);
    if (!["kid", "adult"].includes(people[id].kind)) out.push(`${id} is neither a kid nor an adult.`);
  }
  const known = new Set([...ids, "both"]);
  const unknown = new Map();
  const check = (col, id, who) => {
    for (const p of [who].flat()) if (p && !known.has(p)) unknown.set(p, `${col}/${id}`);
  };
  for (const [id, e] of Object.entries(board.events)) check("events", id, e.kid);
  for (const [id, r] of Object.entries(board.routine)) check("routine", id, r.kid);
  for (const [id, t] of Object.entries(board.todos)) check("todos", id, t.kid);
  for (const [id, c] of Object.entries(board.clubs)) check("clubs", id, c.kids);
  for (const [id, t] of Object.entries(board.timetable)) check("timetable", id, t.person);
  for (const [id, b] of Object.entries(board.breaks)) check("breaks", id, b.who);
  for (const [p, where] of unknown) out.push(`"${p}" (in ${where}) isn't one of the people: ${ids.join(", ")}.`);
  for (const [col, docs] of Object.entries(board)) {
    for (const id of Object.keys(docs)) if (!id || id.includes("/") || /^__.*__$/.test(id)) out.push(`${col}/${id} isn't a usable id.`);
  }
  return out;
}

/** "events 213, routine 9, …" */
export function summary({ household, people, board, skipped }) {
  const who = Object.entries(people)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([id, p]) => `${p.name} (${p.kind}, ${id})`)
    .join(", ");
  return [
    `Household: ${household.name} · ${household.timezone}`,
    `People: ${who}`,
    `Board: ${BOARD_COLLECTIONS.map((c) => `${c} ${Object.keys(board[c]).length}`).join(", ")}`,
    skipped.length ? `Not imported: ${skipped.join(", ")} (written by the server, or rebuilt)` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
