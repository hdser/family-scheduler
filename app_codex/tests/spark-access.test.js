import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  collection, doc, getDocFromServer, getDocsFromServer, serverTimestamp, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore';
import { host, origin, ports, projectId } from './spark-emulators.js';
import { createClient, verify } from './spark-client.js';

const enabled = process.env.TS_SPARK_TEST === '1';

async function expireInEmulator(token) {
  // Move only the expiry of a legitimate invite into the past, without changing machine time.
  const endpoint = 'http://' + host + ':' + ports.firestore + '/v1/projects/' + projectId +
    '/databases/(default)/documents/sparkInvites/' + encodeURIComponent(token) + '?updateMask.fieldPaths=expiresAt';
  const response = await fetch(endpoint, { method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { expiresAt: { timestampValue: '2000-01-01T00:00:00Z' } } }),
  });
  assert.ok(response.ok, await response.text());
}

test('Spark rules isolate households and enforce targeted, timed, single-use membership grants', { skip: !enabled }, async (t) => {
  const { householdRequest } = await import('../web/spark-households.js');
  const { recordRequest } = await import('../web/spark-records.js');
  globalThis.location = new URL(origin + '/');
  t.after(() => { delete globalThis.location; });
  const [owner, guest, outsider] = await Promise.all(['owner', 'guest', 'other'].map(label => createClient(t, label)));
  const request = (c, path, body) => householdRequest(c.db, c.user, path, body);
  const accept = (c, invitation) => request(c, 'invites/accept', { token: invitation.token });
  const denied = (operation) => assert.rejects(operation, (e) => e.code === 'permission-denied');
  await Promise.all([verify(owner.user), verify(outsider.user)]);
  const { householdId } = await request(owner, 'households', {
    name: 'Fictional home', timezone: 'Europe/Stockholm', people: [{ id: 'kid', name: 'Robin', kind: 'child' }],
  });
  const prefix = 'households/' + householdId + '/';
  // Verify backend enforcement even when callers bypass the app's local invitation checks.
  function claim(c, invite, role) {
    const batch = writeBatch(c.db), uid = c.user.uid;
    batch.update(doc(c.db, 'sparkInvites', invite.token), { redeemedBy: uid, redeemedAt: serverTimestamp() });
    batch.set(doc(c.db, prefix + 'members/' + uid), {
      uid, email: c.user.email, role, name: '', joinedAt: serverTimestamp(), inviteId: invite.token,
    });
    batch.set(doc(c.db, 'users', uid, 'households', householdId), { role, name: 'Fictional home' });
    batch.set(doc(c.db, 'users', uid), { householdId }, { merge: true });
    return batch.commit();
  }
  await request(outsider, 'households', { name: 'Other home', timezone: 'UTC', people: [] });
  const event = (c) => doc(c.db, prefix + 'events/cup');
  await recordRequest(owner.db, owner.user, householdId, 'events', 'cup', {
    fields: { title: 'Autumn Cup', start: '2026-10-17T09:00', personIds: ['kid'] }, create: true,
    idempotencyKey: randomUUID(),
  });
  await denied(getDocFromServer(event(outsider)));
  await denied(getDocsFromServer(collection(outsider.db, prefix + 'events')));
  await denied(getDocsFromServer(collection(outsider.db, prefix + 'teamSymbols')));
  const invite = (role) => request(owner, prefix + 'invite', { email: guest.user.email, role });
  const expired = await invite('adult');
  assert.equal(new URL(expired.url).searchParams.get('invite'), expired.token);
  await expireInEmulator(expired.token);
  await verify(guest.user);
  await assert.rejects(accept(guest, expired));
  await denied(claim(guest, expired, 'adult'));
  await denied(getDocFromServer(event(guest)));

  const superseded = await invite('adult');
  const viewer = await invite('viewer');
  await assert.rejects(accept(guest, superseded));
  await assert.rejects(accept(outsider, viewer));
  await denied(claim(outsider, viewer, 'viewer'));
  await denied(claim(guest, viewer, 'adult'));
  await denied(getDocsFromServer(collection(guest.db, 'sparkInvites')));
  await accept(guest, viewer);
  assert.equal((await getDocFromServer(event(guest))).get('title'), 'Autumn Cup');
  await getDocsFromServer(collection(guest.db, prefix + 'teamSymbols'));
  await assert.rejects(accept(guest, viewer));
  await denied(updateDoc(doc(guest.db, prefix + 'members/' + guest.user.uid), { role: 'owner' }));
  await denied(setDoc(doc(outsider.db, prefix + 'members/' + outsider.user.uid), { role: 'adult' }));
  await denied(updateDoc(event(guest), { title: 'Viewer edit' }));
  await assert.rejects(request(guest, prefix + 'members', { uid: guest.user.uid, role: 'adult' }));
  await assert.rejects(request(guest, prefix + 'invite', { email: outsider.user.email, role: 'adult' }));

  await request(owner, prefix + 'members', { uid: guest.user.uid, role: 'adult' });
  await recordRequest(guest.db, guest.user, householdId, 'events', 'cup', {
    fields: { place: 'North Arena' }, base: { place: null }, idempotencyKey: randomUUID(),
  });
  assert.equal((await getDocFromServer(event(owner))).get('place'), 'North Arena');
  await request(owner, prefix + 'members', { uid: guest.user.uid, action: 'remove' });
  await denied(getDocFromServer(event(guest)));
  await assert.rejects(accept(guest, viewer));
  await denied(getDocFromServer(event(guest)));

  const unverified = await createClient(t, 'unverified');
  const pending = await request(owner, prefix + 'invite', { email: unverified.user.email, role: 'adult' });
  await assert.rejects(accept(unverified, pending));
  await denied(claim(unverified, pending, 'adult'));
  await denied(getDocFromServer(event(unverified)));
});
