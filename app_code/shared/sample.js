// The fictional sample board (config/sample-db.json) is dated around the week of
// 12 October 2026. To make a fresh sample household feel alive, every date in it is
// moved forward by whole weeks so that week becomes the current one (weekdays stay right).

import { addDays, isoWeekday } from "./time.js";

export const SAMPLE_WEEK = "2026-10-12"; // a Monday

const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(T.*)?$/;

export function mondayOf(ymd) {
  return addDays(ymd, 1 - isoWeekday(ymd));
}

/** Days to add to the sample so its week lands on the week of `today` (whole weeks). */
export function sampleShiftDays(today) {
  const diff = (Date.parse(mondayOf(today)) - Date.parse(SAMPLE_WEEK)) / 86400000;
  return Math.round(diff / 7) * 7;
}

/** Deep copy of `value` with every date-like string moved by `days`. Ids are left alone. */
export function shiftDates(value, days, key = "") {
  if (Array.isArray(value)) return value.map((v) => shiftDates(v, days));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shiftDates(v, days, k)]));
  }
  if (typeof value === "string" && key !== "id") {
    const m = DATE_PREFIX.exec(value);
    if (m) return addDays(m[1], days) + (m[2] || "");
  }
  return value;
}
