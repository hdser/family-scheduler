import assert from 'node:assert/strict';
import test from 'node:test';
import { demoImport, example } from '../web/demo.js';
import { correctionTargets } from '../shared/event-notice.js';

test('a repeating title alone does not turn a new event into a correction', () => {
  const events = [{ title: 'Party' }, { title: 'Ice Cup (U12)' }];
  assert.deepEqual(correctionTargets('Party for Theo tomorrow at 3pm', events), []);
  assert.deepEqual(correctionTargets('Party supplies moved to another store', [{ title: 'Art' }]), []);
  assert.deepEqual(correctionTargets('Ice Cup (U12) moved to 09:00', events), [events[1]]);
});

test('a pasted description and a correction produce distinct suggestions on the demo clock', () => {
  const data = example();
  const now = '2026-10-17T05:30:00Z';
  demoImport(data, { text: 'Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik' }, now);
  const party = data.inbox[0].items[0];
  assert.equal(party.action, 'add');
  assert.equal(party.fields.start, '2026-10-18T17:00');
  assert.equal(party.fields.end, '2026-10-18T20:00');
  assert.equal(party.fields.place, 'Lönnvik');
  assert.deepEqual(party.fields.personIds, ['alva']);
  assert.ok(!data.events.some(event => event.title === party.fields.title));

  demoImport(data, { text: 'Autumn Cup meet 08:15' }, now);
  const correction = data.inbox[0].items[0];
  const original = data.events.find(event => event.id === correction.targetId);
  assert.equal(correction.action, 'update');
  assert.equal(correction.fields.meet, '08:15');
  assert.equal(original.meet, '08:30');
  assert.equal(correction.fields.start, original.start);
});
test('a recurring notice cannot be applied as a one-off by the example inbox', () => {
  for (const text of ['Every Monday at 16:00, floorball', 'Floorball every other Monday at 16:00']) {
    const data = example();
    assert.throws(() => demoImport(data, { text }, '2026-10-17T05:30:00Z'));
    assert.equal(data.inbox.length, 0);
    assert.equal(data.settings.used, 0);
  }
});
