import assert from 'node:assert/strict';
import test from 'node:test';
import { applyRecordEdit } from '../functions/domain.js';
import { reviewedEdit } from '../web/edits.js';

test('retry uses the values shown in review and preserves another child’s attendance', () => {
  const record = { title: 'Cup', place: 'West', attendBy: { alva: 'maybe', theo: 'going' } };
  const fields = { place: 'East', 'attendBy.alva': 'going' };
  const rejected = (current, base) => {
    let response;
    assert.throws(() => applyRecordEdit('events', current, fields, base), (error) => {
      response = error.current;
      return error.status === 409;
    });
    return response;
  };
  const originalConflict = rejected(record, { place: 'North', 'attendBy.alva': null });
  assert.deepEqual(originalConflict, { place: 'West', attendBy: { alva: 'maybe' } });
  const firstRetry = reviewedEdit({ fields, current: originalConflict });
  const changedAgain = { ...record, attendBy: { alva: 'not', theo: 'going' } };
  const nextConflict = rejected(changedAgain, firstRetry.base);
  assert.deepEqual(nextConflict, { place: 'West', attendBy: { alva: 'not' } });
  const secondRetry = reviewedEdit({ fields, current: nextConflict });
  const accepted = applyRecordEdit('events', changedAgain, fields, secondRetry.base);
  assert.equal(accepted.place, 'East');
  assert.deepEqual(accepted.attendBy, { alva: 'going', theo: 'going' });
});

test('stored conflict variants keep the same comparison for missing values and dotted field names', () => {
  const fields = { notes: 'Bring kit', 'attendBy.alva': 'maybe' };
  for (const conflict of [
    { fields, current: { attendBy: { alva: 'going' } } },
    { mine: fields, theirs: { 'attendBy.alva': 'going' } },
    { changes: fields, latest: { attendBy: { alva: 'going' } } },
  ]) {
    const retry = reviewedEdit(conflict);
    assert.deepEqual(retry.fields, fields);
    assert.deepEqual(retry.base, { notes: null, 'attendBy.alva': 'going' });
  }
});
