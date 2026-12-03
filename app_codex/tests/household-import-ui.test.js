import test from 'node:test';
import assert from 'node:assert/strict';
import { householdImportView, submitHouseholdImport } from '../web/household-import.js';
import { mergeSymbols } from '../web/club-symbols.js';
import icons from '../web/icons/fictional-clubs.json' with { type: 'json' };

const state = { mode: 'firebase', online: true, role: 'owner', user: { uid: 'owner' },
  household: { id: 'my-family', name: 'Fictional family', timezone: 'Europe/Stockholm' } };
const event = { title: 'Family breakfast', start: '2026-10-17T07:30' };
const preview = (file, s = state) => {
  let modal;
  return submitHouseholdImport({ s, m: {}, open: next => { modal = next; } }, {
    dataset: { form: 'preview-schedule-import' }, elements: { file: { files: [file] } },
  }).then(() => modal);
};
const json = value => new File([JSON.stringify(value)], 'board.json', { type: 'application/json' });
test('separate catalog entries with the same badge and overlapping aliases survive export, replay and the size limit', () => {
  const image = icons.l[0][2];
  const row = (...names) => ({sport: 'Handball', names, image});
  const incoming = [row('East juniors','United'), row('West juniors','United'), row('United'), row('United')];
  const first = mergeSymbols([], incoming);
  assert.equal(first.added, 4);
  assert.deepEqual(first.rows, incoming);
  const replay = mergeSymbols(first.rows, incoming.toReversed());
  assert.deepEqual([replay.added, replay.updated], [0, 0]);
  assert.deepEqual(replay.rows, first.rows);
  const expanded=mergeSymbols(first.rows,[row('East juniors','East under 12','United'),row('West juniors','United')]);
  assert.equal(expanded.added, 0);
  assert.equal(expanded.updated, 1);
  assert.equal(expanded.rows.length, 4);
  const mixed = mergeSymbols(first.rows.slice(0, 2),
    [row('West under 12','United'), row('East juniors','United')]);
  assert.deepEqual(mixed.rows[0], first.rows[0]);
  assert.ok(mixed.rows[1].names.includes('West under 12'));
  const smallImage = 'data:image/png;base64,iVBORw0KGgo=';
  const full = Array.from({length:1800}, (_,i) => ({sport:'Handball', names:['Club '+i], image:smallImage}));
  assert.equal(mergeSymbols(full, full).rows.length, 1800);
  assert.throws(() => mergeSymbols(full,[{...full[0], names:['Another club']}]), /1–1,800/);
});
test('board and calendar files show a destination, item preview and a separate confirm action', async () => {
  const calendar = new File([['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:meal@teamsheet',
    'DTSTART;TZID=Europe/Stockholm:20261017T073000','SUMMARY:Family breakfast','END:VEVENT','END:VCALENDAR'].join('\r\n')], 'day.ics');
  for (const file of [json({ events: { meal: event } }), calendar]) {
    const m = await preview(file);
    const [title, body] = householdImportView(state, m);
    assert.equal(title, 'Review import');
    assert.match(body, /Fictional family/);
    assert.match(body, /1 event/);
    assert.match(body, /Family breakfast/);
    assert.match(body, /data-form="apply-schedule-import"/);
    const store = { importSchedule: async rows => {
      assert.deepEqual(rows.map(row => row.fields.title), ['Family breakfast']);
      return { added: 1, assigned: 0, existing: 0, conflicts: 0 };
    } };
    let result;
    await submitHouseholdImport({ s: state, m, store, open: next => { result = next; } }, { dataset: { form: 'apply-schedule-import' } });
    assert.match(householdImportView(state, result)[1], /1 schedule item added/);
  }
});
test('a duplicate, a conflicting row, an invalid file and a changed household cannot silently import', async () => {
  for (const title of [event.title, 'Edited on the phone']) {
    const s = { ...state, events: [{ id: 'meal', ...event, title }] };
    const body = householdImportView(s, await preview(json({ events: { meal: event } }), s))[1];
    assert.match(body, title === event.title ? /already exists/ : /will be skipped/);
    assert.doesNotMatch(body, /data-form="apply-schedule-import"/);
  }
  await assert.rejects(preview(new File(['hello'], 'notes.txt')), /JSON export or an iCalendar/);
  const m = await preview(json({ events: { meal: event } }));
  const other = { ...state, household: { ...state.household, id: 'another-family' } };
  await assert.rejects(submitHouseholdImport({ s: other, m }, { dataset: { form: 'apply-schedule-import' } }), /destination household/);
  await assert.rejects(preview(json({ events: { meal: event } }), { ...state, role: 'adult' }), /as its owner/);
});
