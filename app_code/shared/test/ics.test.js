import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCalendar, fold, icsText } from "../ics.js";
import { wallToUtcMs } from "../time.js";
import { workBlocks } from "../plan.js";

test("wall-clock times become the right moment, across daylight saving", () => {
  // Stockholm is UTC+2 in summer and UTC+1 in winter; the clocks went back on 25 Oct 2026.
  assert.equal(new Date(wallToUtcMs("2026-10-24T10:00", "Europe/Stockholm")).toISOString(), "2026-10-24T08:00:00.000Z");
  assert.equal(new Date(wallToUtcMs("2026-10-26T10:00", "Europe/Stockholm")).toISOString(), "2026-10-26T09:00:00.000Z");
  assert.equal(new Date(wallToUtcMs("2026-12-02T18:30", "America/New_York")).toISOString(), "2026-12-02T23:30:00.000Z");
});

test("calendar text is escaped and long lines folded", () => {
  assert.equal(icsText("Hall A, Street 1; bring: water\nand snacks"), "Hall A\\, Street 1\\; bring: water\\nand snacks");
  const long = "DESCRIPTION:" + "å".repeat(60);
  const folded = fold(long);
  for (const line of folded.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(folded.replace(/\r\n /g, ""), long);
});

test("a calendar with a timed and an all-day entry", () => {
  const ics = buildCalendar({
    name: "Lindqvists",
    timezone: "Europe/Stockholm",
    now: Date.parse("2026-12-01T12:00:00Z"),
    items: [
      { uid: "ev:cup@teamsheet", title: "Alva · Autumn Cup", start: "2026-12-05T09:00", end: "2026-12-05T15:00", timed: true, place: "North Arena" },
      { uid: "ev:camp@teamsheet", title: "Theo · Camp", start: "2026-12-07", end: "2026-12-08", timed: false },
    ],
  });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261205T080000Z\r\nDTEND:20261205T140000Z/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261207\r\nDTEND;VALUE=DATE:20261209/);
  assert.match(ics, /LOCATION:North Arena/);
  assert.match(ics, /END:VCALENDAR\r\n$/);
});

test("work shifts on the same day merge into one block; dated shifts and weekly ones in range count", () => {
  const timetable = [
    { person: "sam", kind: "work", date: "2026-12-03", start: "07:00", end: "11:00", place: "Ward 5" },
    { person: "sam", kind: "work", date: "2026-12-03", start: "11:00", end: "15:00", place: "Ward 6" },
    { person: "sam", kind: "work", date: "2026-12-04", start: "18:00", end: "22:00" },
    { person: "sam", kind: "work", day: 1, start: "08:00", end: "12:00", from: "2026-12-01", to: "2026-12-31" },
    { person: "robin", kind: "work", date: "2026-12-03", start: "09:00", end: "17:00" },
    { person: "sam", kind: "school", date: "2026-12-03", start: "18:00", end: "19:00" },
  ];
  const blocks = workBlocks(timetable, "sam", "2026-12-01", "2026-12-07");
  assert.deepEqual(blocks.map((b) => [b.key, b.start, b.end, b.place]), [
    ["w:2026-12-03:0700", "2026-12-03T07:00", "2026-12-03T15:00", "Ward 5, Ward 6"],
    ["w:2026-12-04:1800", "2026-12-04T18:00", "2026-12-04T22:00", ""],
    ["w:2026-12-07:0800", "2026-12-07T08:00", "2026-12-07T12:00", ""],
  ]);
});
