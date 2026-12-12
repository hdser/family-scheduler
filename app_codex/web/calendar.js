import { isSchoolNotice } from '../shared/schedule.js';
import { compactState, eventStateLegend, stateChips } from './event-states.js';
import { memberCardColor } from './member-colors.js';
import { gridBadges } from './club-symbols.js';
import { H, dateLabel, shortDate, displayTime, atLocal, hm, ids, itemKey, personName, who, selectField, options } from './ui.js';

const minutesPerDay = 1440;
const familyLane = '@family';
const palette = ['var(--person-1)', 'var(--person-2)', '#2F6FAD', '#A35C19', '#7951A2'];

function minute(raw) {
  const [hours, minutes] = hm(raw).split(':').map(Number);
  return hours * 60 + minutes;
}
function wallMinute(raw, date) {
  if (raw.slice(0, 10) < date) return 0;
  if (raw.slice(0, 10) > date) return minutesPerDay;
  return minute(raw);
}
function rangeOnDate(row) {
  const start = wallMinute(row.practical || row.start, row.date);
  const end = wallMinute(row.end, row.date);
  return {
    row,
    start,
    end: Math.min(minutesPerDay, Math.max(start + 1, end)),
    activity: wallMinute(row.start, row.date),
  };
}
function percent(number) {
  return (number * 100).toFixed(4) + '%';
}
export function personColor(s, id) {
  const i = s.people.findIndex((p) => p.id === id);
  if (i < 0) return 'var(--family-color)';
  const color = s.people[i].color || s.people[i].colour;
  return /^#[\da-f]{6}$/i.test(color || '') ? color : palette[i % palette.length];
}
export function calendarLegend(s) {
  const peopleAtWork = new Set((s.timetable || []).filter(row => row.kind === 'work').flatMap(ids));
  const workKeys = [...peopleAtWork].map(id =>
    '<span class="work-key" style="--person-color:' + personColor(s, id) + '">' +
    H(personName(s, id)) + '</span>').join('');
  return '<section class="calendar-legend"><h3>Calendar legend</h3><p>In the school-day view, tap a colored line beside the activities to open that person’s school hours, bus ride or work shift. The day agenda lists each one by name.</p>' + eventStateLegend() +
    (workKeys ? '<p>In a child’s calendar, these lines mark booked work shifts.</p><div class="work-keys">' + workKeys + '</div>' : '') +
    '</section>';
}
function personLane(row) {
  const people = row.personIds || [];
  return people.length === 1 ? people[0] : familyLane;
}
function laneName(s, id) {
  return id === familyLane ? 'Household' : personName(s, id);
}
function related(a, b) {
  return a.start < b.end && a.end > b.start;
}
export const calendarCategories = { sports: 'Sports', work: 'Work', school: 'School', other: 'Other' };
export function normalizeCalendarPreferences(saved) {
  return {
    weekStartsOn: saved?.weekStartsOn === 'sunday' ? 'sunday' : 'monday',
    timelineHours: saved?.timelineHours === 'full' ? 'full' : 'fit',
    schoolSchedule: saved?.schoolSchedule === 'lessons' ? 'lessons' : 'slot',
    showPossible: saved?.showPossible !== false,
    showCancelled: saved?.showCancelled !== false,
  };
}
export function schoolScheduleChoice(mode) {
  return selectField('School schedule', 'schoolSchedule',
    options([['slot', 'School-day slot'], ['lessons', 'Individual lessons']], mode));
}
export const schoolTransport = /^(?:(?:morning|afternoon)\s+)?(?:bus|buss|school bus|skolbuss|transport)(?:$|[\s:–-])/iu;
function groupableSchoolRow(row) {
  return row.collection === 'timetable' && row.kind === 'school' && !isSchoolNotice(row) && row.personIds.length && row.eligible && !row.allDay &&
    row.practical === row.start && !row.optional && !row.rsvpBy && !row.rsvpUrl && !row.attend &&
    !Object.keys(row.attendBy || {}).length &&
    row.start.slice(0, 10) === row.end.slice(0, 10);
}
function schoolLesson(row) {
  return groupableSchoolRow(row) && !schoolTransport.test(row.title.trim());
}
// Group visible occurrences after date, holiday and person filters. A lesson can
// come from the weekly timetable or a dated timetable change. Calendar events stay visible.
export function schoolDaySlots(rows, person = 'all') {
  const byStudentDay = new Map(), visible = [], transport = [];
  const slotId = (student, date) => 'school-day:' + student + ':' + date;
  for (const row of rows) {
    if (row.collection === 'timetable' && row.personIds.length === 1 &&
        row.title.trim().toLowerCase() === 'transport' && groupableSchoolRow(row)) {
      transport.push(row);
      continue;
    }
    if (!schoolLesson(row)) {
      visible.push(row);
      continue;
    }
    for (const student of row.personIds) {
      if (person !== 'all' && person !== student) continue;
      const id = slotId(student, row.date);
      if (!byStudentDay.has(id)) byStudentDay.set(id, { student, lessons: [] });
      byStudentDay.get(id).lessons.push(row);
    }
  }
  // Board timetables can label the gap between classes simply "Transport".
  // Only fold it into an established school day for this student.
  for (const row of transport) {
    const lessons = byStudentDay.get(slotId(row.personIds[0], row.date))?.lessons;
    if (lessons?.some(lesson => lesson.start <= row.start) && lessons.some(lesson => lesson.end >= row.end))
      lessons.push(row);
    else visible.push(row);
  }
  for (const [id, { student, lessons }] of byStudentDay) {
    lessons.sort((a,b) => a.start.localeCompare(b.start));
    const first = lessons[0];
    const openings = new Set(visible.filter(r => r.collection === 'events' && r.kind === 'school' && !r.optional &&
      r.eligible && r.date === first.date && r.personIds.includes(student) &&
      (r.notes || '').includes('School starts at ' + r.start.slice(11,16) + '.')).map(r => r.start));
    const end = lessons.reduce((end, row) => end > row.end ? end : row.end, first.end);
    const opening = [...openings][0];
    const start = openings.size === 1 && opening < end ? opening : first.start;
    visible.push({
      id, occurrenceId: id, date: first.date,
      personIds: [student], collection: 'timetable', kind: 'school', title: 'School',
      start, practical: start, end,
      allDay: false, eligible: true, status: 'confirmed', schoolLessons: lessons,
    });
  }
  return visible.sort((a, b) => a.date.localeCompare(b.date) || a.practical.localeCompare(b.practical));
}
export function schoolScheduleView(rows, preferences, person) {
  const {schoolSchedule} = normalizeCalendarPreferences(preferences);
  return {
    rows: schoolSchedule === 'slot' ? schoolDaySlots(rows, person) : rows,
    choice: rows.some(schoolLesson) ? '<div class="school-view-choice">' + schoolScheduleChoice(schoolSchedule) + '</div>' : '',
  };
}
export function normalizeCalendarScopes(scopes) {
  const categories = Object.keys(calendarCategories);
  const selected = categories.filter((id) => scopes.includes(id));
  return selected.length === categories.length ? [] : selected;
}
const sportsKinds = new Set(['match', 'training', 'tournament', 'team', 'meet', 'camp', 'fan', 'game', 'practice']);

export function calendarCategory(row, clubs) {
  if (row.collection === 'routine') {
    if (!row.kind) return 'sports'; // Original board routines were all weekly practices.
    if (row.kind === 'other' || row.kind === 'social') return 'other';
  }
  const sport = String(clubs.get(row.club)?.sport || '').trim().toLowerCase();
  if (row.kind === 'work') return 'work';
  if (row.collection === 'breaks' || row.kind === 'school' || sport === 'school' || row.club === 'school')
    return 'school';
  if (sportsKinds.has(row.kind)) return 'sports';
  if (sport && !['other', 'family', 'work', 'none'].includes(sport)) return 'sports';
  return 'other';
}
function lanesFor(s, person, days) {
  if (person !== 'all') return [person];
  const visible = new Set(
    days
      .flatMap((day) => day.items)
      .map((x) => personLane(x.row))
      .filter((x) => x !== familyLane),
  );
  const people = s.people
    .filter((p) => visible.has(p.id))
    .map((p) => p.id);
  for (const id of visible) if (!people.includes(id)) people.push(id);
  const sharedOverlaps = days.some((day) =>
    day.items.some(
      (a) =>
        personLane(a.row) === familyLane &&
        day.items.some((b) => personLane(b.row) !== familyLane && related(a, b)),
    ),
  );
  if (!people.length || sharedOverlaps) people.push(familyLane);
  return people;
}
// Within a chain of overlapping intervals every member gets the same column width.
// A session beginning when another ends can reuse that column.
function positions(items) {
  const result = new Map(),
    columns = [];
  let group = [],
    until = -1;
  function finish() {
    for (const entry of group) result.set(entry.item, { column: entry.column, total: columns.length });
    group = [];
    columns.length = 0;
  }
  for (const item of [...items].sort(
    (a, b) => a.start - b.start || b.end - a.end || a.row.title.localeCompare(b.row.title),
  )) {
    if (group.length && item.start >= until) finish();
    let column = columns.findIndex((end) => end <= item.start);
    if (column === -1) column = columns.length;
    columns[column] = item.end;
    group.push({ item, column });
    until = group.length === 1 ? item.end : Math.max(until, item.end);
  }
  finish();
  return result;
}
function dayItems(date, rows, workContext) {
  const day = { date, items: [], work: [], allDay: [] };
  for (const row of rows.filter((r) => r.date === date)) {
    if (row.allDay) {
      day.allDay.push(row);
      continue;
    }
    day.items.push(rangeOnDate(row));
  }
  day.work = workContext.filter((row) => row.date === date).map(rangeOnDate);
  return day;
}
function hoursFor(days, period, today, now) {
  const shown = days.flatMap((day) => [...day.items, ...day.work]);
  const starts = shown.map((x) => x.start),
    ends = shown.map((x) => x.end);
  if (period === 'week' || !shown.length) {
    starts.push(8 * 60);
    ends.push(21 * 60);
  }
  if (days.some((d) => d.date === today)) {
    starts.push(now);
    ends.push(now + 1);
  }
  const lo = Math.max(0, Math.min(23, Math.floor(Math.min(...starts) / 60)));
  const hi = Math.min(24, Math.max(lo + 3, Math.ceil(Math.max(...ends) / 60)));
  return { lo: Math.min(lo, hi - 3), hi };
}
const clockAt = (value) =>
  displayTime(
    String(Math.floor(value / 60) % 24).padStart(2, '0') + ':' + String(value % 60).padStart(2, '0'),
  );
function topAndHeight(item, range) {
  const length = (range.hi - range.lo) * 60;
  return (
    'top:' +
    percent((item.start - range.lo * 60) / length) +
    ';height:' +
    percent((item.end - item.start) / length)
  );
}
function eventAction(row) {
  return (
    'data-action="event" data-id="' +
    H(itemKey(row)) +
    '" data-value="' +
    H(row.occurrenceDate || row.date) +
    '"'
  );
}
function eventTitle(s, row, states) {
  const began = row.occurrenceDate || row.date;
  const start = (began !== row.date ? shortDate(began) + ' ' : '') + displayTime(row.start);
  const endDate = row.end.slice(0, 10);
  const end = (endDate !== began ? shortDate(endDate) + ' ' : '') + displayTime(row.end);
  const timing = row.allDay
    ? 'All day'
    : [
        row.meet && hm(row.practical) !== hm(row.start) ? 'Meet ' + displayTime(row.practical) : '',
        row.differentEnds ? start + ' · End times differ' : row.estimatedEnd ? start + ' · End time unconfirmed' : start + '–' + end,
      ]
        .filter(Boolean)
        .join(' · ');
  return [
    row.title,
    who(s, row),
    shortDate(row.date),
    timing,
    row.place,
    ...states.map((value) => value.text),
  ]
    .filter(Boolean)
    .join(' · ');
}
function block(s, item, range, status, position, compact, laneIndex, laneCount, summary = false) {
  const r = item.row,
    states = status(r),
    visibleStates = states.filter((v) => v.key !== 'work-overlap'),
    key = personLane(r);
  const long = eventTitle(s, r, states),
    time = r.differentEnds ? clockAt(item.start) + ' · End times differ' : r.estimatedEnd ? clockAt(item.start) : clockAt(item.start) + '–' + clockAt(item.end);
  const col = (laneIndex + position.column / position.total) / laneCount,
    w = 1 / (laneCount * position.total);
  const classes = [
    'planner-block',
    r.collection,
    'kind-' + String(r.kind || '').replace(/[^a-z-]/g, ''),
    ['possible', 'tentative'].includes(r.status) ? 'tentative' : '',
    r.optional ? 'optional' : '',
    r.eligible === false ? 'uncommitted' : '',
    states.some((v) => ['cancelled', 'skipped', 'not-going'].includes(v.key)) ? 'inactive' : '',
    r.clashes?.length ? 'has-clash' : '',
    item.end - item.start < 46 ? 'short-block' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const style =
    topAndHeight(item, range) +
    ';--left:' +
    percent(col) +
    ';--width:' +
    percent(w) +
    ';--compact-left:' +
    percent(compact.column / compact.total) +
    ';--compact-width:' +
    percent(1 / compact.total) +
    ';--person-color:' +
    personColor(s, key) + (summary ? ';--card-color:' + memberCardColor(s.people,key) : '');
  const meet = item.activity > item.start;
  const initials = Array.from(r.title.trim().split(/\s+/u).slice(0, 2), (word) => Array.from(word)[0]).join(
    '',
  );
  return (
    '<button type="button" class="' +
    classes +
    '" ' +
    eventAction(r) +
    ' data-start-minute="' +
    item.start +
    '" data-activity-minute="' +
    item.activity +
    '" data-end-minute="' +
    item.end +
    '" style="' +
    style +
    '" title="' +
    H(long) +
    '" aria-label="' +
    H(long) +
    '"><span class="block-heading">' +
    compactState(visibleStates) +
    '<strong class="block-title">' +
    gridBadges(s, r) +
    '<span class="block-name">' + H(r.title) + '</span>' +
    '</strong><strong class="block-initials" aria-hidden="true">' +
    H(initials) +
    '</strong></span>' +
    stateChips(visibleStates, 'grid-states') +
    '<span class="block-time">' +
    H((meet ? 'Meet ' : '') + time + (summary ? ' · ' + who(s,r) : '')) +
    '</span>' +
    (meet ? '<span class="block-actual">Starts ' + H(displayTime(r.start)) + '</span>' : '') +
    (r.place ? '<span class="block-place">' + H(r.place) + '</span>' : '') +
    '</button>'
  );
}
function allDayRow(s, days, status) {
  if (!days.some((day) => day.allDay.length)) return '';
  return (
    '<div class="planner-line planner-all-day"><span class="ruler-cell">All day</span>' +
    days
      .map(
        (day) =>
          '<div class="all-day-cell" data-date="' +
          day.date +
          '">' +
          day.allDay
            .map((r) => {
              const states = status(r),
                visibleStates = states.filter((v) => v.key !== 'work-overlap'),
                title = eventTitle(s, r, states);
              return (
                '<button type="button" class="all-day-block' +
                (r.eligible === false ? ' uncommitted' : '') +
                '" ' +
                eventAction(r) +
                ' style="--person-color:' +
                personColor(s, personLane(r)) +
                '" aria-label="' +
                H(title) +
                '" title="' +
                H(title) +
                '"><span class="all-day-title">' +
                compactState(visibleStates) +
                gridBadges(s, r) +
                H(r.title) +
                '</span>' +
                stateChips(visibleStates, 'grid-states') +
                '</button>'
              );
            })
            .join('') +
          '</div>',
      )
      .join('') +
    '</div>'
  );
}
const hourFormatter = new Intl.DateTimeFormat(undefined, {hour:'numeric', timeZone:'UTC'});
function hourRuler(range) {
  let ticks = '';
  for (let h = range.lo; h < range.hi; h++) {
    ticks +=
      '<span class="hour-tick" style="top:' +
      percent((h - range.lo) / (range.hi - range.lo)) +
      '">' +
      H(hourFormatter.format(Date.UTC(2000,0,1,h))) +
      '</span>';
  }
  return '<div class="hour-ruler" aria-hidden="true">' + ticks + '</div>';
}
function personColumns(s, day, lanes, range, status) {
  let out = '';
  const laneFor = (item) => (lanes.length === 1 ? 0 : lanes.indexOf(personLane(item.row)));
  const workIds = [...new Set(day.work.flatMap((x) => ids(x.row)))];
  for (const x of day.work) {
    const name = who(s, x.row),
      time = clockAt(x.start) + '–' + clockAt(x.end),
      id = ids(x.row)[0],
      legend = H(name + ' · Working ' + time);
    out +=
      '<div class="work-band" role="img" style="' +
      topAndHeight(x, range) +
      ';--work-index:' +
      workIds.indexOf(id) +
      ';--person-color:' +
      personColor(s, id) +
      '" aria-label="' +
      legend +
      '" title="' +
      legend +
      '"></div>';
  }
  const compact = positions(day.items),
    groups = new Map();
  for (const item of day.items) {
    const lane = laneFor(item);
    if (!groups.has(lane)) groups.set(lane, []);
    groups.get(lane).push(item);
  }
  for (const [lane, items] of groups) {
    const layout = positions(items);
    for (const item of items)
      out += block(
        s,
        item,
        range,
        status,
        layout.get(item),
        compact.get(item),
        Math.max(0, lane),
        lane === -1 ? 1 : lanes.length,
      );
  }
  return out;
}

function timetableContext({row}) {
  return row.collection === 'timetable' && ['school','work'].includes(row.kind) && !isSchoolNotice(row) && row.eligible;
}

function timetableGroups(s, items) {
  const groups = new Map(s.people.map(p => [p.id, []]));
  for (const item of items) {
    const person = personLane(item.row);
    if (!groups.has(person)) groups.set(person, []);
    groups.get(person).push(item);
  }
  return [...groups].filter(([, periods]) => periods.length);
}

function schoolHours(s, day, status) {
  const periods = day.items.filter(({row}) => row.schoolLessons);
  if (!periods.length) return '';
  // Follow the same family order as the member filter and the coloured time rails.
  const cards = timetableGroups(s,periods).flatMap(([,items]) => items.map(({row,start,end}) =>
    '<button type="button" class="school-hours-card" ' + eventAction(row) +
    ' data-start-minute="' + start + '" data-end-minute="' + end + '" style="--person-color:' +
    personColor(s,personLane(row)) + '" aria-label="' + H(eventTitle(s,row,status(row))) +
    '"><strong>' + H(who(s,row)) + '</strong><span>' + H(clockAt(start) + '–' + clockAt(end)) + '</span></button>'
  ));
  return '<section class="school-hours" aria-label="School hours"><h3>School hours</h3>' +
    '<div class="school-hours-cards">' + cards.join('') + '</div></section>';
}

function summaryColumn(s, day, range, status, week) {
  const activities = day.items.filter(item => !timetableContext(item));
  const context = [...day.items.filter(timetableContext), ...day.work];
  const notedLessons = new Map();
  if (!week) for (const {row} of context) {
    for (const lesson of row.schoolLessons || []) {
      if (lesson.notes?.trim() && !schoolTransport.test(lesson.title)) notedLessons.set(itemKey(lesson),lesson);
    }
  }
  const notes = [...notedLessons.values()].map(lesson => {
    const item = rangeOnDate(lesson);
    return {...item, end:Math.min(item.end,item.start + 30)};
  });
  const foreground = [...activities,...notes];
  // Captions explain the rails in open space. A shift starting during practice
  // must never narrow the practice blocks into another column.
  const captions = week ? [] : context.filter(({row}) => !row.schoolLessons).map(item => ({...item, period:item, end:Math.min(item.end,item.start + 45)}))
    .filter(caption => !foreground.some(item => item.start < caption.end && caption.start < item.end));
  const captionedBuses = new Set(captions.filter(item => schoolTransport.test(item.row.title)).map(item => item.period));
  let railCount = 0, rails = '';
  for (const [person, items] of timetableGroups(s, context.filter(item => !captionedBuses.has(item)))) {
    const layout = positions(items);
    for (const item of items) {
      const row = item.row, label = H(eventTitle(s,row,status(row)));
      rails += '<button type="button" class="planner-block context-rail" ' + eventAction(row) +
        ' data-start-minute="' + item.start + '" data-end-minute="' + item.end +
        '" style="' + topAndHeight(item,range) + ';--track:' + (railCount + layout.get(item).column) +
        ';--person-color:' + personColor(s,person) + '" aria-label="' + label + '" title="' + label + '">' +
        (!week && item.end-item.start >= 75 ? '<span aria-hidden="true">' + H(row.title + ' · ' + who(s,row)) + '</span>' : '') + '</button>';
    }
    railCount += Math.max(...[...layout.values()].map(position => position.total));
  }
  const layout = positions([...foreground,...captions]);
  const cards = activities.map(item => block(s,item,range,status,layout.get(item),layout.get(item),0,1,true)).join('');
  const reminders = notes.map(item => {
    const {row} = item, {column,total} = layout.get(item);
    const label = H([clockAt(item.start),who(s,row),row.title,row.notes].join(' · '));
    return '<button type="button" class="lesson-note" ' + eventAction(row) +
      ' style="' + topAndHeight(item,range) + ';--left:' + percent(column/total) + ';--width:' + percent(1/total) +
      '" title="' + label + '">' + label + '</button>';
  }).join('');
  const labels = captions.map(item => {
    const {row, period} = item, {column,total} = layout.get(item);
    const person = who(s,row), times = clockAt(period.start) + '–' + clockAt(period.end);
    return '<button type="button" class="context-label" ' + eventAction(row) +
      ' data-start-minute="' + period.start + '" data-end-minute="' + period.end + '" style="' + topAndHeight(item,range) + ';--left:' + percent(column/total) + ';--width:' + percent(1/total) +
      ';--person-color:' + personColor(s,personLane(row)) + '" aria-label="' + H(eventTitle(s,row,status(row))) +
      '"><b>' + H(row.title) + '</b> · ' + H(person) + '<small>' + H(times) + '</small></button>';
  }).join('');
  return '<div class="summary-timeline" style="--tracks:' + railCount + '"><div class="timeline-rails">' + rails +
    '</div><div class="timeline-activities">' + cards + labels + reminders + '</div></div>';
}
function dayColumn({ s, day, lanes, range, today, now, status, summary, week }) {
  let out = summary ? summaryColumn(s,day,range,status,week) : personColumns(s,day,lanes,range,status);
  if (day.date === today && range.lo * 60 <= now && now < range.hi * 60) {
    out +=
      '<div class="planner-now" aria-label="' +
      H('Current time ' + clockAt(now)) +
      '" style="top:' +
      percent((now - range.lo * 60) / ((range.hi - range.lo) * 60)) +
      '"></div>';
  }
  return (
    '<div class="planner-day-column' +
    (day.date === today ? ' current-day' : '') +
    '" data-date="' +
    day.date +
    '" aria-label="' +
    H(shortDate(day.date)) +
    '">' +
    out +
    '</div>'
  );
}
export function timePlanner({ s, u, dates, rows, workContext = [], status, dayAgenda = '' }) {
  const local = atLocal(s.now, s.household.timezone),
    today = local.slice(0, 10),
    now = minute(local);
  const days = dates.map((d) => dayItems(d, rows, workContext)),
    lanes = lanesFor(s, u.person, days);
  const range = u.calendarPreferences?.timelineHours === 'full' ? { lo: 0, hi: 24 } : hoursFor(days, u.period, today, now),
    week = u.period === 'week',
    summary = u.calendarPreferences?.schoolSchedule !== 'lessons';
  const headers = days
    .map((day) => {
      const label = H(shortDate(day.date));
      const date =
        '<small>' +
        H(dateLabel(day.date, { weekday: 'short' })) +
        '</small><b>' +
        H(dateLabel(day.date, { day: 'numeric' })) +
        '</b>';
      return week
        ? '<button type="button" data-action="planner-day" data-id="' +
            day.date +
            '" aria-label="Open day · ' +
            label +
            '" class="planner-date' +
            (day.date === today ? ' is-current' : '') +
            '">' +
            date +
            '</button>'
        : '<div class="planner-date selected-day">' + label + '</div>';
    })
    .join('');
  const people = lanes
    .map(
      (id) =>
        '<span style="--person-color:' +
        personColor(s, id) +
        '" title="' +
        H(laneName(s, id)) +
        '">' +
        H(laneName(s, id)) +
        '</span>',
    )
    .join('');
  const laneBars = days.map(() => '<div class="lane-captions">' + people + '</div>').join('');
  const hcols = days.map((day) => dayColumn({ s, day, lanes, range, today, now, status, summary, week })).join('');
  const title = week ? 'Week time grid' : 'Day time grid';
  return (
    '<section class="time-planner" data-layout="' + (summary ? 'summary' : 'people') + '" data-period="' +
    u.period +
    '" aria-label="' +
    title +
    '" style="--days:' +
    days.length +
    ';--lanes:' +
    lanes.length +
    ';--hours:' +
    (range.hi - range.lo) +
    '">' +
    '<div class="planner-scroll" tabindex="0" role="region" aria-label="' +
    title +
    '"><div class="planner-inner"><div class="planner-line planner-dates"><span class="ruler-cell">' +
    (week ? 'Week' : 'Day') +
    '</span>' +
    headers +
    '</div>' + (summary ? '' : '<div class="planner-line lane-caption-row"><span class="ruler-cell"></span>' + laneBars + '</div>') +
    (summary && !week ? schoolHours(s,days[0],status) : '') + allDayRow(s, days, status) +
    '<div class="planner-line planner-grid-body">' +
    hourRuler(range) +
    hcols +
    '</div></div></div></section>' + dayAgenda
  );
}
