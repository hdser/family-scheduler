// The import tool: reading the old board's data and an export (always), and writing a
// household and restoring one from its export (against the emulators: npm run test:emulator).

import { before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fromBoard, loadDump, normalize, problems, summary } from "../lib.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
// Fictional data only: the sample board and the example family settings.
const sample = JSON.parse(fs.readFileSync(path.join(repo, "config/sample-db.json"), "utf8"));
const family = JSON.parse(fs.readFileSync(path.join(repo, "private.example/family.json"), "utf8"));
const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST);

test("the old board: settings and people from family.json, the board as it was", () => {
  const data = fromBoard(sample, family);
  assert.equal(data.household.name, "Lindqvist Team Sheet");
  assert.equal(data.household.timezone, "Europe/Stockholm");
  assert.equal(data.household.area, "Uppsala, Sweden");
  assert.deepEqual(data.household.league, { teamPrefix: "Northside ", teamMatch: "northside" });
  assert.deepEqual(data.household.clubs[2], { id: "seals", logoName: "Seals SK", sport: "swimming" });
  assert.deepEqual(data.people.alva, { kind: "kid", name: "Alva", initial: "A", order: 1 });
  assert.deepEqual(data.people.robin, { kind: "adult", name: "Robin", initial: "R", order: 11 });
  assert.equal(data.owner, "Sam");
  assert.deepEqual(data.board.events, sample.events); // same ids, same fields
  assert.deepEqual(data.skipped, ["meta"]);
  assert.deepEqual(problems(data), []);
  assert.match(summary(data), /events 6, todos 3, routine 5, clubs 4, timetable 14, breaks 1/);
});

test("a dump folder reads the same as the JSON file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dump-"));
  for (const [col, docs] of Object.entries(sample)) {
    fs.mkdirSync(path.join(dir, col));
    for (const [id, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, col, `${id}.json`), JSON.stringify(doc));
  }
  assert.deepEqual(loadDump(dir), sample);
  fs.rmSync(dir, { recursive: true });
});

test("someone on the board who isn't one of the people stops the import", () => {
  const dump = structuredClone(sample);
  dump.events["ev-x"] = { title: "Party", kid: "maja", start: "2026-12-05" };
  dump.timetable["tt-x"] = { person: "kim", kind: "work", day: 1, start: "08:00", end: "16:00" };
  const wrong = problems(fromBoard(dump, family));
  assert.equal(wrong.length, 2);
  assert.match(wrong[0], /"maja" \(in events\/ev-x\) isn't one of the people/);
  assert.match(wrong[1], /"kim" \(in timetable\/tt-x\)/);
  assert.throws(() => normalize(sample), /needs the family's settings/);
});

test("an export: everything but the forwarding address, and who owned it", () => {
  const data = normalize({
    format: "team-sheet-household",
    household: { name: "The Ekdahls", timezone: "Europe/Oslo", forwardAddress: "ek-abc@in.example", createdAt: "2026-11-01T00:00:00.000Z", trustedSenders: ["@club.no"] },
    people: { ella: { kind: "kid", name: "Ella", order: 1 }, kim: { kind: "adult", name: "Kim", order: 10 } },
    members: [{ name: "Kim", role: "owner", personId: "kim", owner: true }],
    board: { events: { e1: { title: "Cup", kid: "ella", start: "2026-12-05" } } },
    review: { r1: { title: "?" } },
  });
  assert.deepEqual(data.household, { name: "The Ekdahls", timezone: "Europe/Oslo", trustedSenders: ["@club.no"] });
  assert.equal(data.ownerPersonId, "kim");
  assert.deepEqual(data.board.todos, {});
  assert.deepEqual(data.skipped, ["review", "members"]);
  assert.deepEqual(problems(data), []);
});

describeEmulator();

function describeEmulator() {
  let db, write, exp;
  before(async () => {
    if (!emulator) return;
    const { getApps, initializeApp } = await import("firebase-admin/app");
    if (!getApps().length) initializeApp({ projectId: "demo-teamsheet" });
    db = (await import("firebase-admin/firestore")).getFirestore();
    write = await import("../write.js");
    exp = await import("../../../functions/src/data.js");
  });

  const read = async (fid, col) => Object.fromEntries((await db.collection(`families/${fid}/${col}`).get()).docs.map((d) => [d.id, d.data()]));

  test("importing the old board makes a household its owner opens", { skip: !emulator }, async () => {
    const data = fromBoard(sample, family);
    const owner = { uid: "imp-sam", name: "Sam Lindqvist", email: "sam@example.com" };
    await db.doc("users/imp-sam").set({ defaultFamilyId: "an-empty-one" });
    const res = await write.writeHousehold(db, data, { owner, personId: write.ownerPerson(data, { ownerName: owner.name }) });

    assert.equal(res.previous, "an-empty-one");
    assert.deepEqual(res.counts, { people: 4, events: 6, todos: 3, routine: 5, clubs: 4, timetable: 14, breaks: 1 });
    const fam = (await db.doc(`families/${res.fid}`).get()).data();
    assert.equal(fam.ownerUid, "imp-sam");
    assert.equal(fam.name, "Lindqvist Team Sheet");
    const member = (await db.doc(`families/${res.fid}/members/imp-sam`).get()).data();
    assert.equal(member.role, "owner");
    assert.equal(member.personId, "sam");
    assert.equal(member.uid, "imp-sam");
    assert.equal((await db.doc("users/imp-sam").get()).get("defaultFamilyId"), res.fid);
    const events = await read(res.fid, "events");
    for (const [id, e] of Object.entries(sample.events)) assert.deepEqual(events[id], { ...e, updatedBy: "imp-sam" });
    assert.deepEqual(await read(res.fid, "timetable"), sample.timetable);

    // A newer dump into the same household replaces the board, and keeps the members.
    const newer = structuredClone(sample);
    delete newer.events[Object.keys(newer.events)[0]];
    const again = await write.writeHousehold(db, fromBoard(newer, family), { owner, into: res.fid });
    assert.equal(again.fid, res.fid);
    assert.equal(again.counts.events, 5);
    assert.equal((await db.doc(`families/${res.fid}/members/imp-sam`).get()).get("personId"), "sam");
    await assert.rejects(write.writeHousehold(db, data, { owner: { uid: "someone-else" }, into: res.fid }), /isn't/);
  });

  test("a restore: export, delete, import the export, and the board is the same", { skip: !emulator }, async () => {
    const owner = { uid: "rst-kim", name: "Kim", email: "kim@example.com" };
    const first = await write.writeHousehold(db, fromBoard(sample, family), { owner, personId: "robin" });
    const backup = JSON.parse(JSON.stringify(await exp.householdExport(first.fid)));
    const before = Object.fromEntries(await Promise.all(["people", "events", "todos", "routine", "clubs", "timetable", "breaks"].map(async (c) => [c, await read(first.fid, c)])));

    await exp.removeHousehold(first.fid);
    assert.equal((await db.doc(`families/${first.fid}`).get()).exists, false);

    const data = normalize(backup);
    assert.deepEqual(problems(data), []);
    const restored = await write.writeHousehold(db, data, { owner, personId: write.ownerPerson(data) });
    assert.notEqual(restored.fid, first.fid);
    for (const [col, docs] of Object.entries(before)) assert.deepEqual(await read(restored.fid, col), docs, col);
    assert.equal((await db.doc(`families/${restored.fid}/members/rst-kim`).get()).get("personId"), "robin");
    const fam = (await db.doc(`families/${restored.fid}`).get()).data();
    assert.equal(fam.name, "Lindqvist Team Sheet");
    assert.deepEqual(fam.clubs, fromBoard(sample, family).household.clubs);
  });
}
