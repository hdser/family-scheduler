import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, doc, getDocFromServer, getFirestore, terminate, updateDoc } from 'firebase/firestore';
import { householdRequest } from '../web/spark-households.js';
import { recordRequest } from '../web/spark-records.js';
import { projectId, host, ports } from './spark-emulators.js';
import { resetBatchSize } from '../shared/schedule-reset.js';

test('Spark schedule transactions merge independent fields, identify conflicts and replay edits and deletes', {
  skip: process.env.TS_SPARK_TEST !== '1',
}, async (t) => {
  const uid = crypto.randomUUID();
  const user = { uid, email: 'record-' + uid + '@example.com', emailVerified: true };
  const app = initializeApp({ projectId, apiKey: 'demo', appId: '1:123:web:spark' }, uid);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host, ports.firestore, { mockUserToken: { sub: uid, email: user.email, email_verified: true } });
  t.after(async () => { await terminate(db); await deleteApp(app); });
  const { householdId } = await householdRequest(db, user, 'households', { name: 'Fictional home', timezone: 'UTC' });
  const write = async (collection, key, body, method) => {
    try { return await recordRequest(db, user, householdId, collection, key, body, method); }
    catch (error) {
      error.message += ' [' + collection + '/' + key + ' ' + (method || 'POST') +
        ' ' + Object.keys(body.fields || {}).join(',') + ']';
      throw error;
    }
  };
  const event = (body, method) => write('events', 'party', body, method);
  const ref = doc(db, 'households', householdId, 'events', 'party');
  const read = async () => (await getDocFromServer(ref)).data();

  for (const [collection, fields] of Object.entries({
    people: { name: 'Jo', color: '#67aabb', kind: 'child', useProfileColor: true },
    todos: { title: 'Send permission form', due: '2026-10-17', done: false },
    clubs: { name: 'Arts club', sport: 'Arts', web: 'https://example.com' },
    routine: { label: 'Weekly choir', day: 2, start: '17:00', end: '18:15', from: '2026-10-01', to: '2026-12-20' },
    timetable: { label: 'Late shift', kind: 'work', date: '2026-10-17', start: '20:00', end: '06:00' },
    breaks: { label: 'School holiday', from: '2026-10-25', to: '2026-11-02' },
  })) {
    assert.equal((await write(collection, 'sample', { create: true, fields, idempotencyKey: crypto.randomUUID() })).revision, 1);
  }
  await write('events','day-camp',{create:true,fields:{title:'Birch Camp',start:'2027-02-22T09:00',end:'2027-02-25T15:00',dailyHours:true,registrationOpens:'2026-12-11T12:00'}});
  const campRef = doc(db,'households',householdId,'events','day-camp');
  assert.equal((await getDocFromServer(campRef)).data().dailyHours,true);
  await assert.rejects(updateDoc(campRef,{revision:2,end:'2027-02-25T08:30'}),error => error.code === 'permission-denied');
  const copy = 'email-' + 'e'.repeat(64), keeper = 'r:weekly:2026-10-17';
  await write('events',copy,{create:true,fields:{title:'Choir invitation',start:'2026-10-17T17:00'}});
  await write('events',copy,{revision:1,create:false,fields:{hidden:true,mailDuplicateOf:keeper}});
  const attached = (await getDocFromServer(doc(db,'households',householdId,'events',copy))).data();
  assert.equal(attached.mailDuplicateOf,keeper);
  assert.equal(attached.hidden,true);
  await write('events',copy,{revision:2,create:false,fields:{hidden:false},base:{hidden:true}});
  const create = {
    create: true, idempotencyKey: crypto.randomUUID(),
    fields: {
      title: 'Party', start: '2026-10-17T17:00', end: '2026-10-17T20:00', meet: '16:45',
      status: 'tentative', club: 'arts', kind: 'party', kid: 'sample', personIds: ['sample'],
      team: 'Choir', optional: false, notes: 'Bring a snack', infoLabel: 'Details',
      infoUrl: 'https://example.com/party', rsvpUrl: 'https://example.com/reply',
      rsvpBy: '2026-10-16T18:00', games: [{ time: '17:30', home: 'Guest choir' }],
    },
  };
  assert.equal((await event(create)).revision, 1);
  const venue = { fields: { place: 'Hall' }, base: { place: null }, idempotencyKey: crypto.randomUUID() };
  const results = await Promise.all([
    event(venue),
    event({ fields: { 'attendBy.jo': 'going' }, base: { 'attendBy.jo': null }, idempotencyKey: crypto.randomUUID() }),
  ]);
  assert.deepEqual(results.map(r => r.revision).sort(), [2,3]);
  const current = await read();
  assert.equal(current.place, 'Hall');
  assert.equal(current.attendBy.jo, 'going');
  assert.equal(current.wasPossible, true);
  assert.deepEqual(await event(venue), { id: 'party', revision: results[0].revision, replayed: true });
  assert.equal((await read()).revision, 3);

  await assert.rejects(event({ fields: { place: 'School' }, base: { place: null } }),
    (error) => error.status === 409 && error.data.current.place === 'Hall');
  await assert.rejects(event({ fields: { 'attendBy.jo': 'not' }, base: { 'attendBy.jo': null } }),
    (error) => error.status === 409 && error.data.current.attendBy.jo === 'going');
  const denied = action => assert.rejects(action, error => error.code === 'permission-denied');
  await denied(updateDoc(ref, { source: 'email', revision: 4 }));
  await denied(updateDoc(ref, { title: 'Missed revision' }));
  await denied(updateDoc(ref, { revision: 4, extra: 'unexpected' }));
  await assert.rejects(event({ revision: 1 }, 'DELETE'), error => error.status === 409);
  const remove = { revision: 3, idempotencyKey: crypto.randomUUID() };
  assert.equal((await event(remove, 'DELETE')).revision, 4);
  assert.equal(await read(), undefined);
  await assert.rejects(event({ fields: { place: 'Field' }, create: false }), error => error.status === 409);
  assert.equal((await event(create)).replayed, true);
  assert.equal(await read(), undefined);
  await event({ ...create, idempotencyKey: crypto.randomUUID() });
  assert.equal((await event(remove, 'DELETE')).replayed, true);
  assert.equal((await read()).title, 'Party');
  const reset = 'households/' + householdId + '/schedule-reset';
  const projectPath = 'projects/' + projectId + '/databases/(default)/documents';
  const legacyIds = Array.from({length:resetBatchSize + 2}, (_, i) => 'Måndag: ' + i);
  const imported = await fetch('http://' + host + ':' + ports.firestore + '/v1/' + projectPath + ':commit', {
    method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer owner' },
    body:JSON.stringify({ writes:legacyIds.map(id => ({update:{
      name:projectPath + '/households/' + householdId + '/events/' + id,
      fields:{ title:{stringValue:'Legacy fixture'}, source:{stringValue:'board-import'} },
    }})) }),
  });
  assert.equal(imported.status, 200);
  const { targets } = await householdRequest(db, user, reset, {}, 'GET');
  assert.deepEqual(new Set(targets.map(t => t.collection)), new Set(['events','routine','timetable','breaks','todos']));
  await event({ fields: { title: 'Updated party' } });
  await write('events', 'after-review', { create:true, fields:{title:'New match', start:'2027-01-03'} });
  for (let retry = 0; retry < 2; retry++) {
    let changed = 0;
    for (let start = 0; start < targets.length; start += resetBatchSize)
      changed += (await householdRequest(db, user, reset, { targets:targets.slice(start,start + resetBatchSize) })).changed;
    assert.equal(changed, 1);
  }
  assert.equal((await read()).title, 'Updated party');
  const rest = await householdRequest(db, user, reset, {}, 'GET');
  assert.deepEqual(rest.targets.map(t => t.id).sort(), ['after-review','party']);
  assert((await getDocFromServer(doc(db,'households',householdId,'people','sample'))).exists());
  assert((await getDocFromServer(doc(db,'households',householdId,'clubs','sample'))).exists());
});
