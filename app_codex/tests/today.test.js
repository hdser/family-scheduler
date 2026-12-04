import test from 'node:test';
import assert from 'node:assert/strict';
import { agenda, nextCommitment } from '../shared/schedule.js';
import { shell } from '../web/screens.js';
import { displayTime } from '../web/ui.js';

const timezone = 'Europe/Stockholm';
const people = [{ id: 'kid', name: 'Alva' }, { id: 'adult', name: 'Robin' }];
function today(now, records, person = 'all') {
  return shell({ household: { timezone }, people, now, ...records }, { view: 'today', person, calendarPreferences: { schoolSchedule: 'lessons' } });
}
function section(page, title) {
  return [...page.matchAll(/<section class="schedule-list">([\s\S]*?)<\/section>/g)]
    .map((match) => match[1])
    .find((html) => html.includes('<h2>' + title + '</h2>')) || '';
}

test('the household day includes overnight work and multi-day all-day items at local midnight', () => {
  const records = {
    events: [
      { id: 'trip', title: 'Family trip', start: '2026-10-16', end: '2026-10-19' },
      { id: 'past', title: 'Yesterday only', start: '2026-10-17' },
    ],
    timetable: [
      { id: 'shift', person: 'adult', kind: 'work', label: 'Night reception', date: '2026-10-17', start: '22:00', end: '06:00' },
    ],
  };
  const page = today('2026-10-17T22:00:00Z', records);
  const active = section(page, 'In progress');
  assert.ok(active.includes('Robin · Work'));
  assert.ok(active.includes(displayTime('06:00') + '<small>Ends</small>'));
  assert.ok(active.includes('data-id="s:shift:2026-10-17" data-value="2026-10-17"'));
  assert.ok(section(page, 'All day').includes('Family trip'));
  assert.equal((page.match(/Family trip/g) || []).length, 1);
  assert.ok(!page.includes('Yesterday only'));
  assert.ok(!page.includes('A little breathing room'));
  const after = today('2026-10-18T04:00:00Z', records);
  assert.ok(!section(after, 'In progress'));
  assert.ok(section(after, 'Earlier today').includes('Night reception'));
});

test('a school day keeps the selected child’s lessons and household items, including the first lesson once', () => {
  const records = {
    timetable: [
      { id: 'lesson', person: 'kid', kind: 'school', label: 'Science', date: '2026-10-19', start: '08:00', end: '09:00' },
      { id: 'art', person: 'kid', kind: 'school', label: 'Art', date: '2026-10-19', start: '12:00', end: '13:00' },
      { id: 'early', person: 'adult', kind: 'work', label: 'Early shift', date: '2026-10-19', start: '07:35', end: '12:00' },
    ],
    events: [{ id: 'day', title: 'Library due date', start: '2026-10-19' }],
    todos: [
      { id: 'reply', title: 'Answer the school', kid: 'kid' },
      { id: 'paper', title: 'Send timesheet', person: 'adult' },
    ],
  };
  const page = today('2026-10-19T05:30:00Z', records, 'kid');
  assert.equal((page.match(/Science/g) || []).length, 1);
  assert.ok(page.includes('Alva · School · Finishes ' + displayTime('09:00')));
  assert.ok(section(page, 'Later today').includes('Art'));
  assert.ok(section(page, 'All day').includes('Library due date'));
  assert.ok(page.includes('Answer the school'));
  assert.ok(!page.includes('Early shift') && !page.includes('Send timesheet'));
  const tomorrow = today('2026-10-18T20:00:00Z', records, 'kid');
  assert.ok(tomorrow.includes('Science'));
  assert.ok(tomorrow.includes('Tomorrow'));
  assert.ok(tomorrow.includes('Art'));
  assert.ok(!tomorrow.includes('class="hero"'));
});

test('a quiet Friday shows the clear day, the overdue reply and the next occupied dates separately', () => {
  const page = today('2026-12-04T18:00:00Z', {
    events: [
      { id: 'game', title: 'Sunday game', start: '2026-12-06T09:00', place: 'West Hall',
        lastChange: { before: { place: 'East Hall' }, after: { place: 'West Hall' } } },
      { id: 'maybe', title: 'Possible Saturday game', start: '2026-12-05T10:00', status: 'tentative' },
      { id: 'late', title: 'Concert', start: '2026-12-09T19:00' },
    ],
    todos: [{ id: 'reply', title: 'Confirm bus seats', due: '2026-12-03' }],
  });
  assert.ok(page.includes('Nothing scheduled today'));
  assert.ok(page.includes('Needs attention') && page.includes('Confirm bus seats'));
  assert.ok(page.includes('Coming up') && page.includes('Sunday game') && page.includes('Concert'));
  assert.ok(page.includes('Venue moved from East Hall'));
  assert.ok(!page.includes('Possible Saturday game') && !page.includes('class="hero"'));
  for (const date of ['2026-12-04', '2026-12-06', '2026-12-09'])
    assert.ok(page.includes('data-action="planner-day" data-id="' + date + '"'));
});

test('today distinguishes completed commitments from open ones and shows deadlines for the selected person', () => {
  const page = today('2026-12-04T18:00:00Z', {
    events: [{ title: 'Dentist', id: 'dentist', start: '2026-12-04T09:00', end: '2026-12-04T10:30' }],
    todos: [
      { id: 'reply', title: 'Reply today', due: '2026-12-04', kid: 'kid' },
      { id: 'later', title: 'Review next month', due: '2027-01-03', kid: 'kid' },
      { id: 'other', title: 'Adult-only errand', due: '2026-12-04', kid: 'adult' },
    ],
  }, 'kid');
  assert.ok(page.includes('Finished for today') && section(page, 'Earlier today').includes('Dentist'));
  assert.ok(page.includes('Needs attention') && page.includes('Reply today'));
  assert.ok(!page.includes('Review next month') && !page.includes('Adult-only errand'));
});

test('the next commitment changes at the practical meeting minute and the widget can fall back to the active cup', () => {
  const date = '2026-10-17';
  const events = [
    { id: 'cup', title: 'Autumn Cup', start: date + 'T09:00', meet: '08:15', end: date + 'T12:00' },
    { id: 'lesson', title: 'Lesson', start: date + 'T10:00' },
    { id: 'maybe', title: 'Possible game', start: date + 'T08:10', status: 'tentative' },
  ];
  const rows = agenda({ events }, date, date);
  assert.equal(nextCommitment(rows, '2026-10-17T06:14:00Z', timezone)?.id, 'cup');
  assert.equal(nextCommitment(rows, '2026-10-17T06:15:00Z', timezone)?.id, 'lesson');
  const withoutLesson = rows.filter((row) => row.id !== 'lesson');
  assert.equal(nextCommitment(withoutLesson, '2026-10-17T06:15:00Z', timezone)?.id, 'cup');
  assert.equal(nextCommitment(withoutLesson, '2026-10-17T10:00:00Z', timezone), null);
  const page = today('2026-10-17T06:15:00Z', { events });
  assert.ok(section(page, 'In progress').includes('Autumn Cup'));
  assert.ok(section(page, 'Other events').includes('Possible game'));
  assert.ok(!section(page, 'In progress').includes('Possible game'));
});
