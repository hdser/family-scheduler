import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agenda, calendarFeed, calendarFile, eventCalendarRows, possibleEvent, remindersFor } from '../shared/schedule.js';

const timezone = 'Europe/Stockholm';
const calendar = { timezone, householdId: 'family', origin: 'https://family.example' };
const candidate = {
  id: 'm1',
  kind: 'match',
  title: 'League match',
  club: 'north',
  team: 'U10',
  personIds: ['alva'],
  status: 'tentative',
  start: '2027-03-28T10:00',
  end: '2027-03-28T11:30',
  meet: '09:30',
  place: 'Hall, North',
  games: [{ time: '10:00', home: 'North', away: 'South' }],
  attendBy: { alva: { v: 'going' } },
  revision: 1,
};

test('pick upcoming possible events across kinds for the selected club, team and family member', () => {
  const rows = [
    { ...candidate, id: 'far', start: '2028-04-04', end: '2028-04-05' },
    candidate,
    { ...candidate, id: 'past', start: '2026-03-28', end: '2026-03-29' },
    { ...candidate, id: 'cancelled', status: 'cancelled' },
    { ...candidate, id: 'confirmed', status: 'confirmed' },
    { ...candidate, id: 'hidden', hidden: true },
    { ...candidate, id: 'school', kind: 'school', start: '2027-04-04', end: '2027-04-04', status: 'possible' },
    { ...candidate, id: 'work', kind: 'work', start: '2027-04-05T16:00', end: '2027-04-05T17:00' },
    { id: 'family', title: 'Family trip', kind: 'social', status: 'tentative', start: '2027-04-06' },
    { ...candidate, id: 'other-club', club: 'south' },
    { ...candidate, id: 'other-person', personIds: ['theo'] },
    { ...candidate, id: 'other-team', team: 'U12' },
  ];
  const selected = eventCalendarRows(rows.filter(possibleEvent), {
    from: '2026-10-17',
    person: 'alva',
    club: 'north',
    team: 'U10',
  });
  assert.deepEqual(
    selected.map((row) => row.id),
    ['m1', 'school', 'work', 'far'],
  );
  const all = eventCalendarRows(rows.filter(possibleEvent), { from: '2026-10-17', person: 'alva' });
  assert(all.some((row) => row.id === 'family' && row.allDay));
  assert(!all.some((row) => row.id === 'other-person'));
  const file = calendarFile(selected, calendar);
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 4);
  assert.equal(file.match(/STATUS:TENTATIVE/g).length, 4);
  assert.match(file, /DTSTART;VALUE=DATE:20280404\r\nDTEND;VALUE=DATE:20280406/);
  assert.match(file, /DTSTART:20270328T073000Z\r\nDTEND:20270328T093000Z/);
  assert.ok(file.includes('DESCRIPTION:Meet 09:30 · Starts 10:00\\nU10\\n10:00 · North – South'));
  assert.ok(file.includes('LOCATION:Hall\\, North'));
});

test('a possible fixture can be confirmed or cancelled under the same calendar UID', () => {
  const from = candidate.start.slice(0, 10);
  const normalized = (event) => agenda({ events: [event] }, from, from)[0];
  const tentative = normalized(candidate);
  const confirmed = normalized({ ...candidate, status: 'confirmed', revision: 2 });
  const cancelled = normalized({ ...candidate, status: 'cancelled', revision: 3 });
  const uid = 'UID:family-ev%3Am1@familyteamsheet';
  const file = calendarFile([tentative], calendar);
  assert.ok(file.includes(uid));
  assert.ok(file.includes('STATUS:TENTATIVE\r\nTRANSP:TRANSPARENT'));
  assert.equal(remindersFor(tentative, timezone).length, 0);
  assert.ok(!calendarFeed([tentative], calendar).includes(uid));
  assert.deepEqual(confirmed.attendBy, candidate.attendBy);
  const feed = calendarFeed([confirmed], calendar);
  assert.ok(feed.includes(uid) && feed.includes('STATUS:CONFIRMED') && feed.includes('SEQUENCE:2'));
  assert.equal(remindersFor(confirmed, timezone).length, 2);
  assert.ok(calendarFile([cancelled], calendar).includes(uid));
  assert.ok(calendarFile([cancelled], calendar).includes('STATUS:CANCELLED'));
});
