import assert from 'node:assert/strict';
import test from 'node:test';
import { agenda } from '../shared/schedule.js';
import { weeklySpan } from '../web/weekly-event.js';

test('school previews count the same occurrences as the agenda across overlapping and person-specific breaks', () => {
  const row = { id: 'class', kind: 'school', person: 'alva', day: 1, start: '09:00', end: '10:00',
    from: '2026-10-19', to: '2026-12-28' };
  const breaks = [
    { from: '2026-10-19', to: '2026-10-25', who: [] },
    { from: '2026-11-06', to: '2026-11-11', who: ['alva'] },
    { from: '2026-11-09', to: '2026-11-19', who: ['alva'] },
    { from: '2026-11-21', to: '2026-11-25', who: ['theo'] },
    { from: '2026-12-21', to: '2027-01-03', who: [] },
  ];
  for (const to of ['2026-10-24', '2026-10-31', row.to]) {
    const dated = { ...row, to };
    const occurrences = agenda({ timetable: [dated], breaks }, row.from, to).filter(r => r.id === row.id);
    const preview = weeklySpan(dated, breaks);
    assert.equal(preview.count, occurrences.length);
    assert.equal(preview.first, occurrences[0]?.date);
    assert.equal(preview.last, occurrences.at(-1)?.date);
  }
});
