import test from 'node:test';
import assert from 'node:assert/strict';
import { previewHouseholdImport, scheduleExport } from '../shared/household-import.js';
import { validateScheduleRecords } from '../shared/schedule-persistence.js';
import logos from '../web/icons/fictional-clubs.json' with { type: 'json' };
import { parseLogoPack } from '../shared/club-symbols.js';

const zone = 'Europe/Stockholm';
const bundle = (records) => ({
  format: 'family-team-sheet',
  version: 1,
  family: { board: { timezone: zone } },
  records,
});
const one = (plan, id) => plan.records.find((row) => row.id === id);

test('board weekday strings, missing training ends and custom event durations keep their displayed times', () => {
  const plan = previewHouseholdImport(
    bundle({
      routine: {
        late: { label: 'Late practice', day: '6', start: '23:30' },
        note: { day: '1', label: 'Pool times', note: 'Ask about the next lesson.' },
      },
      timetable: { class: { label: 'Science', day: '2', start: '14:00', end: '14:45' } },
      events: {
        day: { title: 'Party', start: '2027-01-19T13:00', durationMin: 240 },
        dst: { title: 'Overnight trip', start: '2027-03-28T01:30', durationMin: 120 },
        specified: {
          title: 'Recorded end',
          start: '2027-01-19T13:00',
          end: '2027-01-19T14:00',
          durationMin: 240,
        },
      },
    }),
  );
  assert.equal(one(plan, 'late').fields.day, 6);
  assert.equal(one(plan, 'late').fields.end, '01:00');
  assert.equal(one(plan, 'class').fields.day, 2);
  assert.equal(one(plan, 'day').fields.end, '2027-01-19T17:00');
  assert.equal(one(plan, 'dst').fields.end, '2027-03-28T04:30');
  assert.equal(one(plan, 'specified').fields.end, '2027-01-19T14:00');
  const appBackup = scheduleExport({
    household: { timezone: zone },
    events: [{ id: 'legacy', title: 'Party', start: '2027-01-19T13:00', durationMin: 240 }],
  });
  assert.equal(appBackup.records.events.legacy.end, '2027-01-19T17:00');
  assert.ok(plan.warnings.some((w) => w.includes('Pool times') && w.includes('no start time')));
  assert.doesNotThrow(() => validateScheduleRecords(plan.records));
});

test('profiles with the same name retain exact source identities and two source IDs cannot claim one person', () => {
  const alex = { name: 'Alex', kind: 'child' };
  const incoming = bundle({
    people: { alex1: alex, alex2: alex },
    events: {
      party: { title: 'Party', personIds: ['alex1', 'alex2'], start: '2027-01-19' },
    },
  });
  assert.throws(
    () => previewHouseholdImport(incoming, { people: { someone: alex } }),
    /Two imported profiles/,
  );
  const plan = previewHouseholdImport(incoming, { people: { alex2: alex } });
  assert.equal(one(plan, 'alex1').fields.name, 'Alex');
  assert.deepEqual(one(plan, 'party').fields.personIds, ['alex1', 'alex2']);
  const familyCollision = { ...incoming, family: { adults: [{ id: 'alex1', name: 'Alex' }] } };
  assert.throws(() => previewHouseholdImport(familyCollision), /two different people/);
});

test('a reused club ID or a conflicting event leaves linked items out while independent records import', () => {
  const practice = { label: 'Practice', club: 'northside', day: 1, start: '16:00', end: '17:00' };
  const incoming = bundle({
    clubs: { northside: { name: 'Northside HK', sport: 'handball' } },
    routine: { practice, other: { ...practice, club: '', yieldsTo: 'practice' } },
    events: {
      game: { title: 'Game', club: 'northside', start: '2027-01-19' },
      skip: { title: 'Skip', cancelsRoutine: 'other', start: '2027-01-19' },
      party: { title: 'Party', start: '2027-01-19' },
      trip: { title: 'Trip', start: '2027-01-19' },
    },
    todos: {
      dues: { title: 'Fees', eventId: 'game' },
      reply: { title: 'Reply', eventId: 'party' },
      pack: { title: 'Pack', eventId: 'trip' },
    },
  });
  const current = {
    clubs: { northside: { name: 'Southside', sport: 'handball' } },
    routine: { practice },
    events: { party: { title: 'Other party', start: '2027-01-19' } },
  };
  const result = previewHouseholdImport(incoming, current, parseLogoPack(logos));
  assert.deepEqual(
    result.records.map((r) => r.id),
    ['trip', 'pack'],
  );
  assert.equal(result.conflicts, 2);
  assert.ok(result.warnings.some((w) => w.startsWith('5 linked items were skipped')));
  assert.equal(result.counts.events, 1);
  assert.equal(result.counts.todos, 1);
});

test('a matching club keeps an intentionally empty crest and only a missing crest can be filled', () => {
  const incoming = bundle({ clubs: { hk: { name: 'Northside HK', sport: 'handball' } } });
  const destination = (symbol) => ({ clubs: { hk: { name: 'NORTHSIDE HK', sport: 'handball', symbol } } });
  const library = parseLogoPack(logos);
  assert.equal(previewHouseholdImport(incoming, destination(''), library).assignments, 0);
  const fill = previewHouseholdImport(incoming, destination(null), library);
  assert.equal(fill.assignments, 1);
  assert.equal(fill.records[0].expectedName, 'NORTHSIDE HK');
  assert.doesNotThrow(() => validateScheduleRecords(fill.records));
});

test('club programmes may label individual games with the team taking part', () => {
  const games = [{ time: '10:00', home: 'North', away: 'South', place: 'Hall', team: 'North U10' }];
  const plan = previewHouseholdImport({events:{cup:{title:'Cup',start:'2027-01-02',games}}});
  assert.deepEqual(plan.records[0].fields.games, games);
});
