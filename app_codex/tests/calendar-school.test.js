import assert from 'node:assert/strict';
import test from 'node:test';
import { entries } from '../web/screens.js';
import { schoolDaySlots } from '../web/calendar.js';
import { itemFor } from '../web/flows.js';

const monday = '2026-10-19';
const school = { kind: 'school', person: 'alva', day: 1 };
const schedule = {
  timetable: [
    { ...school, id: 'travel', label: 'Bus to school', start: '07:25', end: '07:55' },
    { ...school, id: 'studio', label: 'Business studies', start: '08:15', end: '12:00' },
    { ...school, id: 'reading', label: 'Library', start: '09:00', end: '09:30' },
    { ...school, id: 'project', label: 'Class visit', day: null, date: monday, start: '12:30', end: '14:00' },
    { ...school, id: 'theo-school', person: 'theo', label: 'School', start: '09:00', end: '13:00' },
    { kind: 'work', person: 'sam', day: 1, id: 'shift', label: 'Shift', start: '08:00', end: '16:00' },
  ],
  events: [], breaks: [],
};
const visible = (s, day, person) => schoolDaySlots(entries(s, day, day, person), s.timetable, person);

test('school slots respect each child’s times, keep transport, one-day exceptions and work visible, and open the original lessons', () => {
  const rows = visible(schedule, monday);
  assert.deepEqual(rows.map(row => row.title), ['Bus to school', 'Shift', 'School', 'School', 'Class visit']);
  const slot = rows.find(row => row.id === 'school-day:alva:' + monday);
  assert.equal(slot.start, monday + 'T08:15');
  assert.equal(slot.end, monday + 'T12:00');
  assert.deepEqual(slot.schoolLessons.map(row => row.id), ['studio', 'reading']);
  assert.deepEqual(itemFor(schedule, slot.occurrenceId), slot);
  assert.equal(itemFor(schedule, slot.schoolLessons[1].occurrenceId).id, 'reading');
  assert.deepEqual(visible(schedule, monday, 'theo').map(row => row.occurrenceId), ['s:theo-school:' + monday]);
  const holiday = { ...schedule, breaks: [{ id: 'break', label: 'Holiday', from: monday, to: monday, who: ['alva'] }] };
  assert.deepEqual(visible(holiday, monday, 'alva').map(row => row.title), ['Holiday', 'Class visit']);
  assert.equal(visible(holiday, monday, 'theo').length, 1);
});

test('a timetable supplied for one date collapses for that day and can be reopened from its stable link', () => {
  const timetable = schedule.timetable.filter(row => row.id === 'studio' || row.id === 'reading')
    .map(row => ({ ...row, date: monday, day: null }));
  const data = { ...schedule, timetable };
  const [slot] = visible(data, monday);
  assert.deepEqual(slot.schoolLessons.map(row => row.title), ['Business studies', 'Library']);
  assert.deepEqual(itemFor(data, slot.id), slot);
  assert.deepEqual(visible(data, '2026-10-26'), []);
});
