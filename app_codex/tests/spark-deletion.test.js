import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteDoc, doc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { createClient, verify } from './spark-client.js';
import { host, ports, projectId } from './spark-emulators.js';
import { householdRequest } from '../web/spark-households.js';
import { recordRequest } from '../web/spark-records.js';

const enabled = process.env.TS_SPARK_TEST === '1';
const admin = { Authorization: 'Bearer owner' };
const documents = 'http://' + host + ':' + ports.firestore + '/v1/projects/' + projectId +
  '/databases/(default)/documents/';
const request = (account, path, body = {}, method = 'POST') =>
  householdRequest(account.db, account.user, path, body, method);

async function fixtureDoc(path) {
  const response = await fetch(documents + path, { headers: admin });
  if (response.status === 404) return null;
  assert.equal(response.status, 200);
  return (await response.json()).fields || {};
}

test('deleting an account checks every owned family before erasure and preserves the remaining caregivers’ schedule',
  { skip: !enabled }, async (t) => {
    const [parent, peer, guest] = await Promise.all(['closing', 'remaining', 'invited'].map(label => createClient(t, label)));
    await Promise.all([verify(peer.user), verify(guest.user)]);
    const createHome = async (name) =>
      (await request(parent, 'households', { name, timezone: 'UTC', people: [{ id: 'child', name: 'Jo' }] })).householdId;
    const solo = await createHome('Solo family');
    const shared = await createHome('Shared family');
    const soloPath = 'households/' + solo;
    const sharedPath = 'households/' + shared;
    const invite = await request(parent, sharedPath + '/invite', { email: peer.user.email, role: 'adult' });
    await request(peer, 'invites/accept', { token: invite.token });
    const offer = await request(parent, soloPath + '/invite', { email: guest.user.email, role: 'adult' });
    for (const home of [solo, shared]) {
      await recordRequest(parent.db, parent.user, home, 'events', 'party', {
        create: true, fields: { title: 'Family party', start: '2026-10-17T17:00' }, idempotencyKey: 'receipt',
      });
    }
    const uid = parent.user.uid;
    const denied = action => assert.rejects(action, error => error.code === 'permission-denied');
    await denied(setDoc(doc(guest.db, 'accountClosures', uid), { requestedAt: serverTimestamp() }));
    await denied(deleteDoc(doc(guest.db, 'users', uid)));
    for (const actor of [parent, peer]) {
      const house = doc(actor.db, sharedPath);
      await denied(updateDoc(house, { memberCount: 1 }));
      await denied(setDoc(house, { deletedAt: serverTimestamp() }));
      await denied(deleteDoc(house));
    }

    await assert.rejects(request(parent, 'delete-account'), (e) => e.status === 409);
    for (const path of ['users/' + uid, soloPath + '/events/party', sharedPath + '/events/party',
      soloPath + '/members/' + uid, sharedPath + '/members/' + uid, 'sparkInvites/' + offer.token]) {
      assert.ok(await fixtureDoc(path), path + ' must survive the refused deletion');
    }
    assert.equal(await fixtureDoc('accountClosures/' + uid), null);

    await request(parent, sharedPath + '/members', { uid: peer.user.uid, role: 'owner' });
    // Simulate closing the app just after the server reserved this account for deletion.
    await setDoc(doc(parent.db, 'accountClosures', uid), { phase: 'checking', createdAt: serverTimestamp() });
    await assert.rejects(request(guest, 'invites/accept', { token: offer.token }));
    assert.equal(await fixtureDoc(soloPath + '/members/' + guest.user.uid), null);
    await request(parent, 'delete-account');
    // Simulate reopening after the final Firestore commit and before the Auth call completed.
    await request(parent, 'delete-account');

    for (const path of ['users/' + uid, 'users/' + uid + '/households/' + solo,
      'users/' + uid + '/households/' + shared, soloPath + '/events/party', soloPath + '/people/child',
      soloPath + '/members/' + uid, soloPath + '/members/' + uid + '/recordReceipts/receipt',
      'sparkInvites/' + offer.token, sharedPath + '/members/' + uid,
      sharedPath + '/members/' + uid + '/recordReceipts/receipt']) {
      assert.equal(await fixtureDoc(path), null, path);
    }
    const oldHome = await fixtureDoc(soloPath);
    assert.deepEqual(Object.keys(oldHome || {}), ['deletedAt']);
    assert.equal((await fixtureDoc('accountClosures/' + uid)).phase.stringValue, 'complete');
    await denied(getDocFromServer(doc(parent.db, sharedPath, 'events', 'party')));
    await denied(setDoc(doc(parent.db, 'users', uid), { householdId: null }));
    await assert.rejects(request(guest, 'invites/accept', { token: offer.token }));
    assert.equal((await getDocFromServer(doc(peer.db, sharedPath, 'events', 'party'))).get('title'), 'Family party');
  });

test('accepting an outstanding invitation and deleting a sole-owner account cannot both take effect',
  { skip: !enabled }, async (t) => {
    const [owner, guest] = await Promise.all(['racing-owner','racing-guest'].map(label => createClient(t, label)));
    await verify(guest.user);
    const { householdId } = await request(owner, 'households', { name: 'Fictional race', timezone: 'UTC' });
    const path = 'households/' + householdId;
    const offer = await request(owner, path + '/invite', { email: guest.user.email, role: 'adult' });
    const [erasure, admission] = await Promise.allSettled([
      request(owner, 'delete-account'), request(guest, 'invites/accept', { token: offer.token }),
    ]);
    const guestIndex = await fixtureDoc('users/' + guest.user.uid + '/households/' + householdId);
    const guestMember = await fixtureDoc(path + '/members/' + guest.user.uid);
    assert.equal(Boolean(guestIndex), Boolean(guestMember));
    if (admission.status === 'fulfilled') {
      assert.equal(erasure.status, 'rejected');
      assert.ok(guestMember);
      assert.equal((await fixtureDoc(path)).ownerUid.stringValue, owner.user.uid);
      assert.equal(await fixtureDoc('accountClosures/' + owner.user.uid), null);
    } else {
      assert.equal(guestMember, null);
      // A server-side contention rejection is retryable with the original user.
      if (erasure.status === 'rejected') await request(owner, 'delete-account');
      assert.deepEqual(Object.keys(await fixtureDoc(path)), ['deletedAt']);
    }
  });

test('a former member’s records are cleaned when either the member or the last owner deletes their account',
  { skip: !enabled }, async (t) => {
    for (const who of ['former member', 'owner']) {
      const owner = await createClient(t, 'remaining-owner'), former = await createClient(t, 'former-member');
      await verify(former.user);
      const { householdId } = await request(owner, 'households', { name: 'Fictional home', timezone: 'UTC' });
      const house = 'households/' + householdId, uid = former.user.uid;
      const offer = await request(owner, house + '/invite', { email: former.user.email, role: 'adult' });
      await request(former, 'invites/accept', { token: offer.token });
      await recordRequest(former.db, former.user, householdId, 'events', 'party', {
        create: true, fields: { title: 'Family party', start: '2026-10-17T17:00' }, idempotencyKey: 'receipt',
      });
      if (who === 'former member') await request(former, house + '/leave');
      else await request(owner, house + '/members', { uid, action: 'remove' });
      const paths = [house + '/members/' + uid + '/recordReceipts/receipt',
        house + '/departedMembers/' + uid, 'users/' + uid + '/departedHomes/' + householdId];
      for (const path of paths) assert.ok(await fixtureDoc(path), path);
      await request(who === 'former member' ? former : owner, 'delete-account');
      for (const path of paths) assert.equal(await fixtureDoc(path), null, path);
      assert.equal(Boolean(await fixtureDoc(house + '/events/party')), who === 'former member');
    }
  });
