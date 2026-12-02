import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agenda } from '../shared/schedule.js';
import { eventStates } from '../web/event-states.js';

const household = {
  people: [
    { id: 'p', name: 'Robin' },
    { id: 'a', name: 'Alva' },
    { id: 'b', name: 'Theo' },
  ],
};
const attendance = {
  kind: 'match',
  personIds: ['a', 'b'],
  attendBy: { a: { v: 'going' }, b: 'not' },
  optional: true,
};
test('attendance, possibility and optional status remain separate; cancellation supersedes them', () => {
  const stateText = (fields, person = 'all') =>
    eventStates(household, { ...attendance, ...fields }, person).map((v) => v.text);
  assert.deepEqual(stateText({ status: 'tentative' }), ['Possible', 'Mixed attendance', 'Optional']);
  assert.deepEqual(stateText({ status: 'confirmed' }, 'a'), ['Confirmed', 'Going', 'Optional']);
  assert.deepEqual(stateText({ status: 'possible' }, 'b'), ['Possible', 'Not going', 'Optional']);
  assert.deepEqual(stateText({ kind: 'work', status: 'tentative' }, 'a'), ['Possible', 'Going', 'Optional']);
  assert.deepEqual(stateText({ kind: 'school', status: 'confirmed', wasPossible: true }, 'a'), ['Confirmed', 'Going', 'Optional']);
  assert.deepEqual(stateText({ status: 'cancelled' }), ['Cancelled']);
  assert.deepEqual(stateText({ status: 'skipped' }), ['Skipped']);
  assert.deepEqual(stateText({ attendBy: { a: 'maybe' } }, 'a'), ['Maybe', 'Optional']);
  assert.deepEqual(stateText({ attendBy: { a: 'going' } }), ['Mixed attendance', 'Optional']);
});
test('filtering by a child keeps clash and caregiver shift labels without adding an adult slot', () => {
  const date = '2026-10-17',
    item = { kid: 'a', start: date + 'T10:00', end: date + 'T11:00' };
  const records = agenda(
    {
      ...household,
      events: [
        { ...item, id: 'cup', title: 'Cup' },
        { ...item, id: 'lesson', title: 'Lesson' },
      ],
      timetable: [{ id: 'work', person: 'p', kind: 'work', date, start: '09:45', end: '13:00' }],
    },
    date,
    date,
    'a',
  );
  assert.deepEqual(
    records.map((r) => r.id),
    ['cup', 'lesson'],
  );
  assert.deepEqual(
    eventStates(household, records[0], 'a').map((v) => v.text),
    ['Clash', 'Work overlap · Robin'],
  );
});
