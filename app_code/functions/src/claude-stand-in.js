// A stand-in for Claude, used only in the local emulators (CLAUDE_STAND_IN=1 in
// functions/.env.demo-teamsheet), so the whole app can be tried and tested without an API
// key. It answers in the right shape with a plausible reading: one event, on the date written
// in the text (YYYY-MM-DD) or three days from "today" in the prompt, for the first child it
// names, titled with the first line of text.

export function standInClient() {
  const create = async (params) => {
    const prompt = params.messages[0].content.at(-1).text;
    const schema = params.output_config.format.schema;
    const today = /\((\d{4}-\d{2}-\d{2})\)/.exec(prompt)?.[1] || /Today is (\d{4}-\d{2}-\d{2})/.exec(prompt)?.[1] || "2026-01-01";
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 3);
    const date = d.toISOString().slice(0, 10);
    const kid = /"kid": "([a-z0-9_-]+)"/.exec(prompt)?.[1] || "both";
    const text = /"""\n([\s\S]*?)\n"""/.exec(prompt)?.[1] || "";
    const written = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text)?.[1];
    const title = (text.split("\n").find((l) => l.trim()) || "Event").replace(/^\(.*\)$/, "Event").replace(/\s*\d{4}-\d{2}-\d{2}\s*/, " ").trim().slice(0, 60);
    const event = { title, kid, kind: "other", date: written || date, start: "10:00", end: null, meet: null, place: null, club: null, rsvpBy: null, notes: "", url: null };
    let data;
    if (schema.properties.slots) {
      // A date in the text: a one-off dated slot; otherwise a weekly one.
      data = written
        ? { slots: [{ day: null, date: written, start: "10:00", end: "12:00", label: title, place: "", note: "" }] }
        : { slots: [{ day: 1, date: null, start: "08:30", end: "14:00", label: "School", place: "", note: "" }] };
    }
    else if (schema.properties.items) data = { items: [{ op: "add", target: null, ...event, certain: true, why: "Stand-in reading" }], summary: `Stand-in: ${title}` };
    else data = { events: [event], missing: "" };
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(data) }], usage: { input_tokens: 0, output_tokens: 0 } };
  };
  return { messages: { create }, beta: { messages: { create } } };
}
