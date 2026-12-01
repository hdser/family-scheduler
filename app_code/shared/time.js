// Board times are household wall-clock strings: "YYYY-MM-DDTHH:MM" or "YYYY-MM-DD" (all day).
// These helpers do arithmetic on them without ever converting to the server's time zone:
// a wall-clock value is treated as if it were UTC, which keeps day and minute maths exact.

const pad = (n) => String(n).padStart(2, "0");

export function hasTime(s) {
  return typeof s === "string" && s.length >= 16 && s[10] === "T";
}

/** Wall-clock string -> milliseconds on a naive (UTC) clock. */
export function wallMs(s) {
  const d = String(s).slice(0, 10).split("-").map(Number);
  const t = hasTime(s) ? String(s).slice(11, 16).split(":").map(Number) : [0, 0];
  return Date.UTC(d[0], d[1] - 1, d[2], t[0], t[1]);
}

/** Naive milliseconds -> "YYYY-MM-DDTHH:MM". */
export function wallStr(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function addMinutes(s, minutes) {
  return wallStr(wallMs(s) + minutes * 60000);
}

export function addDays(ymd, days) {
  return wallStr(wallMs(ymd) + days * 86400000).slice(0, 10);
}

/** ISO weekday, Monday = 1 … Sunday = 7. */
export function isoWeekday(ymd) {
  const dow = new Date(wallMs(ymd)).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** How far a time zone is ahead of UTC at a moment, in minutes. */
export function zoneOffsetMinutes(timeZone, ms) {
  const wall = nowIn(timeZone, new Date(ms));
  return Math.round((wallMs(wall) - Math.floor(ms / 60000) * 60000) / 60000);
}

/** The real moment (UTC milliseconds) of a household wall-clock time, daylight saving included. */
export function wallToUtcMs(wall, timeZone) {
  const naive = wallMs(wall);
  let utc = naive - zoneOffsetMinutes(timeZone, naive) * 60000;
  utc = naive - zoneOffsetMinutes(timeZone, utc) * 60000; // second pass settles the DST edge
  return utc;
}

/** The current wall-clock time in an IANA time zone, as "YYYY-MM-DDTHH:MM". */
export function nowIn(timeZone, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
