import {
  Timestamp, collection, doc, getDocFromServer, getDocsFromServer, increment, query, runTransaction,
  serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { id, label, Problem, requireThat, cleanFields, complete } from '../shared/records.js';
import { dayKey } from '../shared/schedule.js';
import { applyRemoteReset, previewRemoteReset, validateResetBatch } from '../shared/schedule-reset.js';
import { eraseAccountData } from './spark-deletion.js';
import { applyScheduleRecords, scheduleChunkSize, validateScheduleRecords } from '../shared/schedule-persistence.js';

const account = (db, uid) => doc(db, 'users', uid);
const membership = (house, uid) => doc(house, 'members', uid);
const index = (house, uid) => doc(house.firestore, 'users', uid, 'households', house.id);
const slot = (house, key) => doc(house, 'inviteRecipients', key);
const rows = (snapshot) => snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
const hex = (bytes) => Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
const recipientKey = async (email) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email)));
const normalize = (email) => (email || '').trim().toLowerCase();
const roleOK = (role) => ['adult', 'viewer'].includes(role);
const unavailable = 'This invitation is unavailable for this account. Ask the owner for a new link.';

function memberData(user, role) {
  return { uid: user.uid, email: normalize(user.email), name: user.displayName || '', role, joinedAt: serverTimestamp() };
}

function join(tx, house, user, name, role, inviteId) {
  const member = memberData(user, role);
  if (inviteId) member.inviteId = inviteId;
  tx.set(membership(house, user.uid), member);
  tx.set(index(house, user.uid), { name, role });
  tx.set(account(house.firestore, user.uid), { householdId: house.id }, { merge: true });
}

async function createHousehold(db, user, body) {
  const name = label(body.name), timezone = label(body.timezone, 80);
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); }
  catch { throw new Problem(400, 'Choose a valid time zone.'); }
  const profiles = body.people ?? [];
  requireThat(Array.isArray(profiles) && profiles.length <= 40, 400, 'Use up to 40 profiles.');
  const house = doc(collection(db, 'households')), batch = writeBatch(db);
  batch.set(house, { name, timezone, ownerUid: user.uid, ownerVersion: 1, memberCount: 1, createdAt: serverTimestamp() });
  join(batch, house, user, name, 'owner');
  const ids = new Set();
  for (const profile of profiles) {
    const ref = profile.id ? doc(house, 'people', id(profile.id)) : doc(collection(house, 'people'));
    requireThat(!ids.has(ref.id), 400, 'Profile IDs must differ.');
    ids.add(ref.id);
    const fields = cleanFields('people', {
      name: profile.name, kind: profile.kind || 'child', ...(profile.color ? { color: profile.color } : {}),
    });
    batch.set(ref, { ...complete('people', fields), source: 'manual', revision: 1, updatedAt: new Date().toISOString() });
  }
  await batch.commit();
  return { householdId: house.id };
}

async function invite(db, house, user, body) {
  const email = normalize(body.email), role = body.role ?? 'adult';
  requireThat(email.length < 255 && /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(email), 400, 'Enter a valid email address.');
  requireThat(roleOK(role), 400, 'Choose edit or view-only access.');
  const currentMembers = await getDocsFromServer(query(collection(house, 'members'), where('email', '==', email)));
  requireThat(currentMembers.empty, 409, 'This person already has access. Manage their access in Family members.');
  const key = await recipientKey(email), token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = Date.now() + 7 * 86400000;
  await runTransaction(db, async (tx) => {
    const [home, previous] = await Promise.all([tx.get(house), tx.get(slot(house, key))]);
    requireThat(home.data()?.ownerUid === user.uid, 403, 'Only the household owner can invite someone.');
    if (previous.exists()) tx.delete(doc(db, 'sparkInvites', previous.data().token));
    tx.set(doc(db, 'sparkInvites', token), {
      householdId: house.id, householdName: home.get('name'), issuedBy: user.uid,
      ownerVersion: home.get('ownerVersion'), email, role, recipientKey: key,
      createdAt: serverTimestamp(), expiresAt: Timestamp.fromMillis(expiresAt),
    });
    tx.set(slot(house, key), { token });
  });
  return { token, url: new URL('/?invite=' + token, globalThis.location?.origin || 'http://localhost').href, expiresAt };
}

async function accept(db, user, token) {
  requireThat(user.emailVerified, 403, 'Verify your email address before accepting this invitation.');
  requireThat(typeof token === 'string' && /^[a-f0-9]{64}$/.test(token), 403, unavailable);
  const ref = doc(db, 'sparkInvites', token);
  try {
    return await runTransaction(db, async (tx) => {
      const offer = (await tx.get(ref)).data();
      requireThat(offer && !offer.redeemedBy && offer.expiresAt.toMillis() > Date.now() && offer.email === normalize(user.email), 403, unavailable);
      const house = doc(db, 'households', offer.householdId);
      const existing = await tx.get(membership(house, user.uid));
      requireThat(!existing.exists(), 409, 'You already belong to this household.');
      tx.update(ref, { redeemedBy: user.uid, redeemedAt: serverTimestamp() });
      tx.update(house, { memberCount: increment(1), membershipUid: null });
      join(tx, house, user, offer.householdName, offer.role, token);
      return { householdId: house.id, role: offer.role };
    });
  } catch (e) {
    if (e.code === 'permission-denied') throw new Problem(403, unavailable);
    throw e;
  }
}

async function mutateMember(db, house, user, body, leaving, deletingAccount = false) {
  const target = leaving ? user.uid : id(body.uid || body.userId);
  const remove = leaving || body.action === 'remove';
  return runTransaction(db, async (tx) => {
    const [home, member] = await Promise.all([tx.get(house), tx.get(membership(house, target))]);
    requireThat(leaving || home.get('ownerUid') === user.uid, 403, 'Only the household owner can change access.');
    requireThat(member.exists(), 404, 'Caregiver unavailable.');
    if (remove) {
      requireThat(member.get('role') !== 'owner', 409, 'Transfer ownership to another adult before removing the owner.');
      // Revoke any pending invitation for the departing address in this same commit.
      const recipient = slot(house, await recipientKey(member.get('email')));
      const previous = await tx.get(recipient);
      const profile = leaving && !deletingAccount ? await tx.get(account(db, target)) : null;
      if (previous.exists()) {
        tx.delete(doc(db, 'sparkInvites', previous.get('token')));
        tx.delete(recipient);
      }
      requireThat(Number.isInteger(home.get('memberCount')), 409, 'This household needs its membership count updated before removing a member.');
      tx.update(house, { memberCount: increment(-1), membershipUid: leaving ? null : target });
      tx.delete(membership(house, target));
      tx.delete(index(house, target));
      // Firestore keeps edit receipts below a deleted membership. Either party can later
      // find that exact receipt collection when erasing their account or sole household.
      if (!deletingAccount) {
        tx.set(doc(account(db, target), 'departedHomes', house.id), { leftAt: serverTimestamp() });
        tx.set(doc(house, 'departedMembers', target), { leftAt: serverTimestamp() });
      }
      if (profile?.get('householdId') === house.id) tx.update(profile.ref, { householdId: null });
      return leaving ? { left: true } : { removed: true };
    }
    const role = body.role;
    requireThat(roleOK(role) || role === 'owner', 400, 'Choose an access role.');
    if (target === user.uid) {
      requireThat(role === 'owner', 409, 'Transfer ownership to another adult first.');
      return { role };
    }
    if (role === 'owner') {
      requireThat(member.get('role') === 'adult', 409, 'Give this caregiver adult access before transferring ownership.');
      tx.update(house, { ownerUid: target, ownerVersion: home.get('ownerVersion') + 1 });
      tx.update(membership(house, user.uid), { role: 'adult' });
      tx.update(index(house, user.uid), { role: 'adult' });
    }
    tx.update(membership(house, target), { role });
    tx.update(index(house, target), { role });
    return { role };
  });
}

// Recover a removed household or choose another still-valid membership on sign-in.
async function me(db, user) {
  const ref = account(db, user.uid);
  if ((await getDocFromServer(doc(db, 'accountClosures', user.uid))).exists())
    return { userId: user.uid, householdId: null, role: null, households: [], deleting: true };
  const [profile, links] = await Promise.all([getDocFromServer(ref), getDocsFromServer(collection(ref, 'households'))]);
  const households = rows(links), active = households.find((h) => h.id === profile.get('householdId')) || households[0];
  const householdId = active?.id || null;
  if (profile.exists() && (profile.get('householdId') || null) !== householdId) {
    await runTransaction(db, async (tx) => {
      const latest = await tx.get(ref);
      if (latest.get('householdId') === profile.get('householdId')) tx.update(ref, { householdId });
    });
  }
  return { userId: user.uid, householdId, role: active?.role || null, households };
}

async function settings(house) {
  const [home, members] = await Promise.all([getDocFromServer(house), getDocsFromServer(collection(house, 'members'))]);
  return {
    address: '', alias: null, verification: null, preferences: { reminders: false, workReminders: false },
    sources: [], feeds: [], widgets: [], members: rows(members),
    usage: { count: 0, limit: 0, month: dayKey(new Date(), home.get('timezone')).slice(0, 7) },
  };
}

async function importSchedule(db, house, user, rows) {
  const records = validateScheduleRecords(rows, scheduleChunkSize);
  const targets = records.map(row => doc(house, row.collection, row.id));
  return runTransaction(db, async tx => {
    const [home, closing] = await Promise.all([tx.get(house), tx.get(doc(db, 'accountClosures', user.uid))]);
    requireThat(home.get('ownerUid') === user.uid && !closing.exists(), 403, 'Only the household owner can import a schedule.');
    const saved = await Promise.all(targets.map(ref => tx.get(ref)));
    return applyScheduleRecords(records, (_row, i) => saved[i].data(), (_row, i, value, patch) => {
      if (patch) tx.update(targets[i], value);
      else tx.set(targets[i], value);
    });
  });
}

export async function householdRequest(db, user, path, body = {}, method = 'POST') {
  if (method === 'POST' && path === 'households') return createHousehold(db, user, body);
  if (method === 'POST' && path === 'invites/accept') return accept(db, user, body.token);
  if (method === 'POST' && path === 'delete-account')
    return eraseAccountData(db, user, house => mutateMember(db, house, user, {}, true, true));
  if (method === 'POST' && path === 'deletion-request') {
    await setDoc(doc(db, 'deletionRequests', user.uid), { requestedAt: serverTimestamp() });
    return { requested: true };
  }
  if (method === 'GET' && path === 'me') return me(db, user);
  const [kind, hid, action, extra] = path.split('/');
  if (kind !== 'households' || !hid || !action || extra !== undefined) return;
  const house = doc(db, 'households', id(decodeURIComponent(hid)));
  if (action === 'schedule-reset' && (method === 'GET' || method === 'POST')) {
    if (method === 'GET') {
      requireThat((await getDocFromServer(house)).get('ownerUid') === user.uid, 403, 'Only the household owner can reset the schedule.');
      return previewRemoteReset(name => getDocsFromServer(collection(house, name)));
    }
    validateResetBatch(body.targets);
    return runTransaction(db, async tx => {
      const [home, closing] = await Promise.all([tx.get(house), tx.get(doc(db, 'accountClosures', user.uid))]);
      requireThat(home.get('ownerUid') === user.uid && !closing.exists(), 403, 'Only the household owner can reset the schedule.');
      const snapshots = await Promise.all(body.targets.map(item => tx.get(doc(house, item.collection, item.id))));
      return applyRemoteReset(body.targets, snapshots, ref => tx.delete(ref));
    });
  }
  if (method === 'GET' && action === 'settings') return settings(house);
  if (method !== 'POST') return;
  if (action === 'schedule-import') return importSchedule(db, house, user, body.records);
  if (action === 'invite') return invite(db, house, user, body);
  if (action === 'members' || action === 'leave') return mutateMember(db, house, user, body, action === 'leave');
  if (action === 'select') {
    await setDoc(account(db, user.uid), { householdId: house.id }, { merge: true });
    return { householdId: house.id };
  }
}
