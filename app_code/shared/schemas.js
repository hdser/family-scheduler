// JSON schemas for the two things the board asks Claude to read: events in a message,
// and slots in a timetable or roster. They mirror the prompts in board/index.src.html
// ("Fill in from a message" and "Read a timetable"), and the board's own clean-up
// (normItem, readSchedule) still validates every value afterwards.

const nullable = (type) => ({ anyOf: [{ type }, { type: "null" }] });

export const EVENT_KINDS = ["social", "match", "tournament", "training", "team", "meet", "camp", "other"];

export const EVENTS_SCHEMA = {
  type: "object",
  properties: {
    events: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          kid: { type: "string" },
          kind: { type: "string", enum: EVENT_KINDS },
          date: nullable("string"),
          start: nullable("string"),
          end: nullable("string"),
          meet: nullable("string"),
          place: nullable("string"),
          club: nullable("string"),
          rsvpBy: nullable("string"),
          notes: { type: "string" },
          url: nullable("string"),
        },
        required: ["title", "kid", "kind", "date", "start", "end", "meet", "place", "club", "rsvpBy", "notes", "url"],
        additionalProperties: false,
      },
    },
    missing: { type: "string" },
  },
  required: ["events", "missing"],
  additionalProperties: false,
};

export const SLOTS_SCHEMA = {
  type: "object",
  properties: {
    slots: {
      type: "array",
      items: {
        type: "object",
        properties: {
          day: nullable("integer"),
          date: nullable("string"),
          start: { type: "string" },
          end: { type: "string" },
          label: { type: "string" },
          place: { type: "string" },
          note: { type: "string" },
        },
        required: ["day", "date", "start", "end", "label", "place", "note"],
        additionalProperties: false,
      },
    },
  },
  required: ["slots"],
  additionalProperties: false,
};

export const SCHEMAS = { events: EVENTS_SCHEMA, slots: SLOTS_SCHEMA };
