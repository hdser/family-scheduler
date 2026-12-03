import test from 'node:test';
import assert from 'node:assert/strict';
import dump from './fixtures/autumn-cup.json' with { type: 'json' };
import family from './fixtures/family.json' with { type: 'json' };
import icons from '../web/icons/fictional-clubs.json' with { type: 'json' };
import { parseLogoPack } from '../shared/club-symbols.js';
import { previewHouseholdImport, readCalendarSchedule, scheduleExport } from '../shared/household-import.js';

const household = { id: 'my-home', timezone: 'Europe/Stockholm' };
const destination = { household, people: [{ id: 'child-1', name: 'Alva', kind: 'child' }] };
const logoRows = parseLogoPack(icons);
const records = structuredClone(dump);
records.events['ev-20261017-northside-cup'].attend = 'going';
records.todos['t-northside-cup-rsvp'].done = true;
const bundle = { format: 'family-team-sheet', version: 1, family, records, logos: icons };

test('transfer the board, preserve dated decisions and links, reuse an onboarding profile and attach the team crest', () => {
  const plan = previewHouseholdImport(bundle, destination, logoRows);
  const fields = (c, key) => plan.records.find((r) => r.collection === c && r.id === key)?.fields;
  assert.equal(plan.counts.people, 3);
  assert.equal(plan.counts.events, 6);
  assert.equal(fields('events', 'ev-20261017-northside-cup').kid, 'child-1');
  assert.equal(fields('events', 'ev-20261017-northside-cup').attend, 'going');
  assert.equal(fields('events', 'ev-20261015-seals-cancel').cancelsRoutine, 'r-seals-thu');
  assert.equal(fields('todos', 't-northside-cup-rsvp').done, true);
  assert.equal(fields('todos', 't-northside-cup-rsvp').eventId, 'ev-20261017-northside-cup');
  assert.ok(fields('clubs', 'northside').symbol);
  const snapshot = structuredClone(destination);
  for (const { collection, id, fields } of plan.records)
    (snapshot[collection] ??= []).push({ id, ...fields });
  assert.equal(previewHouseholdImport(bundle, snapshot, logoRows).records.length, 0);
  snapshot.events[0].place = 'New venue';
  assert.equal(previewHouseholdImport(bundle, snapshot, logoRows).conflicts, 1);
});

test('old JSON and logo-only imports work, and denied or unknown formats do not create an empty successful import', () => {
  assert.equal(previewHouseholdImport(dump, destination).counts.timetable, 14);
  const s = { ...destination, clubs: [{ id: 'northside', name: 'Northside HK', sport: 'Handball' }] };
  assert.equal(previewHouseholdImport(icons, s, logoRows).assignments, 1);
  assert.equal(
    previewHouseholdImport(icons, { ...s, clubs: [{ ...s.clubs[0], symbol: '' }] }, logoRows).assignments,
    0,
  );
  for (const bad of [
    { version: 42, format: 'family-team-sheet', records: {} },
    { message: 'hello' },
    { events: [{ title: 'No id' }] },
  ])
    assert.throws(() => previewHouseholdImport(bad, destination));
});

test('portable backup omits account metadata and sync credentials, preserves schedule fields and icon library', () => {
  const snapshot = {
    ...destination,
    members: [{ email: 'private@example.com' }],
    settings: { token: 'private' },
    events: [
      { id: 'cup', title: 'Cup', start: '2026-10-17', sourceUrl: 'https://example.com/private', revision: 4 },
    ],
  };
  const json = scheduleExport(snapshot, icons);
  assert.equal(json.format, 'family-team-sheet');
  assert.equal(json.logos.l.length, icons.l.length);
  assert.doesNotMatch(JSON.stringify(json), /private|my-home/);
  assert.equal(previewHouseholdImport(json, {}).counts.events, 1);
});

const ics = (...events) =>
  [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    ...events.flatMap((lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT']),
    'END:VCALENDAR',
  ].join('\r\n');
test('the existing artifact calendar preserves its stable ID, meeting time, child, location and multi-day end', async () => {
  const file = ics(
    [
      'UID:cup@teamsheet',
      'DTSTART;TZID=Europe/Stockholm:20261017T090000',
      'DTEND;TZID=Europe/Stockholm:20261017T150000',
      'SUMMARY:Alva: Autumn Cup',
      'DESCRIPTION:Meet (samling) 08:15\\nBring water',
      'LOCATION:North Arena',
    ],
    ['UID:holiday@example.com', 'DTSTART;VALUE=DATE:20261017', 'DTEND;VALUE=DATE:20261020', 'SUMMARY:Break'],
  );
  const parsed = await readCalendarSchedule(file, destination);
  const plan = previewHouseholdImport(parsed, destination);
  const cup = plan.records.find((r) => r.id === 'cup').fields;
  assert.deepEqual(
    [cup.title, cup.meet, cup.start, cup.end, cup.place],
    ['Autumn Cup', '08:15', '2026-10-17T09:00', '2026-10-17T15:00', 'North Arena'],
  );
  assert.deepEqual(cup.personIds, ['child-1']);
  assert.equal(plan.records.find((r) => r.fields.title === 'Break').fields.end, '2026-10-19');
  assert.deepEqual(await readCalendarSchedule(file, destination), parsed);
});

test('calendar imports localize UTC, keep a weekly practice, and explicitly flag unsupported series', async () => {
  const file = ics(
    ['UID:e@calendar', 'DTSTART:20261020T060000Z', 'SUMMARY:Early start'],
    [
      'UID:w@calendar',
      'DTSTART;TZID=Europe/Stockholm:20261019T170000',
      'DTEND;TZID=Europe/Stockholm:20261019T180000',
      'RRULE:FREQ=WEEKLY;BYDAY=MO;UNTIL=20261220T230000Z',
      'SUMMARY:Practice',
    ],
    ['UID:m@calendar', 'DTSTART;VALUE=DATE:20261017', 'RRULE:FREQ=MONTHLY', 'SUMMARY:Monthly'],
  );
  const plan = previewHouseholdImport(await readCalendarSchedule(file, destination), destination);
  assert.equal(plan.records.find((r) => r.collection === 'events').fields.start, '2026-10-20T08:00');
  const weekly = plan.records.find((r) => r.collection === 'routine').fields;
  assert.deepEqual([weekly.day, weekly.start, weekly.end, weekly.from], [1, '17:00', '18:00', '2026-10-19']);
  assert.ok(plan.warnings.some((w) => w.includes('Monthly')));
});

test('a Team Sheet calendar restores its timed match programme and keeps the accompanying notes', async () => {
  const file = ics([
    'UID:birch-ev:cup@familyteamsheet',
    'DTSTART:20261020T060000Z',
    'SUMMARY:Autumn Cup',
    'DESCRIPTION:Packed lunch\\n09:00 · Birch HK – Red Bay · North Arena\\n10:30 · East HK – Birch HK',
  ]).replace('VERSION:2.0', 'VERSION:2.0\r\nPRODID:-//Family Team Sheet//Agenda//EN');
  const [event] = (await readCalendarSchedule(file, destination)).events;
  assert.equal(event.notes, 'Packed lunch');
  assert.deepEqual(event.games, [
    { time: '09:00', home: 'Birch HK', away: 'Red Bay', place: 'North Arena' },
    { time: '10:30', home: 'East HK', away: 'Birch HK' },
  ]);
  const [other] = (await readCalendarSchedule(file.replace('@familyteamsheet', '@other'), destination)).events;
  assert.equal(other.games, undefined);
  assert.match(other.notes, /Packed lunch\n09:00/);
});

test('invalid calendar dates fail preview before they can be normalized into a different family day', async () => {
  for (const bad of ['20260230', '20261301', '20261017T280000Z']) {
    await assert.rejects(
      () =>
        readCalendarSchedule(
          ics([
            'UID:baddate',
            'SUMMARY:Bad date',
            'DTSTART' + (bad.length === 8 ? ';VALUE=DATE:' : ':') + bad,
          ]),
          destination,
        ),
      /Invalid date or time/,
    );
  }
});

test('a document map uses the original database key even if a legacy field also contains an id', () => {
  const snapshot = { events: { 'event-key': { id: 'legacy-label', title: 'Training', start: '2026-10-19' } } };
  assert.equal(previewHouseholdImport(snapshot).records[0].id, 'event-key');
});
