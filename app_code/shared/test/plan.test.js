import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { agenda, routineDay, committed } from "../plan.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const sample = JSON.parse(fs.readFileSync(path.join(repo, "config/sample-db.json"), "utf8"));
const asList = (col) => Object.entries(sample[col] || {}).map(([id, v]) => ({ id, ...v }));

test("committed follows the board's rule", () => {
  assert.equal(committed({ status: "confirmed" }), true);
  assert.equal(committed({ status: "tentative" }), false);
  assert.equal(committed({ attend: "not" }), false);
  assert.equal(committed({ optional: true }), false);
  assert.equal(committed({ optional: true, attend: "going" }), true);
});

test("a session that yields to another is skipped, unless switched for the day", () => {
  const routine = [
    { id: "r-swim-wed", day: 3, start: "17:00", end: "18:00", yieldsTo: "r-hb-wed" },
    { id: "r-hb-wed", day: 3, start: "17:30", end: "19:00" },
  ];
  const wed = "2026-10-14";
  assert.deepEqual(routineDay(wed, routine, []).map((r) => r.id), ["r-hb-wed"]);
  const switched = [{ id: "o-r-swim-wed-20261014", start: wed, overrideRoutine: "r-swim-wed" }];
  assert.deepEqual(routineDay(wed, routine, switched).map((r) => r.id), ["r-swim-wed"]);
  const skipped = [{ id: "x-r-hb-wed-20261014", start: wed, cancelsRoutine: "r-hb-wed" }];
  assert.deepEqual(routineDay(wed, routine, skipped).map((r) => r.id), ["r-swim-wed"]);
});

test("agenda leaves out what is already over", () => {
  const events = [{ id: "a", title: "Match", kind: "match", start: "2026-10-12T10:00" }];
  assert.equal(agenda({ events, from: "2026-10-12", to: "2026-10-12", now: "2026-10-12T11:00" }).length, 1);
  assert.equal(agenda({ events, from: "2026-10-12", to: "2026-10-12", now: "2026-10-12T11:31" }).length, 0);
});

test("matches scripts/calendar_plan.py on the sample board", (t) => {
  let python = "python3";
  try {
    execFileSync(python, ["--version"]);
  } catch {
    t.skip("python3 not available");
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "plan-"));
  for (const col of ["events", "routine"]) {
    fs.mkdirSync(path.join(tmp, col));
    for (const [id, v] of Object.entries(sample[col])) fs.writeFileSync(path.join(tmp, col, `${id}.json`), JSON.stringify(v));
  }
  const out = path.join(tmp, "plan.json");
  const [from, to, now] = ["2026-10-10", "2026-10-30", "2026-10-10T12:35"];
  execFileSync(python, [path.join(repo, "scripts/calendar_plan.py"), from, to, now], {
    env: { ...process.env, FAMILY_CONFIG: path.join(repo, "private.example/family.json"), BOARD_DUMP: tmp, PLAN_OUT: out },
    stdio: "pipe",
  });
  const py = JSON.parse(fs.readFileSync(out, "utf8"));
  const js = agenda({ events: asList("events"), routine: asList("routine"), from, to, now });
  assert.deepEqual(js.map((i) => i.key).sort(), py.map((o) => o.key).sort());
  const pyEnd = Object.fromEntries(py.filter((o) => !o.body.allDay).map((o) => [o.key, o.body.endTime.slice(0, 16)]));
  for (const i of js.filter((x) => x.timed)) assert.equal(i.end, pyEnd[i.key], i.key);
  assert.ok(js.length > 5, "the sample board should produce a real agenda");
});
