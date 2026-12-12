import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { agenda, addDays, dayKey, instant, remindersFor, calendarFeed, widgetAgenda } from '../shared/schedule.js';
import { prepare, readDump } from '../tools/migrate/import.mjs';
const dump = await readDump(new URL('./fixtures/autumn-cup.json', import.meta.url));
const cfg = JSON.parse(await readFile(new URL('./fixtures/family.json', import.meta.url)));
const base = Object.fromEntries(
  Object.entries(dump).map(([k, v]) => [k, Object.entries(v).map(([id, f]) => ({ ...f, id }))]),
);
const zone = 'Europe/Stockholm',
  date = '2026-10-17';
const cupId = 'ev-20261017-northside-cup';
test('a four-day camp has four daytime sessions, stable links and no overnight hours', () => {
  const camp = {id:'camp', title:'Birch camp', start:'2027-02-22T09:00', end:'2027-02-25T15:00',
    dailyHours:true,personIds:['jo'],attendBy:{jo:'going'}};
  const days = ['2027-02-22','2027-02-23','2027-02-24','2027-02-25'];
  const schedule = {events:[camp]};
  const rows = agenda(schedule,'2027-02-21','2027-02-26','jo');
  assert.deepEqual(rows.map(row => [row.start,row.end]),days.map(day => [day+'T09:00',day+'T15:00']));
  assert.deepEqual(rows.map(row => row.occurrenceId),['camp',...days.slice(1).map(day => 'd:camp:'+day)]);
  assert.ok(rows.every(row => row.attendBy.jo === 'going'));
  assert.equal(agenda(schedule,days[3],days[3],'jo')[0].occurrenceId,rows[3].occurrenceId);
  const feed = calendarFeed(rows,{timezone:zone,origin:'https://example.test',householdId:'fixture'});
  assert.equal(new Set(feed.match(/^UID:.+/gm)).size,4);
  assert.match(feed,/DTSTART:20270225T080000Z/);
  assert.match(feed,/DTEND:20270225T140000Z/);
  assert.match(feed,/event=d%3Acamp%3A2027-02-25/);
  const stay = agenda({events:[{...camp,dailyHours:false}]},days[1],days[1]);
  assert.deepEqual(stay.map(r=>[r.start,r.end]),[[camp.start,camp.end]]);
  const allDay = agenda({events:[{...camp,dailyHours:false,start:days[0],end:days[3]}]},days[1],days[1]);
  assert.ok(allDay[0].allDay);
});
test('a bounded weekly activity keeps the same local time, occurrence links and last Monday across winter', () => {
  const routine = [{ id: 'winter-training', label: 'Handball training', kind: 'training', personIds: ['alva'],
    club: 'Fjord HC', start: '16:00', end: '18:30', day: 1, from: '2026-10-19', to: '2027-02-28' }];
  const rows = agenda({ routine }, '2026-10-12', '2027-03-08', 'alva');
  assert.equal(rows.length, 19);
  assert.equal(rows[0].start, '2026-10-19T16:00');
  assert.equal(rows.at(-1).end, '2027-02-22T18:30');
  assert.equal(new Set(rows.map(r => r.occurrenceId)).size, rows.length);
  assert.deepEqual(rows.slice(0, 2).map(row => remindersFor(row, zone)[0].toISOString()),
    ['2026-10-19T13:00:00.000Z', '2026-10-26T14:00:00.000Z']);
  const file = calendarFeed(rows, { timezone: zone, origin: 'https://example.test', householdId: 'home' });
  assert.equal(file.match(/BEGIN:VEVENT/g).length, 19);
  assert.match(file, /DTSTART:20270222T150000Z/);
  assert.doesNotMatch(file, /DTSTART:202703/);
});
test('the first event, feed and reminder agree after a coach corrects the meeting and then cancels', () => {
  const data = structuredClone(base),
    event = data.events.find((r) => r.id === cupId);
  event.attendBy = { alva: 'going' };
  const read = () => agenda(data, date, date).find((r) => r.id === cupId);
  const feed = (row) =>
    calendarFeed([row], { timezone: zone, origin: 'https://example.test', householdId: 'family' });
  assert.equal(read().practical, date + 'T08:30');
  assert.match(feed(read()), /DTSTART:20261017T063000Z/);
  const uid = feed(read()).match(/UID:(.*)/)[1];
  event.meet = '08:15';
  assert.equal(read().practical, date + 'T08:15');
  assert.equal(read().start, date + 'T09:00');
  assert.equal(read().attendBy.alva, 'going');
  assert.equal(remindersFor(read(), zone)[1].toISOString(), '2026-10-17T05:15:00.000Z');
  assert.ok(feed(read()).includes(uid));
  event.status = 'cancelled';
  assert.equal(read().eligible, false);
  assert.deepEqual(remindersFor(read(), zone), []);
  assert.doesNotMatch(feed(read()), /BEGIN:VEVENT/);
  assert.ok(agenda(data, '2026-10-24', '2026-10-24').some((r) => r.id === 'r-northside-sat' && r.eligible));
});
test('date switches and persistent preferences only suppress an actual overlap', () => {
  const data = {
    routine: [
      { id: 'a', kid: 'k', day: 2, start: '15:00', end: '16:00', yieldsTo: 'b' },
      { id: 'b', kid: 'k', day: 2, start: '15:30', end: '16:30' },
    ],
    events: [],
  };
  const active = (d) =>
    agenda(data, d, d)
      .filter((r) => r.eligible)
      .map((r) => r.id);
  assert.deepEqual(active('2026-10-20'), ['b']);
  data.events.push({ id: 'o-a', overrideRoutine: 'a', start: '2026-10-20' });
  assert.deepEqual(active('2026-10-20'), ['a']);
  assert.deepEqual(active('2026-10-27'), ['b']);
  data.routine[1].start = '16:00';
  assert.deepEqual(active('2026-10-20'), ['a', 'b']);
});
test('the morning widget includes an overnight shift under its original link until it ends', () => {
  const data = {
    timetable: [{ id: 'night', day: 5, kind: 'work', person: 'p', start: '22:00', end: '06:00' }],
    events: [
      { id: 'past', start: '2026-10-16' },
      { id: 'school-break', start: '2026-10-16', end: '2026-10-17' },
      { id: 'training', start: '2026-10-17T09:00', meet: '08:30', end: '2026-10-17T10:00' },
    ],
  };
  const read = (time) => widgetAgenda(data, instant(date + 'T' + time, zone), zone);
  const morning = read('05:59');
  assert.equal(morning[0].id, 'training');
  assert.deepEqual(new Set(morning.map((row) => row.occurrenceId)), new Set(['training', 'school-break', 's:night:2026-10-16']));
  assert.deepEqual(read('06:00').map((row) => row.id), ['training', 'school-break']);
  assert.deepEqual(read('10:00').map((row) => row.id), ['school-break']);
});
test('school breaks omit weekly lessons while keeping a dated exception', () => {
  const data = structuredClone(base);
  data.timetable.push({
    id: 'trip',
    person: 'alva',
    kind: 'school',
    date: '2026-10-26',
    start: '09:00',
    end: '12:00',
    label: 'Trip',
  });
  const rows = agenda(data, '2026-10-26', '2026-10-26', 'alva');
  assert.ok(rows.some((x) => x.id === 'trip'));
  assert.ok(rows.some((x) => x.collection === 'breaks'));
  assert.ok(!rows.some((x) => x.id === 'tt-alva-1'));
});
test('international dates and Stockholm DST transitions are independent of device time', () => {
  assert.equal(dayKey('2026-11-30T23:30Z', zone), '2026-12-01');
  assert.equal(instant('2026-03-29T02:30', zone).toISOString(), '2026-03-29T01:30:00.000Z');
  assert.equal(instant('2026-10-25T02:30', zone).toISOString(), '2026-10-25T00:30:00.000Z');
  assert.equal(instant('2026-10-26T17:00', zone).toISOString(), '2026-10-26T16:00:00.000Z');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});
test('commitments respect person-specific attendance and unconfirmed days', () => {
  const e = {
    id: 'one',
    title: 'Trip',
    start: date,
    kid: 'both',
    personIds: ['a', 'b'],
    attendBy: { a: 'not', b: 'going' },
    optional: true,
  };
  const get = (p) => agenda({ events: [e] }, date, date, p)[0];
  assert.equal(get('a').eligible, false);
  assert.equal(get('b').eligible, true);
  assert.equal(get('all').eligible, true);
  e.status = 'tentative';
  assert.equal(get('b').eligible, false);
});
test('all-day and work feeds have stable IDs, bounded day ranges and escaped text', () => {
  const feedOptions = { timezone: zone, origin: 'https://example.test', householdId: 'h' };
  const all = agenda(
    { events: [{ id: 'e', title: 'Cup, final', start: date, end: addDays(date, 1) }] },
    date,
    date,
  );
  const f = calendarFeed(all, feedOptions);
  assert.match(f, /DTEND;VALUE=DATE:20261019/);
  assert.match(f, /SUMMARY:Cup\\, final/);
  assert.doesNotMatch(calendarFeed(all, { ...feedOptions, excluded: ['ev:e'] }), /BEGIN:VEVENT/);
  const data = {
    timetable: [
      { id: '1', kind: 'work', person: 'p', date, start: '09:00', end: '12:00' },
      { id: '2', kind: 'work', person: 'p', date, start: '12:00', end: '14:00' },
    ],
  };
  const rows = agenda(data, date, date),
    work = calendarFeed(rows, { ...feedOptions, type: 'work', personId: 'p' });
  assert.equal(work.match(/BEGIN:VEVENT/g).length, 1);
  assert.match(work, /DTEND:20261017T120000Z/);
  assert.doesNotMatch(calendarFeed(rows, feedOptions), /BEGIN:VEVENT/);
});
test('migration maps original document ids and verifies content via canonical hash', () => {
  const a = prepare(dump, cfg),
    b = prepare({ ...dump, events: Object.fromEntries(Object.entries(dump.events).reverse()) }, cfg);
  assert.equal(a.hash, b.hash);
  assert.equal(a.counts.people, 4);
  assert.deepEqual(a.rows.events[cupId], dump.events[cupId]);
});
