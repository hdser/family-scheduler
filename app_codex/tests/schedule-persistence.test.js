import assert from 'node:assert/strict';
import test from 'node:test';
import { getDocFromServer, doc } from 'firebase/firestore';
import logos from '../web/icons/fictional-clubs.json' with { type: 'json' };
import { validateScheduleRecords } from '../shared/schedule-persistence.js';
import { householdRequest } from '../web/spark-households.js';
import { createClient, verify } from './spark-client.js';
import { host, ports, projectId } from './spark-emulators.js';

const row = (collection, id, fields) => ({ collection, id, fields });
const event = row('events', 'cup', { title: 'Cup', start: '2026-10-17', attendBy: { alva: 'going' } });
const club = row('clubs', 'club', { name: 'Fictional club' });
const symbol = { ...row('clubs', 'club', { symbol: logos.l[0][2] }), fillSymbol: true, expectedName: club.fields.name };
const counts = (added, assigned, existing, conflicts) => ({ added, assigned, existing, conflicts });

test('import validates the whole selection before saving, including club-only assignments', () => {
  for (const input of [
    [event, event], [event, { ...event, id: '../other' }],
    [row('members', 'intruder', { role: 'owner' })],
    [row('events', 'bad', { title: 'Missing date' })],
    [{ ...symbol, fields: { symbol: 'data:image/png;base64,YnJva2Vu' } }],
    [{ ...symbol, fields: { ...symbol.fields, name: 'Unreviewed rename' } }],
  ]) assert.throws(() => validateScheduleRecords(input));
});

for (const mode of ['spark', 'full-service']) {
  test(mode + ' owner imports are additive, replayable and scoped to the current household', {
    skip: process.env.TS_SPARK_TEST !== '1', timeout: 90000,
  }, async t => {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host + ':' + ports.firestore);
    assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, host + ':' + ports.auth);
    process.env.GCLOUD_PROJECT = projectId;
    const [owner, adult] = await Promise.all(['owner', 'adult'].map(label => createClient(t, label)));
    await verify(adult.user);
    const { householdId } = await householdRequest(owner.db, owner.user, 'households', { name: 'Import family', timezone: 'UTC' });
    const path = 'households/' + householdId;
    const invite = await householdRequest(owner.db, owner.user, path + '/invite', { email: adult.user.email });
    await householdRequest(adult.db, adult.user, 'invites/accept', { token: invite.token });
    async function save(actor, records) {
      if (mode === 'spark') return householdRequest(actor.db, actor.user, path + '/schedule-import', { records });
      const { handle } = await import('../functions/index.js');
      const token = await actor.user.getIdToken();
      const request = { path: '/api/' + path + '/schedule-import', method: 'POST', body: { records },
        get: header => header === 'Authorization' && 'Bearer ' + token };
      const response = { code: 200, set() { return this; }, status(code) { this.code = code; return this; },
        json(data) { this.data = data; return this; } };
      await handle(request, response);
      if (response.code !== 200) throw Object.assign(Error(response.data.error), { status: response.code });
      return response.data;
    }
    await assert.rejects(save(adult, [event]), error => error.status === 403);
    await assert.rejects(save(owner, [event, row('events', 'bad', { title: 'No start' })]), error => error.status === 400);
    const read = async (type, key) => (await getDocFromServer(doc(adult.db, path, type, key))).data();
    assert.equal(await read('events', 'cup'), undefined);
    const batch = [event, club, row('people', 'alva', { name: 'Alva', kind: 'child' }),
      row('todos', 'kit', { title: 'Bring kit', done: true, eventId: 'cup' })];
    assert.deepEqual(await save(owner, batch), counts(4, 0, 0, 0));
    assert.deepEqual((await read('events', 'cup')).attendBy, { alva: 'going' });
    assert.equal((await read('todos', 'kit')).done, true);
    assert.deepEqual(await save(owner, batch), counts(0, 0, 4, 0));
    for (const changed of [row('people', 'alva', { name: 'Another child', kind: 'child' }),
      row('people', 'alva', { name: 'Alva', kind: 'adult' }), row('clubs', 'club', { name: 'Another club' })]) {
      const dependent = { ...event, id: 'moved', fields: { ...event.fields, personIds: ['alva'], club: 'club' } };
      await assert.rejects(save(owner, [dependent, changed]), error => error.status === 409);
      assert.equal(await read('events', dependent.id), undefined);
    }
    assert.deepEqual(await save(owner, [{ ...symbol, expectedName: 'A club replaced after preview' }]), counts(0, 0, 0, 1));
    const initials = row('clubs', 'initials', { ...club.fields, symbol: '' });
    assert.deepEqual(await save(owner, [initials]), counts(1, 0, 0, 0));
    assert.deepEqual(await save(owner, [{ ...symbol, id: initials.id }]), counts(0, 0, 0, 1));
    assert.deepEqual(await save(owner, [symbol]), counts(0, 1, 0, 0));
    assert.equal((await read('clubs', 'club')).name, club.fields.name);
    assert.deepEqual(await save(owner, [symbol]), counts(0, 0, 1, 0));
    assert.deepEqual(await save(owner, [{ ...symbol, fields: { symbol: logos.l[1][2] } },
      { ...event, fields: { ...event.fields, title: 'A different cup' } },
      { ...symbol, id: 'removed' }]), counts(0, 0, 0, 3));
    assert.equal((await read('clubs', 'club')).symbol, symbol.fields.symbol);
    assert.equal((await read('events', 'cup')).title, event.fields.title);
    const { family } = await import('../functions/store.js');
    const legacy = family(householdId).collection('clubs').doc('old-club');
    await legacy.set({ name: 'Old club', source: 'legacy', oldField: 'keep' });
    assert.deepEqual(await save(owner, [{ ...symbol, id: legacy.id, expectedName: 'Old club' }]), counts(0, 1, 0, 0));
    const updated = await read('clubs', legacy.id);
    assert.equal(updated.oldField, 'keep');
    assert.equal(updated.source, 'legacy');
    assert.equal(updated.symbol, symbol.fields.symbol);
    const fourEvents = [1,2,3,4].map(n => row('events', 'round-' + n, {
      ...event.fields, personIds: ['alva'], club: 'club', status: 'confirmed', meet: '09:00',
      end: '2026-10-17T14:00', games: [{ time: '10:00', away: 'Other club' }], notes: 'Bring lunch.',
    }));
    assert.deepEqual(await save(owner, fourEvents), counts(4, 0, 0, 0));
    const concurrent = await Promise.all(['A','B'].map(title =>
      save(owner, [row('events', 'same', { title, start: '2026-10-18' })])));
    assert.deepEqual(concurrent.map(v => v.added).sort(), [0,1]);
    assert.deepEqual(concurrent.map(v => v.conflicts).sort(), [0,1]);
  });
}
