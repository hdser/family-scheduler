import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  validDate,
  cleanFields,
  complete,
  mergePatch,
  patchAttendance,
  suggest,
  assertQuota,
  signedBody,
  quietAt,
} from '../functions/domain.js';

test('attendance conflicts apply per child, preserve siblings and accept a retried identical edit', () => {
  const current = { attendBy: { first: 'going', second: 'maybe' } };
  const update = patchAttendance(current, { 'attendBy.first': 'not' }, { 'attendBy.first': 'going' });
  assert.deepEqual(update.patch.attendBy, { first: 'not', second: 'maybe' });
  assert.throws(
    () => patchAttendance(current, { 'attendBy.second': 'not' }, { 'attendBy.second': 'going' }),
    (e) => e.status === 409,
  );
  assert.doesNotThrow(() =>
    patchAttendance(current, { 'attendBy.first': 'going' }, { 'attendBy.first': 'maybe' }),
  );
});
test('weekly records accept bounded series, unlisted clubs and overnight shifts', () => {
  const practice = { label: 'Handball training', kind: 'training', day: 1, start: '16:00', end: '18:30',
    club: 'Fjord HC', personIds: ['kid'], from: '2026-10-19', to: '2027-02-28' };
  assert.deepEqual(complete('routine', cleanFields('routine', practice)), practice);
  for (const to of ['2026-10-18', '2026-10-21'])
    assert.throws(() => complete('routine', { ...practice, from: '2026-10-20', to }), /weekday/);
  const night = { label: 'Night shift', kind: 'work', person: 'adult', club: 'Community centre',
    day: 5, start: '22:00', end: '06:00', from: '2026-10-23' };
  assert.deepEqual(complete('timetable', cleanFields('timetable', night)), night);
  assert.throws(() => complete('timetable', { ...night, end: night.start }));
});
test('import field allowlist protects parent decisions and unsafe links are rejected', () => {
  assert.deepEqual(
    cleanFields(
      'events',
      {
        status: 'confirmed',
        attend: 'not',
        attendBy: { p: 'not' },
        hidden: true,
        statusByHand: true,
        source: 'owner',
        sourceUrl: 'private',
      },
      true,
    ),
    { status: 'confirmed' },
  );
  assert.throws(() => cleanFields('events', { infoUrl: 'javascript:void(0)' }));
  assert.throws(() => complete('events', { title: 'Trip', start: '2026-02-31' }));
  assert(!validDate('2026-13-01'));
  assert(validDate('2028-02-29'));
});
test('strong matches need one target; explicit original date resolves a rescheduled practice', () => {
  const rows = [
    { id: 'p', title: 'Practice', start: '2026-12-01T10:00', personIds: ['a'], source: 'forward' },
  ];
  const item = {
    collection: 'events',
    fields: { title: 'Practice', start: '2026-12-08T11:00', personIds: ['a'] },
  };
  assert.equal(suggest(item, rows).ambiguous, true);
  const change = suggest({ ...item, previousDate: '2026-12-01' }, rows);
  assert.equal(change.targetId, 'p');
  assert.equal(change.targetBase.start, '2026-12-01T10:00');
  assert.equal(
    suggest({ ...item, previousDate: '2026-12-01' }, [...rows, { ...rows[0], id: 'q' }]).ambiguous,
    true,
  );
  assert.equal(
    suggest({ ...item, previousDate: '2026-12-01' }, [{ ...rows[0], source: 'manual' }]).autoSafe,
    false,
  );
});
test('field preconditions honor independent edits and detect stale schedule edits', () => {
  const record = { title: 'Practice', meet: '08:15', place: 'Hall B' };
  assert.equal(mergePatch(record, { meet: '08:30' }, { meet: '08:15', place: 'Hall A' }).place, 'Hall B');
  assert.throws(
    () => mergePatch(record, { meet: '08:30' }, { meet: '08:00' }),
    (e) => e.status === 409,
  );
  assertQuota(39);
  assert.throws(
    () => assertQuota(40),
    (e) => e.status === 429,
  );
});
test('relay HMAC binds payload and timestamp; overnight quiet hours cross midnight', () => {
  const timestamp = 1750000000000,
    body = Buffer.from('{"text":"notice"}'),
    key = 'fixture';
  const signature = createHmac('sha256', key)
    .update(timestamp + '.')
    .update(body)
    .digest('hex');
  assert(signedBody(key, String(timestamp), body, signature, timestamp));
  assert(!signedBody(key, String(timestamp), Buffer.from('{}'), signature, timestamp));
  assert(!signedBody(key, String(timestamp), body, signature, timestamp + 310000));
  assert(quietAt('2026-12-02T00:15', '22:00', '07:00'));
  assert(!quietAt('2026-12-02T07:00', '22:00', '07:00'));
});
