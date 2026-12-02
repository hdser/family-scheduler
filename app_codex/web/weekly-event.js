import { addDays, firstWeeklyDate } from '../shared/schedule.js';
import { dateLabel, displayTime, H, icon, personName } from './ui.js';

const dateFormat = { day: 'numeric', month: 'short', year: 'numeric' };
const weekMs = 7 * 86400000;
export const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// Only weekly school timetables are suspended during the person's school holidays.
function schoolHolidays(row, breaks) {
  if (row.kind !== 'school') return [];
  return breaks.filter(b => {
    const people = b.who || b.personIds;
    return b.from && b.to && (!people?.length || people.includes(row.person));
  }).sort((a, b) => a.from.localeCompare(b.from));
}

export function weeklySpan(row, breaks = []) {
  if (!row.from || !row.day) return null;
  const holidays = schoolHolidays(row, breaks);
  let first = firstWeeklyDate(row.from, row.day);
  for (const b of holidays)
    if (b.from <= first && first <= b.to) first = firstWeeklyDate(addDays(b.to, 1), row.day);
  if (!row.to) return { first };
  if (first > row.to) return { count: 0 };
  let count = Math.floor((Date.parse(row.to) - Date.parse(first)) / weekMs) + 1;
  let last = addDays(first, (count - 1) * 7);
  let countedThrough = first;
  for (const b of holidays) {
    const start = firstWeeklyDate(b.from > countedThrough ? b.from : countedThrough, row.day);
    const end = b.to < last ? b.to : last;
    if (start > end) continue;
    count -= Math.floor((Date.parse(end) - Date.parse(start)) / weekMs) + 1;
    countedThrough = addDays(end, 1);
  }
  for (const b of holidays.reverse())
    if (b.from <= last && last <= b.to) last = addDays(firstWeeklyDate(b.from, row.day), -7);
  return { first, count, last };
}

export function seriesSummary(row, breaks) {
  const span = weeklySpan(row, breaks);
  if (!span) return 'Choose a starting date for this series.';
  if (span.count === 0) return 'No occurrences in this date range.';
  const first = dateLabel(span.first, dateFormat);
  const timing = row.end && row.start && row.end < row.start ? ' · Ends the next day' : '';
  if (!span.last) return 'Every week from ' + first + ' · No end date' + timing;
  if (span.count === 1) return '1 occurrence on ' + first + timing;
  return span.count + ' occurrences · Last on ' + dateLabel(span.last, dateFormat) + timing;
}

export function weeklyRecap(s, row) {
  const people = row.personIds || (row.person ? [row.person] : []);
  const club = s.clubs?.find(c => c.id === row.club)?.name || row.club;
  const times = [displayTime(row.start), displayTime(row.end)].filter(Boolean).join(' – ');
  const dates = row.from ? dateLabel(row.from, dateFormat) +
    (row.to ? ' through ' + dateLabel(row.to, dateFormat) : ' onwards') : '';
  const details = [
    ['Dates', dates],
    ['Who', people.length ? people.map(id => personName(s, id)).join(' & ') : 'Everyone'],
    ['Club', club], ['Place', row.place],
  ];
  return '<h3>' + H(row.label) + '</h3><p class="series-when">' + icon('repeat') +
    '<strong>Every ' + H(weekdays[row.day - 1]) + (times ? ' · ' + H(times) : '') + '</strong></p>' +
    '<dl>' + details.filter(([, value]) => value).map(([label, value]) =>
      '<dt>' + H(label) + '</dt><dd>' + H(value) + '</dd>').join('') + '</dl>' +
    (row.to || (row.end && row.start && row.end < row.start)
      ? '<p class="series-summary">' + H(seriesSummary(row, s.breaks)) + '</p>' : '');
}

export function updateSeriesPreview(form, s) {
  const preview = form.querySelector('[data-series-summary]');
  if (!preview) return;
  const values = new FormData(form);
  const data = Object.fromEntries(values);
  data.personIds = values.getAll('personIds');
  data.person = data.personIds[0];
  data.club = data.clubName;
  preview.textContent = seriesSummary(data, s.breaks);
  const recap = form.querySelector('[data-series-recap]');
  if (recap) recap.innerHTML = weeklyRecap(s, data);
}
