// Calendar files (iCalendar, RFC 5545) for the household's private feeds. Times are written
// in UTC, worked out from the household's wall clock and time zone, so every calendar app
// shows them right without needing time zone definitions in the file.

import { addDays, wallToUtcMs } from "./time.js";

const pad = (n) => String(n).padStart(2, "0");

function utcStamp(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** Text escaped for an iCalendar value. */
export function icsText(s) {
  return String(s ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Lines longer than 75 bytes are folded (continued on the next line after a space). */
export function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

/**
 * @param {object} cal  {name, timezone, items: [{uid, title, start, end, timed, place, description, url}]}
 *   start/end are household wall-clock strings ("YYYY-MM-DDTHH:MM", or "YYYY-MM-DD" when all day;
 *   an all-day end is the last day, inclusive).
 */
export function buildCalendar({ name, timezone, items, now = Date.now() }) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Team Sheet//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(name)}`,
    `X-WR-TIMEZONE:${timezone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const it of items) {
    lines.push("BEGIN:VEVENT", `UID:${it.uid}`, `DTSTAMP:${utcStamp(now)}`);
    if (it.timed) {
      lines.push(`DTSTART:${utcStamp(wallToUtcMs(it.start, timezone))}`, `DTEND:${utcStamp(wallToUtcMs(it.end || it.start, timezone))}`);
    } else {
      const first = it.start.slice(0, 10);
      const last = (it.end || it.start).slice(0, 10);
      lines.push(`DTSTART;VALUE=DATE:${first.replace(/-/g, "")}`, `DTEND;VALUE=DATE:${addDays(last, 1).replace(/-/g, "")}`);
    }
    lines.push(`SUMMARY:${icsText(it.title)}`);
    if (it.place) lines.push(`LOCATION:${icsText(it.place)}`);
    if (it.description) lines.push(`DESCRIPTION:${icsText(it.description)}`);
    if (it.url) lines.push(`URL:${it.url}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
