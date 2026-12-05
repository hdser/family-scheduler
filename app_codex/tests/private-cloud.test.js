import test from 'node:test';
import assert from 'node:assert/strict';
import { getApp, deleteApp } from 'firebase/app';
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, getFirestore, terminate, updateDoc } from 'firebase/firestore';
import { authOrigin, host, ports, projectId } from './spark-emulators.js';
import { privateResetTargets, resetReview } from '../web/schedule-reset.js';

const config = { projectId, apiKey: 'demo', appId: '1:123:web:spark' };
const database = 'http://' + host + ':' + ports.firestore + '/v1/projects/' + projectId + '/databases/(default)/documents/';
const admin = { Authorization: 'Bearer owner' };
const cloudTest = { skip: process.env.TS_SPARK_TEST !== '1', timeout:90000 };

test('a private owner resets reviewed schedule data and a viewer retains access to profiles and crests', cloudTest, async t => {
  const owner = await device(t);
  const home = await owner.client.create();
  const other = await device(t, home.access.householdId);
  const viewer = await other.client.open(await home.invite('viewer'));
  await home.writeBatch([
    {collection:'clubs', id:'club', edit:() => ({name:'Fixture', symbol:'fictional crest'})},
    {collection:'people', id:'child', edit:() => ({name:'Fictional child'})},
    {collection:'events', id:'exception', edit:() => ({cancelsRoutine:'weekly', start:'2027-01-03'})},
    {collection:'routine', id:'weekly', edit:() => ({label:'Fixture practice'})},
  ]);
  const review = await resetReview(privateResetTargets(await home.getRows()));
  await home.write('events','new',() => ({title:'Arrived after review'}));
  await assert.rejects(viewer.resetScheduleBatch(review), /owner/);
  await home.resetScheduleBatch(review);
  await home.resetScheduleBatch(review);
  const rows = await viewer.getRows();
  assert.deepEqual(rows.map(row => row.id).sort(), ['child','club','new']);
  assert.equal(rows.find(row => row.id === 'club').data.symbol, 'fictional crest');
  const stored = await getDocsFromServer(collection(owner.db,'privateVaults',home.access.householdId,'items'));
  assert.equal(stored.size, 3);
});
async function device(t, householdId, name = 'private-test-' + crypto.randomUUID()) {
  const { privateCloud } = await import('../web/private-cloud.js');
  const client = await privateCloud(config, { name, householdId, emulatorHost:host, authPort:ports.auth, firestorePort:ports.firestore });
  const app = getApp('team-sheet-private:' + name + ':' + client.householdId), db = getFirestore(app);
  t.after(async () => { await terminate(db); await deleteApp(app); });
  return { client, db };
}

function readRows(session, predicate) {
  return new Promise((resolve, reject) => {
    let stop;
    const timer = setTimeout(() => { stop?.(); reject(Error('Timed out waiting for decrypted family changes.')); }, 15000);
    stop = session.watch(rows => {
      if (!predicate(rows)) return;
      clearTimeout(timer);
      stop?.();
      resolve(rows);
    }, err => { clearTimeout(timer); stop?.(); reject(err); });
  });
}

test('private sync stores ciphertext and unidentified accounts, merges two devices, and enforces grants', cloudTest, async t => {
  const owner = await device(t);
  const householdId = owner.client.householdId;
  const [editor, viewer, stranger] = await Promise.all(Array.from({length:3}, () => device(t,householdId)));
  const home = await owner.client.create();
  const prefix = 'privateVaults/' + home.access.householdId;
  const adultAccess = await home.invite('adult'), viewAccess = await home.invite('viewer');
  const [adult, readOnly] = await Promise.all([editor.client.open(adultAccess), viewer.client.open(viewAccess)]);
  assert.equal(adult.role, 'adult');
  assert.equal(readOnly.role, 'viewer');
  const familyName = 'Copper Sparrow Fixture', member = 'Juniper Fixture', title = 'Garden rehearsal fixture';
  const venue = 'Cedar Lantern Pavilion', alias = 'fixture+teamsheet-123@gmail.com';
  await home.writeBatch([
    { collection: 'household', id: 'settings', edit: () => ({ name: familyName, timezone: 'Europe/Stockholm', familyForwardingAddress: alias }) },
    { collection: 'people', id: 'fixture-child-id', edit: () => ({ name: member, kind: 'child' }) },
    { collection: 'events', id: 'fixture-event-id', edit: () => ({ title, start: '2031-02-04T13:45', personIds: ['fixture-child-id'] }) },
  ]);
  const currentEvent = rows => rows.find(row => row.collection === 'events' && row.id === 'fixture-event-id')?.data;
  await Promise.all([
    home.write('events', 'fixture-event-id', current => ({ ...current, place: venue }))
      .catch(cause => { throw Error('Concurrent owner venue edit failed', { cause }); }),
    adult.write('events', 'fixture-event-id', current => ({ ...current, attendBy: { 'fixture-child-id': 'going' } }))
      .catch(cause => { throw Error('Concurrent adult attendance edit failed', { cause }); }),
  ]);
  const rows = await readRows(readOnly, values => currentEvent(values)?.place === venue && currentEvent(values)?.attendBy?.['fixture-child-id'] === 'going');
  assert.equal(currentEvent(rows).title, title);
  assert.equal(rows.find(row => row.collection === 'household').data.familyForwardingAddress, alias);
  await assert.rejects(readOnly.write('events', 'fixture-event-id', item => ({ ...item, title: 'Viewer edit' })));
  await assert.rejects(adult.invite('adult'));
  await assert.rejects(getDocFromServer(doc(stranger.db, prefix)), e => e.code === 'permission-denied');
  await assert.rejects(getDocFromServer(doc(stranger.db, 'users', stranger.client.uid)), e => e.code === 'permission-denied');
  await assert.rejects(getDocsFromServer(collection(stranger.db, prefix + '/items')), e => e.code === 'permission-denied');
  await assert.rejects(stranger.client.open({ ...viewAccess, key: 'A'.repeat(43) }));
  const memberCheck = await fetch(database + prefix + '/devices/' + stranger.client.uid, { headers: admin });
  assert.equal(memberCheck.status, 404);
  const encrypted = await getDocsFromServer(collection(viewer.db, prefix + '/items'));
  const normalItem = encrypted.docs.find(item => !item.get('ownerOnly'));
  const ownerItem = encrypted.docs.find(item => item.get('ownerOnly'));
  await assert.rejects(updateDoc(normalItem.ref, { revision: normalItem.get('revision') + 1 }), e => e.code === 'permission-denied');
  await assert.rejects(updateDoc(doc(editor.db, ownerItem.ref.path), { revision: ownerItem.get('revision') + 1 }),
    e => e.code === 'permission-denied');

  // Inspect the emulator as the project operator, independently of the client decryptor.
  const docs = [];
  for (const suffix of ['', '/items', '/grants', '/devices', '/links']) {
    const response = await fetch(database + prefix + suffix, { headers: admin });
    assert.equal(response.status, 200);
    const value = await response.json();
    docs.push(...(suffix ? value.documents || [] : [value]));
    if (suffix === '/items') {
      assert.equal(value.documents.length, 3);
      for (const row of value.documents) assert.ok(row.fields.ciphertext && row.fields.iv, 'encrypted envelope');
    }
  }
  const raw = JSON.stringify(docs);
  for (const marker of [familyName, member, title, venue, alias, 'fixture-child-id', 'fixture-event-id', '2031-02-04', home.access.key])
    assert.ok(!raw.includes(marker), 'a private value was present in the Firestore operator view');
  const accounts = await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/projects/' + projectId + '/accounts:batchGet?maxResults=1000', { headers: admin });
  assert.equal(accounts.status, 200);
  const authData = await accounts.json();
  for (const device of [owner, editor, viewer, stranger]) {
    const identity = authData.users.find(row => row.localId === device.client.uid);
    assert.ok(identity, 'anonymous Firebase identity exists');
    for (const key of ['email', 'displayName', 'phoneNumber']) assert.equal(identity[key], undefined);
    assert.equal((identity.providerUserInfo || []).length, 0);
  }
  await home.revoke(adultAccess.capability);
  await assert.rejects(adult.write('events', 'fixture-event-id', current => ({ ...current, place: 'After removal' })));
  await assert.rejects(editor.client.open(adultAccess));
  await home.destroy();
  await assert.rejects(getDocsFromServer(collection(viewer.db, prefix + '/items')), e => e.code === 'permission-denied');
});

test('one phone uses independent family identities, retires one and resumes an interrupted deletion from recovery', cloudTest, async t => {
  const phone = 'same-phone-' + crypto.randomUUID();
  const first = await device(t, undefined, phone), second = await device(t, undefined, phone);
  const family = await first.client.create(), other = await second.client.create();
  assert.notEqual(first.client.uid,second.client.uid);
  await assert.rejects(second.client.open(family.access));
  await family.write('events','example', () => ({title:'Fictional practice'}));
  const editor = await family.invite('adult');
  assert.deepEqual(await family.invite('adult'), editor);
  await family.retireDevice();
  const path = 'privateVaults/' + first.client.householdId;
  const request = suffix => fetch(database + path + suffix,{headers:admin});
  assert.equal((await request('/devices/' + first.client.uid)).status,404);
  assert.equal((await request('/grants/' + editor.capability)).status,200);
  const accounts = await (await fetch(authOrigin + '/identitytoolkit.googleapis.com/v1/projects/' + projectId +
    '/accounts:batchGet?maxResults=1000', {headers:admin})).json();
  assert.ok(!accounts.users?.some(u => u.localId === first.client.uid));
  assert.ok(accounts.users.some(u => u.localId === second.client.uid));

  const recovered = await device(t,first.client.householdId);
  const session = await recovered.client.open(family.access);
  assert.equal((await session.getRows())[0].data.title, 'Fictional practice');
  // Interrupt just after the deletion lock, before any item or grant is erased.
  await updateDoc(doc(recovered.db,path), {state:'deleting',ownerUid:recovered.client.uid});
  const replacement = await device(t, first.client.householdId);
  const resumed = await replacement.client.open(family.access);
  assert.equal(resumed.deleting,true);
  const oldItems = await getDocsFromServer(collection(recovered.db,path + '/items'));
  await assert.rejects(deleteDoc(oldItems.docs[0].ref), error => error.code === 'permission-denied');
  const lateEditor = await device(t,first.client.householdId);
  await assert.rejects(lateEditor.client.open(editor));
  await resumed.destroy();
  assert.equal((await request('')).status,404);
  for (const suffix of ['/items','/grants','/devices','/links'])
    assert.deepEqual((await (await request(suffix)).json()).documents || [],[]);
  assert.deepEqual(await other.getRows(),[]);
  await other.destroy();
});

test('a closed-phone mail delivery reaches a viewer and editor once and its credential is revocable', cloudTest, async t => {
  const { getAuth } = await import('firebase/auth');
  const { setDoc } = await import('firebase/firestore');
  const { sealVault } = await import('../shared/private-vault.js');
  const owner = await device(t), home = await owner.client.create(), setup = await home.mailSetup();
  const reader = await device(t, setup.householdId), viewer = await reader.client.open(await home.invite('viewer'));
  const writer = await device(t,setup.householdId), uid = getAuth(writer.db.app).currentUser.uid;
  const root = ['privateVaults',setup.householdId];
  await setDoc(doc(writer.db,...root,'devices',uid),{role:'mail',capability:setup.capability});
  const message = 'a'.repeat(64), ref = doc(writer.db,...root,'mailEvents',message);
  const row = {collection:'events', fields:{title:'Rowing practice',start:'2031-02-04T16:00',personIds:[]}};
  const envelope = await sealVault({key:setup.deliveryKey,householdId:setup.householdId+'_'+message,revision:1,data:row});
  await setDoc(ref,envelope); await setDoc(ref,envelope);
  await assert.rejects(getDocFromServer(ref),/permission/i);
  await assert.rejects(getDocsFromServer(collection(writer.db,...root,'items')),/permission/i);
  const preview = (await viewer.getRows()).find(r=>r.collection==='events');
  assert.equal(preview.data.title,'Rowing practice');
  await home.getRows();
  await home.write('events',preview.id,old=>({...old,place:'Changed by family'}));
  await setDoc(ref,envelope);
  const rows = (await home.getRows()).filter(r=>r.collection==='events');
  assert.equal(rows.length,1); assert.equal(rows[0].data.place,'Changed by family');
  await home.revokeRole('mail');
  await assert.rejects(setDoc(ref,envelope),/permission/i);
});

test('the Google timer installs once, refreshes its anonymous credential and delivers through real REST rules',cloudTest,async t=>{
  const owner=await device(t), home=await owner.client.create(), setup=await home.mailSetup();
  const {googleScriptFixture}=await import('./google-script-emulator.js');
  const timer=await googleScriptFixture(setup);
  timer.install(); timer.install(); assert.equal(timer.triggers.length,1); assert.equal(timer.triggers[0].minutes,5);
  assert.ok(await home.mailStatus()); timer.sync(); timer.sync();
  const events=(await home.getRows()).filter(r=>r.collection==='events');
  assert.equal(events.length,1); assert.equal(events[0].data.place,'Maple Hall');
  await home.revokeRole('mail'); assert.throws(()=>timer.sync(),/403/);
  timer.stop(); assert.equal(timer.triggers.length,0);
});

test('phone pairing is encrypted, bound to the inbox, consumed once and revocable per family', cloudTest, async t => {
  const owner = await device(t), home = await owner.client.create(), setup = await home.mailSetup();
  const address = 'fixture+kinday-123456abcdef@gmail.com';
  const config = {...setup,address,people:[],timezone:'Europe/Stockholm'};
  const {googleScriptFixture} = await import('./google-script-emulator.js');
  const timer = await googleScriptFixture(setup);
  const wrong = await home.prepareMailPair({...config,address:address.replace('fixture','another')});
  assert.throws(() => timer.enable(setup.householdId,wrong),/Google account/);
  const key = await home.prepareMailPair(config);
  assert.throws(() => timer.enable(setup.householdId,wrong),/newer setup/);
  assert.equal(timer.triggers.length,0);
  assert.equal(timer.preview(setup.householdId,key),address);
  assert.equal(timer.triggers.length,0);
  const pairPath = database + 'privateVaults/' + setup.householdId + '/mailSetup/current';
  const raw = await (await fetch(pairPath)).text();
  assert.ok(raw.includes('ciphertext'));
  for (const secret of [key,address,setup.capability,setup.deliveryKey,home.access.key]) assert.ok(!raw.includes(secret));
  assert.equal(timer.enable(setup.householdId,key),true);
  assert.throws(() => timer.enable(setup.householdId,key),/expired/);
  assert.ok(await home.mailStatus());
  const second = await device(t), home2 = await second.client.create(), setup2 = await home2.mailSetup();
  const key2 = await home2.prepareMailPair({...config,...setup2,address:address.replace('abcdef','000001')});
  timer.enable(setup2.householdId,key2);
  assert.equal(timer.triggers.length,1);
  timer.check(setup.householdId);
  assert.equal((await home.getRows()).filter(r=>r.collection==='events').length,1);
  assert.equal((await home2.getRows()).filter(r=>r.collection==='events').length,0);
  await home.revokeRole('mail'); timer.check(setup.householdId);
  assert.equal(timer.triggers.length,1);
  await home2.revokeRole('mail'); timer.check(setup2.householdId);
  assert.equal(timer.triggers.length,0);
});
