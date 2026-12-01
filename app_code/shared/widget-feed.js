// What the Android widget shows: the household's next commitments, already worked out, with
// names and colours. Built on the server for the connected app (functions/src/widget.js) and
// in the page for the demo app, from the same rules (plan.js).

import { agenda } from "./plan.js";
import { addDays, nowIn } from "./time.js";

export const WIDGET_MAX_DAYS = 14;

export function widgetFeed({ family, events, routine, people, days = 7, at = new Date() }) {
  const timezone = family.timezone || "Europe/Stockholm";
  const now = nowIn(timezone, at);
  const from = now.slice(0, 10);
  const to = addDays(from, Math.max(1, Math.min(WIDGET_MAX_DAYS, days)) - 1);
  const who = Object.fromEntries(people.map((p) => [p.id, p]));
  const items = agenda({ events, routine, from, to, now }).slice(0, 20);
  return {
    household: family.name || "",
    timezone,
    now,
    generatedAt: at.toISOString(),
    items: items.map((i) => ({
      key: i.key,
      title: i.title,
      who: i.kid === "both" ? "Family" : who[i.kid]?.name || "",
      colour: who[i.kid]?.colour || "#475467",
      start: i.start,
      end: i.end,
      timed: i.timed,
      meet: i.meet,
      place: i.place,
      link: i.link,
    })),
  };
}
