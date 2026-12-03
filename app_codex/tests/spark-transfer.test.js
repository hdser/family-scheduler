import test from 'node:test';
import assert from 'node:assert/strict';
import { collection, doc, getDocFromServer, getDocsFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { createClient, verify } from './spark-client.js';
import { personColor } from '../web/calendar.js';

test('ownership transfer retires pending links, leaving preserves other households, and deletion requests stay private',
  { skip: process.env.TS_SPARK_TEST !== '1' }, async (t) => {
    const { householdRequest } = await import('../web/spark-households.js');
    const [owner, successor, invitee] = await Promise.all(['owner','successor','invitee'].map((name) => createClient(t, name)));
    await Promise.all([verify(successor.user), verify(invitee.user)]);
    const request = (c, path, body, method) => householdRequest(c.db, c.user, path, body, method);
    const config = { name: 'Birch household', timezone: 'Europe/Stockholm' };
    const { householdId } = await request(owner, 'households', { ...config, people: [
      { id: 'alva', name: 'Alva' }, { id: 'theo', name: 'Theo' }, { id: 'sam', name: 'Sam', color: '#234567' },
    ] });
    const profiles = await getDocsFromServer(collection(owner.db, 'households', householdId, 'people'));
    const schedule = { people: profiles.docs.map(row => ({ ...row.data(), id: row.id })) };
    assert.notEqual(personColor(schedule, 'alva'), personColor(schedule, 'theo'));
    assert.equal(personColor(schedule, 'sam'), '#234567');
    const { householdId: secondHome } = await request(successor, 'households', { ...config, name: 'Other home' });
    const path = 'households/' + householdId + '/';
    const invite = (issuer, recipient) => request(issuer, path + 'invite', { email: recipient.user.email, role: 'adult' });
    const accept = (user, invitation) => request(user, 'invites/accept', { token: invitation.token });
    const transfer = (from, to) => request(from, path + 'members', { uid: to.user.uid, role: 'owner' });
    const myHouseholds = (c) => request(c, 'me', null, 'GET');
    const memberCount = async () => (await getDocFromServer(doc(owner.db, 'households', householdId))).get('memberCount');

    assert.equal(await memberCount(), 1);
    const outstanding = await invite(owner, invitee);
    await accept(successor, await invite(owner, successor));
    assert.equal(await memberCount(), 2);
    await assert.rejects(request(owner, path + 'leave', {}), /Transfer ownership/);
    await transfer(owner, successor);
    assert.equal((await myHouseholds(owner)).role, 'adult');
    assert.equal((await myHouseholds(successor)).role, 'owner');
    await assert.rejects(accept(invitee, outstanding));
    await transfer(successor, owner);
    assert.equal(await memberCount(), 2);
    // The issuing owner is back, but this link was issued before ownership changed.
    await assert.rejects(accept(invitee, outstanding));
    await accept(invitee, await invite(owner, invitee));
    assert.equal(await memberCount(), 3);

    await request(successor, path + 'leave', {});
    assert.equal(await memberCount(), 2);
    assert.equal((await myHouseholds(successor)).householdId, secondHome);
    const membership = doc(successor.db, 'households', householdId, 'members', successor.user.uid);
    assert.equal((await getDocFromServer(membership)).exists(), false);
    await request(owner, path + 'members', { uid: invitee.user.uid, action: 'remove' });
    assert.equal((await myHouseholds(invitee)).householdId, null);
    assert.equal(await memberCount(), 1);

    const ref = doc(owner.db, 'deletionRequests', owner.user.uid);
    assert.deepEqual(await request(owner, 'deletion-request', {}), { requested: true });
    const denied = (operation) => assert.rejects(operation, (e) => e.code === 'permission-denied');
    await denied(getDocFromServer(ref));
    await denied(setDoc(ref, { requestedAt: serverTimestamp(), completed: true }));
    await denied(setDoc(doc(successor.db, 'deletionRequests', owner.user.uid), { requestedAt: serverTimestamp() }));
  });
