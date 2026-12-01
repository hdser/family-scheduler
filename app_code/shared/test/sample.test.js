import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleShiftDays, shiftDates, mondayOf } from "../sample.js";
import { nowIn, addMinutes, isoWeekday } from "../time.js";

test("the sample week moves onto the current week in whole weeks", () => {
  assert.equal(sampleShiftDays("2026-10-14"), 0);
  assert.equal(sampleShiftDays("2026-12-01"), 49);
  assert.equal(mondayOf("2026-12-06"), "2026-11-30");
});

test("dates move, times, offsets and ids stay", () => {
  const out = shiftDates(
    { id: "ev-20261017-x", start: "2026-10-17T09:00", due: "2026-10-14", at: "2026-10-11T20:10:00+02:00", n: 3, title: "Cup" },
    7,
  );
  assert.deepEqual(out, { id: "ev-20261017-x", start: "2026-10-24T09:00", due: "2026-10-21", at: "2026-10-18T20:10:00+02:00", n: 3, title: "Cup" });
});

test("wall-clock helpers", () => {
  assert.equal(addMinutes("2026-10-25T23:30", 90), "2026-10-26T01:00");
  assert.equal(isoWeekday("2026-10-12"), 1);
  assert.equal(isoWeekday("2026-10-18"), 7);
  assert.equal(nowIn("Europe/Stockholm", new Date("2026-12-01T10:00:00Z")), "2026-12-01T11:00");
});
