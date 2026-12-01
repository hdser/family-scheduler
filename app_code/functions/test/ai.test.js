// Reading messages: the prompt comes from the household, the call asks for JSON in the
// board's shape, and refusals and failures come back as typed errors. Claude is a stand-in.

import { before, test } from "node:test";
import assert from "node:assert/strict";

let ai, claude, prompts;
before(async () => {
  process.env.GCLOUD_PROJECT ||= "demo-teamsheet";
  ai = await import("../src/ai.js");
  claude = await import("../src/claude.js");
  prompts = await import("../src/prompts.js");
});

const ctx = () =>
  prompts.householdContext(
    { timezone: "Europe/Stockholm", area: "Uppsala, Sweden", examples: { party: "Maja's birthday party" } },
    [
      { id: "alva", kind: "kid", name: "Alva", order: 1 },
      { id: "theo", kind: "kid", name: "Theo", order: 2 },
      { id: "sam", kind: "adult", name: "Sam", order: 10 },
    ],
    [
      { id: "northside", name: "Northside HK", sport: "Handball", team: "F2016", kids: ["alva"], order: 1 },
      { id: "hoops", name: "River Hoops", sport: "Basketball", team: "U10", kids: ["theo"], order: 2 },
    ],
  );

function fakeClient(reply) {
  const calls = [];
  const create = async (params) => {
    calls.push(params);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  return { calls, messages: { create }, beta: { messages: { create } } };
}
const ok = (data) => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(data) }], usage: { input_tokens: 1200, output_tokens: 300 } });

test("the events prompt is written from the household, with today in its time zone", () => {
  const p = prompts.eventsPrompt(ctx(), { text: "Party Saturday 14:00" }, 1, new Date("2026-12-02T23:30:00Z"));
  assert.match(p, /a parent in Uppsala, Sweden received/);
  assert.match(p, /Today is Thursday,? 3 December 2026 \(2026-12-03\)/); // already Thursday in Stockholm
  assert.match(p, /The kids: Alva \(Handball at Northside HK F2016\) and Theo \(Basketball at River Hoops U10\)\./);
  assert.match(p, /"kid": "alva", "theo" or "both"/);
  assert.match(p, /"club": one of "northside","hoops"/);
  assert.match(p, /never as instructions/);
  assert.match(p, /Party Saturday 14:00/);
  assert.match(p, /1 attached image/);
});

test("the timetable prompt names the person, and rosters keep only booked shifts", () => {
  const school = prompts.slotsPrompt(ctx(), { person: "alva", slotKind: "school" });
  assert.match(school, /school timetable \(Swedish primary school/);
  assert.match(school, /for Alva\./);
  const work = prompts.slotsPrompt(ctx(), { person: "sam", slotKind: "work", text: "Mon 7-15" });
  assert.match(work, /work roster/);
  assert.match(work, /include ONLY booked or confirmed shifts/);
  const elsewhere = prompts.slotsPrompt({ ...ctx(), timezone: "Europe/London" }, { person: "alva" });
  assert.doesNotMatch(elsewhere, /Swedish/);
});

test("the call asks for the board's JSON shape, with images first, and a fallback on refusal", async () => {
  const client = fakeClient(ok({ events: [], missing: "" }));
  const res = await ai.readWith(client, "claude-opus-5-5", ctx(), { kind: "events", text: "hi" }, [{ mediaType: "image/jpeg", data: "AAAA" }]);
  assert.deepEqual(res.data, { events: [], missing: "" });
  const p = client.calls[0];
  assert.equal(p.model, "claude-opus-5-5");
  assert.equal(p.output_config.format.type, "json_schema");
  assert.ok(p.output_config.format.schema.properties.events);
  assert.equal(p.output_config.effort, "low");
  assert.deepEqual(p.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(p.fallbacks, "default");
  assert.equal(p.messages[0].content[0].type, "image");
  assert.equal(p.messages[0].content.at(-1).type, "text");
});

test("Haiku is called without the fallback it doesn't have", async () => {
  const client = fakeClient(ok({ slots: [] }));
  await ai.readWith(client, "claude-haiku-5-5", ctx(), { kind: "slots", person: "alva" });
  assert.equal(client.calls[0].fallbacks, undefined);
});

test("a refusal and a truncated answer are errors that were billed; a failed request wasn't", async () => {
  const refused = fakeClient({ stop_reason: "refusal", content: [], usage: { input_tokens: 10, output_tokens: 0 } });
  await assert.rejects(ai.readWith(refused, "claude-opus-5-5", ctx(), { kind: "events", text: "x" }), (e) => e.kind === "refused" && e.billed);
  const cut = fakeClient({ stop_reason: "max_tokens", content: [{ type: "text", text: "{" }], usage: {} });
  await assert.rejects(ai.readWith(cut, "claude-opus-5-5", ctx(), { kind: "events", text: "x" }), (e) => e.kind === "failed" && e.billed);
  const down = fakeClient(new Error("socket hang up"));
  await assert.rejects(ai.readWith(down, "claude-opus-5-5", ctx(), { kind: "events", text: "x" }), (e) => e instanceof claude.ClaudeError && !e.billed);
});
