import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEventDescription } from '../shared/event-description.js';

const context = {
  today: '2026-10-17',
  selectedDate: '2026-12-24',
  people: [{ id: 'a', name: 'Alva' }, { id: 't', name: 'Theo' }, { id: 'ö', name: 'Örjan' }],
};
const parse = (input, overrides = {}) => parseEventDescription(input, { ...context, ...overrides });

test('fills in the party description shown on the phone, relative to the household day', () => {
  assert.deepEqual(parse('Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik'), {
    title: 'Party', start: '2026-10-18T17:00', end: '2026-10-18T20:00', place: 'Lönnvik',
    personIds: ['a'], kind: 'social', needsReview: [],
  });
});

test('accepts dictated words, named weekdays, and compact 24-hour ranges', () => {
  const draft = parse('Monday, Alva and Theo have a practice from 16:30–18:00 at North Arena');
  assert.deepEqual([draft.title, draft.start, draft.end, draft.place], [
    'Practice', '2026-10-19T16:30', '2026-10-19T18:00', 'North Arena',
  ]);
  assert.deepEqual(draft.personIds, ['a', 't']);
  assert.deepEqual(draft.needsReview, []);
  const compact = parse('Alva’s party tomorrow 5-8pm, Lönnvik');
  assert.deepEqual([compact.title, compact.start, compact.end, compact.place], [
    'Party', '2026-10-18T17:00', '2026-10-18T20:00', 'Lönnvik',
  ]);
  assert.deepEqual(compact.needsReview, []);
});

test('clocks respect noon, midnight, shared am/pm suffixes and overnight end dates', () => {
  const examples = [
    ['5 to 8 p.m.', '2026-10-18T17:00', '2026-10-18T20:00'],
    ['five p.m. to eight p.m.', '2026-10-18T17:00', '2026-10-18T20:00'],
    ['eleven to one PM', '2026-10-18T11:00', '2026-10-18T13:00'],
    ['11–1pm', '2026-10-18T11:00', '2026-10-18T13:00'],
    ['10pm until 2', '2026-10-18T22:00', '2026-10-19T02:00'],
    ['11–1am', '2026-10-18T23:00', '2026-10-19T01:00'],
    ['noon to 2', '2026-10-18T12:00', '2026-10-18T14:00'],
    ['noon to midnight', '2026-10-18T12:00', '2026-10-19T00:00'],
  ];
  for (const [range, start, end] of examples) {
    const draft = parse('Dinner tomorrow from ' + range);
    assert.deepEqual([draft.start, draft.end, draft.needsReview], [start, end, []], range);
  }
  assert.equal(parse('Lunch Sunday noon').start, '2026-10-18T12:00');
  assert.equal(parse('Dinner tomorrow at Five Guys').place, 'Five Guys');
});

test('parses ISO dates and month names and crosses the calendar year', () => {
  for (const date of ['on 2026-10-18', 'Sunday, October 18th', '18 Oct 2026', 'on 18/10']) {
    const draft = parse('School trip ' + date + ' at 10:00');
    assert.deepEqual([draft.title, draft.kind, draft.start, draft.needsReview], [
      'School trip', 'school', '2026-10-18T10:00', [],
    ]);
  }
  assert.equal(parse('Lunch tomorrow', { today: '2026-12-31' }).start, '2027-01-01');
  assert.equal(parse('Lunch on January 4').start, '2027-01-04');
  assert.equal(parse('Lunch in 3 days').start, '2026-10-20');
});

test('preserves place names, house numbers and accented family names', () => {
  const draft = parse('5pm dinner at 8 Main Street tomorrow');
  assert.deepEqual([draft.title, draft.place, draft.start, draft.needsReview], [
    'Dinner', '8 Main Street', '2026-10-18T17:00', [],
  ]);
  const concert = parse('It is a concert for Örjan tomorrow at 7pm at Malmö Live');
  assert.deepEqual([concert.title, concert.personIds, concert.place], ['Concert', ['ö'], 'Malmö Live']);
  assert.deepEqual(parse('Party tomorrow at Theo Park').personIds, []);
});

test('offers editable drafts when the date, time or participant is ambiguous', () => {
  for (const input of ['Dinner tomorrow from 5 to 8', 'Dinner tomorrow at 6', 'Party on 05/06',
    'Match on 2026-02-31', 'Lunch Tuesday or Thursday', 'Party for Morgan tomorrow',
    'Party for Alva and Morgan tomorrow']) {
    const draft = parse(input);
    assert.ok(draft.needsReview.length, input);
    assert.equal(draft.notes, input, input);
  }
  const namesakes = parse('Party for Alva tomorrow', { people: [...context.people, { id: 'a2', name: 'Alva' }] });
  assert.deepEqual(namesakes.personIds, []);
  assert.ok(namesakes.needsReview.length);
  const titleOnly = parse('Family dinner');
  assert.equal(titleOnly.title, 'Family dinner');
  assert.equal(titleOnly.start, context.selectedDate);
  assert.equal(titleOnly.end, null);
  assert.ok(titleOnly.needsReview.length);
});
