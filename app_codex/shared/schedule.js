import { groupMeetingNotices, noticeEndTimes } from './meeting-notices.js';

// Date strings describe household wall time. Convert to instants only at a boundary.
const DAY = 86_400_000;
const formatters = new Map();
const durations = { tournament: 300, team: 120, social: 120, meet: 150, fan: 150 };

export function wallKey(now, zone) {
  if (!formatters.has(zone))
    formatters.set(
      zone,
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    );
  return formatters.get(zone).format(new Date(now)).replace(' ', 'T').slice(0, 19);
}
export function dayKey(now, zone) {
  return wallKey(now, zone).slice(0, 10);
}
export function addDays(date, n) {
  return new Date(Date.parse(date + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);
}
export function firstWeeklyDate(from, day) {
  const weekday = new Date(from + 'T12:00:00Z').getUTCDay() || 7;
  return addDays(from, (day - weekday + 7) % 7);
}
export function instant(wall, zone) {
  const local = wall.length === 10 ? wall + 'T00:00' : wall.slice(0, 16);
  const target = Date.parse(local + ':00Z');
  if (!Number.isFinite(target)) throw new RangeError('Invalid household time');
  // Sample either side of an offset change. For a repeated hour take its first
  // occurrence; for an omitted spring hour advance by the size of the gap.
  const options = [-1, 1]
    .map((offset) => {
      const sample = target + DAY * offset;
      const zoneOffset = Date.parse(wallKey(sample, zone) + 'Z') - sample;
      const time = target - zoneOffset;
      return { time, wall: wallKey(time, zone).slice(0, 16) };
    })
    .sort((a, b) => a.time - b.time);
  return new Date(
    (options.find((x) => x.wall === local) || options.find((x) => x.wall > local) || options[0]).time,
  );
}
function wallMinutes(wall, minutes) {
  return new Date(Date.parse(wall.slice(0, 16) + ':00Z') + minutes * 60_000).toISOString().slice(0, 16);
}
export function persons(row) {
  if (Array.isArray(row.personIds)) return row.personIds;
  if (Array.isArray(row.kids)) return row.kids;
  const person = row.person || row.personId || row.kid;
  return person && person !== 'both' ? [person] : [];
}
export function attendanceAnswer(row, id) {
  const value = row.attendBy?.[id];
  return (typeof value === 'string' ? value : value?.v) || row.attend;
}
function item(row, collection, date, start, end, occurrenceId, person) {
  const ids = persons(row),
    allDay = start.length === 10;
  const targets = person === 'all' ? ids : [person];
  const answers = (targets.length ? targets : ['both']).map((id) => attendanceAnswer(row, id));
  const status = row.status || 'confirmed';
  const practical =
    !allDay && /^\d{2}:\d{2}$/.test(row.meet) && date + 'T' + row.meet < start
      ? date + 'T' + row.meet
      : start;
  return {
    ...row,
    occurrenceId,
    ...(!allDay && !row.end && !row.durationMin ? { estimatedEnd: true } : {}),
    collection,
    title: row.title || row.label || 'Activity',
    personIds: ids,
    date,
    start,
    end,
    allDay,
    practical,
    status,
    place: row.place || '',
    notes: row.notes || row.note || '',
    eligible: status === 'confirmed' && answers.some((v) => v !== 'not' && (!row.optional || v === 'going')),
  };
}
function applies(row, person) {
  const ids = persons(row);
  return person === 'all' || !ids.length || ids.includes(person);
}
function fallsOn(row, date, weekday) {
  return row.date
    ? row.date === date
    : Number(row.day) === weekday && (!row.from || row.from <= date) && (!row.to || row.to >= date);
}
function intersects(a, b) {
  return a.start < b.end && b.start < a.end;
}
function sharesPerson(a, b) {
  return a.personIds.some((p) => b.personIds.includes(p));
}
function scheduledSlot(row, collection, date, person) {
  const start = date + 'T' + row.start;
  let end = row.end ? date + 'T' + row.end : wallMinutes(start, 90);
  if (end < start) end = addDays(date, 1) + 'T' + row.end;
  return item(
    collection === 'timetable' && row.kind === 'school' && row.date ? {...row, datedSchoolSlot:true} : row,
    collection,
    date,
    start,
    end,
    (collection === 'routine' ? 'r:' : 's:') + row.id + ':' + date,
    person,
  );
}
export function hasDailyTimeRange(start, end) {
  return start?.length === 16 && end?.length === 16 && start.slice(0,10) < end.slice(0,10) &&
    start.slice(11) < end.slice(11);
}
export function calendarItemKey(row) {
  return row.collection === 'events' ? 'ev:' + (row.occurrenceId || row.id) : row.occurrenceId;
}
function datedEvents(events, from, to, person) {
  const result = [];
  for (const e of events) {
    if (e.hidden || !e.start || e.cancelsRoutine || e.overrideRoutine || !applies(e, person)) continue;
    const start = e.start.slice(0, 16),
      date = start.slice(0, 10),
      allDay = start.length === 10;
    const end = allDay
      ? addDays((e.end || date).slice(0, 10), 1)
      : e.end?.slice(0, 16) || wallMinutes(start, e.durationMin || durations[e.kind] || 90);
    if (e.dailyHours && hasDailyTimeRange(start,end)) {
      const last = end.slice(0,10) < to ? end.slice(0,10) : to;
      for (let day = date > from ? date : from; day <= last; day = addDays(day,1)) {
        const key = day === date ? e.id : 'd:' + e.id + ':' + day;
        result.push(item(e,'events',day,day + start.slice(10),day + end.slice(10),key,person));
        if (day === last) break;
      }
      continue;
    }
    if (date <= to && end > (allDay ? from : from + 'T00:00'))
      result.push(item(e, 'events', date, start, end, e.id, person));
  }
  return result;
}
export function isSchoolNotice(row) {
  if (row.kind !== 'school') return false;
  if (row.collection === 'events') return true;
  // Some board exports put a one-day celebration in the timetable alongside the lessons.
  return Boolean(row.datedSchoolSlot) && /\b(?:celebration|assembly|concert|field trip|school play|lucia(?:firande|tåg|firandet)?|skolavslutning|konsert|utflykt)\b/iu.test(row.title);
}
export function possibleEvent(row) {
  return row?.status === 'tentative' || row?.status === 'possible';
}
export function eventCalendarRows(events, { from, person = 'all', club = '', team = '' }) {
  // Proposed dates and club seasons can extend beyond the rolling agenda window.
  const scoped = events.filter(
    (event) => (!club || event.club === club) && (!team || event.team === team),
  );
  return datedEvents(scoped, from, '9999-12-31', person).sort(
    (a, b) => a.practical.localeCompare(b.practical) || a.title.localeCompare(b.title),
  );
}
// Legacy imports can carry a school closure as a dated, all-day event.
function isSchoolClosure(event) {
  if (event.hidden || event.optional || (event.status && event.status !== 'confirmed') ||
      event.start?.length !== 10 || (event.kind && !['school','other'].includes(event.kind))) return false;
  return /^(?:(?:school )?(?:christmas|winter|spring|easter|summer|autumn|fall)(?: school)? (?:break|holidays?)|school (?:break|holidays?|closed)|no school|(?:jul|sport|vinter|påsk|sommar|höst|läs|skol)lov(?:et)?)$/iu.test((event.title || '').trim());
}
function breakMembers(row) {
  return row.who?.length ? row.who : persons(row);
}
export function agenda(data, from, to, person = 'all', {groupMeetings = true} = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) return [];
  const events = data.events || [];
  const result = datedEvents(events, from, to, person);
  const closures = events.filter(isSchoolClosure);
  const shiftsByDate = new Map();
  const marks = events.filter((r) => !r.hidden && (r.cancelsRoutine || r.overrideRoutine));
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const weekday = new Date(date + 'T12:00Z').getUTCDay() || 7;
    const flags = marks.filter((m) => m.start?.slice(0, 10) === date);
    const routines = (data.routine || [])
      .filter((r) => fallsOn(r, date, weekday) && r.start && applies(r, person))
      .map((r) => scheduledSlot(r, 'routine', date, person));
    for (const r of routines) {
      const cancel = flags.find((m) => m.cancelsRoutine === r.id);
      if (cancel)
        Object.assign(r, {
          eligible: false,
          status: 'skipped',
          reason: cancel.cancelReason || cancel.title,
        });
    }
    const available = routines.filter((r) => r.eligible);
    for (const r of available) {
      const peer = available.find((p) => p.id === r.yieldsTo && sharesPerson(r, p) && intersects(r, p));
      if (!peer) continue;
      const switched = flags.some((m) => m.overrideRoutine === r.id);
      Object.assign(switched ? peer : r, {
        eligible: false,
        status: 'skipped',
        reason: 'Overlapping weekly practice',
        yieldedToOccurrenceId: (switched ? r : peer).occurrenceId,
      });
    }
    result.push(...routines);
    const breaks = (data.breaks || []).filter((b) => b.from <= date && (b.to || b.from) >= date);
    for (const br of breaks) {
      const ids = breakMembers(br);
      if (applies({ personIds: ids }, person))
        result.push(
          item(
            { ...br, personIds: ids },
            'breaks',
            date,
            date,
            addDays(date, 1),
            'b:' + br.id + ':' + date,
            person,
          ),
        );
    }
    const affected = [
      ...breaks.map(breakMembers),
      ...closures.filter(e => e.start <= date && date <= (e.end || e.start)).map(persons),
    ];
    const schoolClosed = id => affected.some(ids => !ids.length || ids.includes(id));
    const peExcused = new Set(events.filter(e => e.kind === 'school' && e.start?.slice(0,10) === date &&
      !e.hidden && !e.optional && (!e.status || e.status === 'confirmed') && /(?:^|[.!?]\s+)No PE\.(?:\s|$)/u.test(e.notes || '')).flatMap(persons));
    const shifts = [];
    for (const slot of data.timetable || []) {
      const visible = applies(slot, person);
      if (!slot.start || !fallsOn(slot, date, weekday) || (!visible && slot.kind !== 'work')) continue;
      let scheduled = slot;
      if (slot.kind === 'school' && !slot.date && (affected.length || peExcused.size)) {
        const ids = persons(slot);
        const pe = /^(?:PE\b|Physical education\b|Idrott\b|IDH\b)/iu.test(slot.label || slot.title || '');
        const absent = id => schoolClosed(id) || (pe && peExcused.has(id));
        const attending = ids.filter(id => !absent(id));
        if (absent(person) || (ids.length && !attending.length)) continue;
        if (attending.length !== ids.length) scheduled = { ...slot, personIds: attending };
      }
      const row = scheduledSlot(scheduled, 'timetable', date, person);
      if (visible) result.push(row);
      if (row.eligible && row.kind === 'work') shifts.push(row);
    }
    if (shifts.length) shiftsByDate.set(date, shifts);
  }
  const visible = groupMeetings ? groupMeetingNotices(data,result) : result;
  const byDate = new Map();
  for (const row of visible) {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);
  }
  for (const [date, rows] of byDate) {
    const commitments = rows.filter(
      (r) => r.eligible && !r.allDay && ['routine', 'events'].includes(r.collection),
    );
    const shifts = shiftsByDate.get(date) || [];
    for (const row of commitments) {
      row.clashes = commitments
        .filter(
          (other) =>
            other !== row &&
            sharesPerson(row, other) &&
            row.practical < other.end &&
            other.practical < row.end,
        )
        .map((x) => x.occurrenceId);
      const travelStart = wallMinutes(row.practical, -30),
        travelEnd = wallMinutes(row.end, 30);
      row.workOverlap = [
        ...new Set(
          shifts
            .filter((shift) => shift.start < travelEnd && travelStart < shift.end)
            .flatMap((shift) => shift.personIds),
        ),
      ];
    }
  }
  return visible.sort((a, b) => a.practical.localeCompare(b.practical) || a.title.localeCompare(b.title));
}
export function nextUpcomingCommitment(items, local) {
  return items.find((r) => r.eligible && !r.allDay && r.practical > local) || null;
}
export function nextCommitment(items, now, zone) {
  const local = wallKey(now, zone).slice(0, 16),
    today = local.slice(0, 10);
  const next = nextUpcomingCommitment(items, local);
  if (next) return next;
  const rows = items.filter((r) => r.eligible && r.collection !== 'breaks');
  return (
    rows.find((r) => !r.allDay && r.practical <= local && r.end > local) ||
    rows.find((r) => r.allDay && r.date <= today && r.end > today) ||
    null
  );
}
export function widgetAgenda(data, now, zone) {
  const local = wallKey(now, zone).slice(0, 16);
  const today = local.slice(0, 10);
  // A weekly shift that started yesterday can still be active on this morning's widget.
  const rows = agenda(data, addDays(today, -1), today).filter(
    (row) => row.eligible && row.collection !== 'breaks' && row.end > (row.allDay ? today : local),
  );
  const first = nextCommitment(rows, now, zone);
  return first ? [first, ...rows.filter((row) => row !== first)] : rows;
}
export function remindersFor(row, zone) {
  if (!row.eligible || !['routine', 'events'].includes(row.collection)) return [];
  if (row.allDay) return [instant(addDays(row.date, -1) + 'T18:00', zone)];
  const early = new Date(+instant(row.practical, zone) - 3_600_000);
  return row.collection === 'routine' || row.kind === 'training'
    ? [early]
    : [instant(addDays(row.date, -1) + 'T19:00', zone), early];
}
function icsText(value = '') {
  return String(value)
    .replaceAll('\\', '\\\\')
    .replace(/\r?\n|\r/g, '\\n')
    .replaceAll(',', '\\,')
    .replaceAll(';', '\\;');
}
function stamp(date) {
  return date
    .toISOString()
    .replaceAll('-', '')
    .replaceAll(':', '')
    .replace(/\.\d{3}Z$/, 'Z');
}
function fold(line) {
  const encoder = new TextEncoder();
  let out = '',
    length = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (length + bytes > 75) {
      out += '\r\n ';
      length = 1;
    }
    out += ch;
    length += bytes;
  }
  return out;
}
export function calendarFeedRows(items, { type = 'family', personId }) {
  let rows = items.filter(
    (i) =>
      i.eligible &&
      (type === 'work'
        ? i.collection === 'timetable' && i.kind === 'work' && i.personIds.includes(personId)
        : ['events', 'routine'].includes(i.collection)),
  );
  if (type === 'work') {
    const blocks = [];
    for (const row of rows.toSorted((a, b) => a.start.localeCompare(b.start))) {
      const previous = blocks.at(-1);
      if (previous && previous.date === row.date && row.start <= previous.end) {
        if (row.end > previous.end) previous.end = row.end;
        if (!previous.place && row.place) previous.place = row.place;
        previous.notes = [previous.notes, row.title].filter(Boolean).join('\n');
      } else
        blocks.push({
          ...row,
          occurrenceId: 'w:' + row.date + ':' + row.start.slice(11).replace(':', ''),
          linkId: row.occurrenceId,
        });
    }
    rows = blocks;
  }
  return rows;
}
export function calendarFeed(items, { timezone, origin, householdId, type = 'family', personId, excluded = [] }) {
  return calendarFile(calendarFeedRows(items, { type, personId }), { timezone, origin, householdId, excluded });
}
export function calendarDescription(row) {
  const details = [];
  if (!row.allDay && row.practical < row.start)
    details.push('Meet ' + row.practical.slice(11, 16) + ' · Starts ' + row.start.slice(11, 16));
  if (row.differentEnds) details.push(noticeEndTimes(row));
  if (row.team) details.push(row.team);
  if (row.notes) details.push(row.notes);
  for (const game of row.games || []) {
    const line = [game.time, [game.home, game.away].filter(Boolean).join(' – '), game.place].filter(Boolean);
    if (line.length) details.push(line.join(' · '));
  }
  return details.join('\n');
}
export function calendarFile(rows, { timezone, origin, householdId, excluded = [], name }) {
  const omit = new Set(excluded);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Family Team Sheet//Agenda//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  if (name) lines.push('X-WR-CALNAME:' + icsText(name));
  for (const row of rows) {
    const key = calendarItemKey(row);
    if (omit.has(key) || (row.dailyHours && omit.has('ev:' + row.id)) || row.meetingNotices?.some(n => omit.has('ev:' + n.id))) continue;
    const modified =
      typeof row.updatedAt === 'string' && Number.isFinite(Date.parse(row.updatedAt))
        ? new Date(row.updatedAt)
        : instant(row.start, timezone);
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + icsText(encodeURIComponent(householdId) + '-' + encodeURIComponent(key) + '@familyteamsheet'),
      'DTSTAMP:' + stamp(modified),
      'LAST-MODIFIED:' + stamp(modified),
      'SUMMARY:' + icsText(row.title),
    );
    if (Number.isSafeInteger(row.revision) && row.revision >= 0) lines.push('SEQUENCE:' + row.revision);
    if (row.allDay)
      lines.push(
        'DTSTART;VALUE=DATE:' + row.start.replaceAll('-', ''),
        'DTEND;VALUE=DATE:' + row.end.replaceAll('-', ''),
      );
    else
      lines.push(
        'DTSTART:' + stamp(instant(row.practical, timezone)),
        'DTEND:' + stamp(instant(row.end, timezone)),
      );
    if (possibleEvent(row)) lines.push('STATUS:TENTATIVE', 'TRANSP:TRANSPARENT');
    else if (['cancelled', 'skipped'].includes(row.status))
      lines.push('STATUS:CANCELLED', 'TRANSP:TRANSPARENT');
    else lines.push('STATUS:CONFIRMED');
    const description = calendarDescription(row);
    if (description) lines.push('DESCRIPTION:' + icsText(description));
    if (row.place) lines.push('LOCATION:' + icsText(row.place));
    if (origin) {
      const link = new URL('/', origin);
      link.searchParams.set('household', householdId);
      link.searchParams.set('event', row.linkId || row.occurrenceId);
      lines.push('URL:' + link.href);
    }
    lines.push('END:VEVENT');
  }
  return [...lines, 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
