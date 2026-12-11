import { addDays, instant, wallKey } from './schedule.js';
import { id, validDate } from './records.js';
import { readFixtureProgramme } from './club-symbols.js';

const weekday = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const property = (event, name) => event.getFirstPropertyValue(name);

// The artifact uses stable document IDs. Other calendars use arbitrary UIDs, including email addresses.
async function calendarId(uid) {
  if (uid.endsWith('@teamsheet')) {
    const original = uid.slice(0, -10);
    try {
      return id(original);
    } catch {
      /* Use the same portable ID as other calendar providers. */
    }
  }
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid));
  return 'ics-' + Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('');
}

function timeInHousehold(value, source, zone) {
  const local = value.toString().slice(0, 16);
  if (!validDate(local.slice(0, 10))) throw Error('Invalid calendar date.');
  if (value.isDate) return local;
  if (value.zone.tzid === 'UTC') return wallKey(value.toJSDate(), zone).slice(0, 16);
  if (source === zone) return local;
  // A custom VTIMEZONE embedded in the file takes precedence for its own TZID.
  const actual = value.zone.component ? value.toJSDate() : instant(local, source);
  return wallKey(actual, zone).slice(0, 16);
}

// Inspect jCal before ICAL.Time normalizes a mismatched day or clock into the next month.
function checkCalendarDate(prop) {
  const [, , type, raw] = prop.toJSON();
  const valid =
    typeof raw === 'string' &&
    validDate(raw.slice(0, 10)) &&
    (type === 'date'
      ? raw.length === 10
      : type === 'date-time' && /^.{10}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\dZ?$/.test(raw));
  if (!valid) throw Error('Invalid date or time in the calendar file.');
}

function weeklyRow(component, rule, start, end, zone, source) {
  if (
    rule.freq !== 'WEEKLY' ||
    rule.interval !== 1 ||
    start.length !== 16 ||
    end?.length !== 16 ||
    source !== zone ||
    end.slice(0, 10) !== start.slice(0, 10) ||
    end <= start ||
    Object.keys(rule.parts).some((k) => k !== 'BYDAY') ||
    component.getAllProperties('rrule').length !== 1
  )
    return null;
  const from = start.slice(0, 10),
    day = new Date(from + 'T12:00:00Z').getUTCDay() || 7;
  if (rule.parts.BYDAY && !(rule.parts.BYDAY.length === 1 && rule.parts.BYDAY[0] === weekday[day - 1]))
    return null;
  let to;
  if (rule.count) {
    if (!Number.isSafeInteger(rule.count) || rule.count < 1 || rule.count > 5200) return null;
    to = addDays(from, 7 * (rule.count - 1));
  } else if (rule.until) {
    const until = timeInHousehold(rule.until, source, zone);
    to = until.slice(0, 10);
    if (until.length > 10 && until.slice(11) < start.slice(11)) to = addDays(to, -1);
  }
  if (to && to < from) return null;
  return { day, from, ...(to ? { to } : {}), start: start.slice(11), end: end.slice(11) };
}

export async function readCalendarSchedule(text, state = {}) {
  const { default: ICAL } = await import('ical.js');
  const root = new ICAL.Component(ICAL.parse(text.replace(/^\uFEFF/, '')));
  if (root.name !== 'vcalendar') throw Error('Choose an iCalendar (.ics) file.');
  const zone = state.household?.timezone || 'UTC',
    defaultZone = property(root, 'x-wr-timezone') || zone;
  const events = [],
    routine = [],
    importWarnings = [];
  const components = root.getAllSubcomponents('vevent');
  if (!components.length) throw Error('This calendar contains no events.');
  const exceptions = new Set(
    components.filter((c) => c.hasProperty('recurrence-id')).map((c) => property(c, 'uid')),
  );
  const reported = new Set();
  for (const component of components) {
    const uid = property(component, 'uid'),
      summary = property(component, 'summary');
    if (!uid || !summary) throw Error('A calendar event is missing its title or ID.');
    const warn = () => {
      if (!reported.has(uid))
        importWarnings.push(
          'Skipped “' + summary + '”. Use the full board export for this recurrence or exception.',
        );
      reported.add(uid);
    };
    if (exceptions.has(uid) || ['exdate', 'rdate', 'exrule'].some((key) => component.hasProperty(key))) {
      warn();
      continue;
    }
    const startProp = component.getFirstProperty('dtstart');
    if (!startProp) throw Error('Missing start date for ' + summary + '.');
    checkCalendarDate(startProp);
    const startVal = startProp.getFirstValue();
    const source = startVal.zone.tzid === 'UTC' ? 'UTC' : startProp.getParameter('tzid') || defaultZone;
    const start = timeInHousehold(startVal, source, zone);
    const endProp = component.getFirstProperty('dtend');
    if (endProp) checkCalendarDate(endProp);
    const endVal = endProp?.getFirstValue();
    let end;
    if (endVal) end = timeInHousehold(endVal, endProp.getParameter('tzid') || source, zone);
    else if (component.hasProperty('duration')) {
      const finish = startVal.clone();
      finish.addDuration(property(component, 'duration'));
      end = timeInHousehold(finish, source, zone);
    } else if (!startVal.isDate) end = start;
    if (end && (end.length !== start.length || end < start || (startVal.isDate && end === start)))
      throw Error('Invalid end date for ' + summary + '.');
    if (end && startVal.isDate) end = addDays(end, -1);
    let title = summary;
    const person =
      uid.endsWith('@teamsheet') &&
      (state.people || []).filter((p) => title.toLowerCase().startsWith(p.name.toLowerCase() + ': '));
    if (person?.length === 1) title = title.slice(person[0].name.length + 2);
    const common = {
      id: await calendarId(uid),
      ...(person?.length === 1 ? { personIds: [person[0].id] } : {}),
    };
    const place = property(component, 'location'),
      notes = property(component, 'description');
    if (place) common.place = place;
    const status = (
      property(component, 'status') || (property(root, 'method') === 'CANCEL' ? 'CANCELLED' : '')
    ).toLowerCase();
    const rule = property(component, 'rrule');
    if (rule) {
      const slot = weeklyRow(component, rule, start, end, zone, source);
      if (!slot || (status && status !== 'confirmed')) {
        warn();
        continue;
      }
      routine.push({ ...common, label: title, ...slot, ...(notes ? { note: notes } : {}) });
    } else {
      const meet = uid.endsWith('@teamsheet') && notes?.match(/^Meet \(samling\) (\d\d:\d\d)$/m)?.[1];
      const programme = uid.endsWith('@familyteamsheet') && ['-//Samdag//Agenda//EN', '-//Family Team Sheet//Agenda//EN'].includes(property(root, 'prodid'))
        ? readFixtureProgramme(notes)
        : { notes, games: [] };
      events.push({
        ...common,
        title,
        start,
        ...(end ? { end } : {}),
        ...(programme.notes ? { notes: programme.notes } : {}),
        ...(programme.games.length ? { games: programme.games } : {}),
        ...(meet ? { meet } : {}),
        ...(['confirmed', 'tentative', 'cancelled'].includes(status) ? { status } : {}),
      });
    }
  }
  return { events, routine, importWarnings };
}
