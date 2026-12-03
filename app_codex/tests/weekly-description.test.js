import assert from 'node:assert/strict';
import test from 'node:test';
import { parseEventDescription, hasRepeatPattern } from '../shared/event-description.js';
import { agenda } from '../shared/schedule.js';

const context = {
  today: '2026-10-17', selectedDate: '2026-12-24',
  people: [{ id: 'a', name: 'Alva' }, { id: 't', name: 'Theo' }, { id: 's', name: 'Sam' }],
};
const parse = (input, overrides = {}) => parseEventDescription(input, { ...context, ...overrides });
const training = 'Every Monday starting next week and till end of February, there is Handball training between 16 and 18:30 for Alva, club Fjord HC';

test('a described training season has a name, person, club and 19 Mondays across the year boundary', () => {
  const d = parse(training);
  assert.deepEqual(d, {
    title: 'Handball training', kind: 'training', place: '', clubName: 'Fjord HC', personIds: ['a'], needsReview: [],
    start: '2026-10-19T16:00', end: '2026-10-19T18:30',
    recurrence: { frequency: 'weekly', day: 1, from: '2026-10-19', to: '2027-02-28' },
  });
  const calendar = { routine: [{ id: 'training', label: d.title, start: d.start.slice(11),
    end: d.end.slice(11), personIds: d.personIds, ...d.recurrence }] };
  const rows = agenda(calendar, '2026-10-12', '2027-03-08', 'a');
  assert.equal(rows.length, 19);
  assert.equal(rows[0].start, '2026-10-19T16:00');
  assert.equal(rows.at(-1).start, '2027-02-22T16:00');
  for (const row of rows) {
    assert.equal(new Date(row.date + 'T12:00Z').getUTCDay(), 1);
    assert.equal(row.start.slice(11), '16:00');
    assert.equal(row.end.slice(11), '18:30');
    assert.equal(row.occurrenceId, 'r:training:' + row.date);
  }
  assert.deepEqual(agenda(calendar, '2026-10-19', '2026-10-26', 't'), []);
});

for (const [description, expected] of [
  ['Night shift for Sam every Friday from 22:00 to 06:00, starting 2026-12-18 through 2027-01-08 at Cedar Hall',
    ['Night shift', '2026-12-18T22:00', '2026-12-19T06:00', 5, '2027-01-08', 'Cedar Hall', ['s'], 'work']],
  ['Every Wednesday Theo has chess from 5 to 6pm at Town Hall, through March',
    ['Chess', '2026-10-21T17:00', '2026-10-21T18:00', 3, '2027-03-31', 'Town Hall', ['t'], 'other']],
  ['On Wednesdays Alva has swimming from 17:00 to 18:00 at North Pool',
    ['Swimming', '2026-10-21T17:00', '2026-10-21T18:00', 3, null, 'North Pool', ['a'], 'training']],
  ['Training every Mon 16–18 for Alva',
    ['Training', '2026-10-19T16:00', '2026-10-19T18:00', 1, null, '', ['a'], 'training']],
  ['Choir practice for Alva and Theo each Thurs at seven pm until further notice',
    ['Choir practice', '2026-10-22T19:00', null, 4, null, '', ['a', 't'], 'other']],
  ['Music lesson every Friday for 3 weeks at noon',
    ['Music lesson', '2026-10-23T12:00', null, 5, '2026-11-06', '', [], 'other']],
  ['School tutoring weekly starting Monday, January 4 at 4pm until 5pm',
    ['School tutoring', '2027-01-04T16:00', '2027-01-04T17:00', 1, null, '', [], 'school']],
  ['Monday nights, basketball for Alva at 19:00',
    ['Basketball', '2026-10-19T19:00', null, 1, null, '', ['a'], 'training']],
  ['Starting next week until end of February, Monday training at 19:00',
    ['Training', '2026-10-19T19:00', null, 1, '2027-02-28', '', [], 'training']],
  ['Chess club on Mondays at 17:00 until 22 February 2027 at North Hall',
    ['Chess club', '2026-10-19T17:00', null, 1, '2027-02-22', 'North Hall', [], 'other']],
]) {
  test(description, () => {
    const d = parse(description);
    assert.deepEqual([d.title, d.start, d.end, d.recurrence?.day, d.recurrence?.to, d.place, d.personIds, d.kind], expected);
    assert.equal(d.recurrence.from, d.start.slice(0, 10));
    assert.deepEqual(d.needsReview, []);
  });
}

test('relative series use the household day and ISO weeks, including leap-year February', () => {
  const { recurrence } = parse(training, { today: '2027-11-01' });
  assert.deepEqual(recurrence, { frequency: 'weekly', day: 1, from: '2027-11-08', to: '2028-02-29' });
  assert.equal(parse('Choir every Monday starting this week at 6pm').recurrence.from, '2026-10-12');
  const sunday = parse('Every Sunday next week dinner at 16:00');
  assert.equal(sunday.start, '2026-10-25T16:00');
  const scheduled = parse('Reading every Monday from January 12, 2027 to February 12, 2027 at 17:00');
  assert.deepEqual(scheduled.recurrence, { frequency: 'weekly', day: 1, from: '2027-01-18', to: '2027-02-12' });
});

test('club labels preserve what was typed and stay separate from a location or an activity name', () => {
  for (const input of [
    'Handball training every Monday at North Arena for Alva at 16:00, club fjord HC',
    'Club: fjord HC, handball training every Monday at 16:00 at North Arena for Alva',
    'Handball training every Monday at 16:00 with club fjord HC at North Arena for Alva',
  ]) {
    const { clubName, place, title, personIds } = parse(input);
    assert.deepEqual([clubName, place, title, personIds], ['fjord HC', 'North Arena', 'Handball training', ['a']], input);
  }
  assert.equal(parse('Book club for Theo on Wednesdays at 5pm').clubName, undefined);
  for (const [title, kind] of [['Handball match', 'match'], ['Winter cup', 'tournament'], ['Piano practice', 'other'], ['Board game', 'other']]) {
    assert.equal(parse(title + ' every Thursday at 5pm').kind, kind, title);
  }
});

test('unrepresentable rules request clarification and retain the description', () => {
  for (const input of [
    'Board games every other Friday at 19:00', 'Night shift every 2 weeks for Sam',
    'Every Monday and Thursday practice for Theo at 16:00', 'Weekly swimming at 18:00',
    'Practice every Monday through the school holidays', 'Swimming every Monday except holidays',
    'Night shift every Friday in January at 20:00', 'School practice every Monday until 5/6 at noon',
    'Practice every Monday from 2026-10-19 through 2026-10-15', 'Practice every Monday until 2027-02-30',
    'Swimming every Monday starting 2026-10-19 starting 2026-10-26',
    'Math every Wednesday at 10:00 and 16:00', 'Lunch every Monday and a concert tomorrow',
    'Reading every 2nd Monday', 'Guitar alternate Monday', 'Basketball every M/W at 16:00',
    'Sports every Monday, skipping summer break', 'Practice every Monday for the next three months',
    'Training every Monday October to February 16:30–18:00', 'Practice Monday and Thursday until end of February',
    'Dentist every month on the first Friday', 'Practice on weekdays', 'Lunch weekly during term',
    'Practice every Monday for three months', 'School every Monday through March and until further notice',
  ]) {
    assert.ok(hasRepeatPattern(input), input);
    const draft = parse(input);
    assert.ok(draft.recurrenceIssue, input);
    assert.ok(draft.needsReview.includes(draft.recurrenceIssue), input);
    assert.equal(draft.recurrence, undefined, input);
    assert.equal(draft.notes, input, input);
  }
});

test('a single weekday or a club activity can still describe a one-off', () => {
  for (const input of ['Game for Alva next Monday 16:00', 'Book club on Tues at noon', 'Party tomorrow at 4pm']) {
    assert.equal(hasRepeatPattern(input), false, input);
    const draft = parse(input);
    assert.equal(draft.recurrence, undefined, input);
    assert.equal(draft.recurrenceIssue, undefined, input);
    assert.deepEqual(draft.needsReview, [], input);
  }
});
