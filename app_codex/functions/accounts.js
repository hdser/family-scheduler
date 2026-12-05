import { aiModels } from '../shared/ai-extract.js';
import { hostedProviders } from './ai-config.js';
import { getStorage } from 'firebase-admin/storage';
import { db, auth, documents, membership, family, board } from './store.js';
import { nowISO, id, label, email, digest, requireThat, forwardingDomain } from './domain.js';
import { dayKey } from '../shared/schedule.js';

export async function settings(h, user) {
  const uid = user.uid,
    home = await h.get(),
    month = dayKey(new Date(), home.get('timezone')).slice(0, 7);
  const [a, p, v, sources, feeds, widgets, members, meter] = await Promise.all([
    h.collection('privateAliases').doc(uid).get(),
    h.collection('preferences').doc(uid).get(),
    h.collection('verification').doc(uid).get(),
    documents(h.collection('sources')),
    documents(h.collection('feeds').where('uid', '==', uid)),
    documents(h.collection('widgets').where('uid', '==', uid)),
    documents(h.collection('members')),
    h.collection('usage').doc(month).get(),
  ]);
  return {
    aiProviders: hostedProviders(),
    aiModels: Object.fromEntries(hostedProviders().map(p => [p, process.env[p.toUpperCase() + '_MODEL'] || aiModels[p]])),
    forwardingAvailable: Boolean(forwardingDomain()),
    address: a.get('address') || '',
    alias: a.data() || null,
    preferences: p.data() || { reminders: true, workReminders: false },
    verification: v.get('expiresAt') > Date.now() ? v.data() : null,
    sources,
    feeds,
    widgets,
    members,
    usage: { count: meter.get('count') || 0, limit: 40, month },
  };
}
export async function preferences(h, user, body) {
  const data = {};
  for (const name of ['reminders', 'workReminders', 'privateNotifications'])
    if (typeof body[name] === 'boolean') data[name] = body[name];
  if (body.quietStart !== undefined || body.quietEnd !== undefined) {
    const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
    requireThat(
      (!body.quietStart && !body.quietEnd) || (clock.test(body.quietStart) && clock.test(body.quietEnd)),
      400,
      'Choose a valid start and end for quiet hours.',
    );
    data.quietStart = body.quietStart || null;
    data.quietEnd = body.quietEnd || null;
  }
  if (body.workPersonId !== undefined) data.workPersonId = body.workPersonId ? id(body.workPersonId) : null;
  if (body.personIds !== undefined) {
    requireThat(
      Array.isArray(body.personIds) && body.personIds.length <= 40,
      400,
      'Invalid reminder profiles.',
    );
    data.personIds = body.personIds.map(id);
  }
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, false, tx);
    tx.set(h.collection('preferences').doc(user.uid), data, { merge: true });
  });
  return { preferences: (await h.collection('preferences').doc(user.uid).get()).data() };
}
export async function source(h, user, body) {
  const address = email(body.email),
    ref = h.collection('sources').doc(digest(address));
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, true, tx);
    if (body.trusted === true) tx.set(ref, { email: address, trusted: true, updatedAt: nowISO() });
    else tx.delete(ref);
  });
  return { email: address, trusted: body.trusted === true };
}
export async function memberAction(h, user, body) {
  const target = id(body.uid || body.userId),
    ref = h.collection('members').doc(target),
    userRef = db.collection('users').doc(target).collection('households').doc(h.id);
  if (body.action === 'remove') {
    await db.runTransaction(async (tx) => {
      await membership(h, user.uid, true, tx);
      const snap = await tx.get(ref);
      requireThat(
        snap.exists && snap.get('role') !== 'owner',
        409,
        'Transfer ownership before removing an owner.',
      );
      await removeCredentials(tx, h, target);
      tx.delete(ref);
      tx.delete(userRef);
    });
    return { removed: true };
  }
  requireThat(['adult', 'viewer', 'owner'].includes(body.role), 400, 'Choose an access role.');
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, true, tx);
    const [person, account, house] = await tx.getAll(ref, db.collection('users').doc(target), h);
    requireThat(
      !account.get('deleting') && !house.get('deleting'),
      409,
      'Account or household deletion is in progress.',
    );
    requireThat(person.exists, 404, 'Caregiver unavailable.');
    requireThat(
      target !== user.uid || body.role === 'owner',
      409,
      'Choose another caregiver to take ownership first.',
    );
    if (body.role === 'owner' && target !== user.uid) {
      requireThat(
        person.get('role') !== 'viewer',
        409,
        'Give this caregiver adult access before transferring ownership.',
      );
      tx.update(h.collection('members').doc(user.uid), { role: 'adult' });
      tx.update(db.collection('users').doc(user.uid).collection('households').doc(h.id), { role: 'adult' });
    }
    tx.update(ref, { role: body.role });
    tx.update(userRef, { role: body.role });
  });
  return { role: body.role };
}
async function removeCredentials(tx, h, uid) {
  const alias = h.collection('privateAliases').doc(uid),
    a = await tx.get(alias);
  const tableNames = ['feeds', 'widgets'];
  const snapshots = await Promise.all(tableNames.map((c) => tx.get(h.collection(c).where('uid', '==', uid))));
  const devices = await tx.get(db.collection('pushDevices').where('uid', '==', uid));
  const invites = await tx.get(db.collection('invites').where('issuer', '==', uid));
  const pairs = await tx.get(db.collection('pairCodes').where('uid', '==', uid));
  const account = db.collection('users').doc(uid),
    current = await tx.get(account);
  if (current.get('householdId') === h.id) {
    const links = await tx.get(account.collection('households').limit(2));
    tx.set(account, { householdId: links.docs.find((d) => d.id !== h.id)?.id || null }, { merge: true });
  }
  if (a.exists) tx.delete(db.collection('aliases').doc(digest(a.get('address'))));
  snapshots.forEach((s, i) =>
    s.docs.forEach((r) => {
      tx.delete(r.ref);
      tx.delete(db.collection(i ? 'widgetKeys' : 'feedKeys').doc(r.id));
    }),
  );
  for (const r of devices.docs) if (r.get('householdId') === h.id) tx.delete(r.ref);
  for (const record of pairs.docs) if (record.get('householdId') === h.id) tx.delete(record.ref);
  for (const r of invites.docs) if (r.get('householdId') === h.id) tx.delete(r.ref);
  tx.delete(h.collection('verification').doc(uid));
  tx.delete(alias);
  tx.delete(h.collection('preferences').doc(uid));
}
export async function exportData(h, user) {
  await membership(h, user.uid, true);
  const data = await board(h, true);
  return { version: 1, exportedAt: nowISO(), ...data };
}
export async function deleteAccount(user) {
  requireThat(Date.now() / 1000 - user.auth_time < 600, 403, 'Sign in again before deleting your account.');
  const u = db.collection('users').doc(user.uid);
  // A transfer is an explicit action. Reserve all sole-owner households together before deleting anything.
  await db.runTransaction(async (tx) => {
    const account = await tx.get(u);
    if (account.get('deleting')) return;
    const links = await tx.get(u.collection('households'));
    const owned = [];
    for (const entry of links.docs) {
      const h = family(entry.id),
        member = await tx.get(h.collection('members').doc(user.uid));
      if (member.get('role') !== 'owner') continue;
      const roster = await tx.get(h.collection('members').limit(2));
      requireThat(
        roster.size === 1,
        409,
        'Transfer ownership of each shared household before deleting your account.',
      );
      owned.push(h);
    }
    for (const h of owned) tx.set(h, { deleting: user.uid }, { merge: true });
    tx.set(u, { deleting: true }, { merge: true });
  });
  for (const entry of await documents(u.collection('households'))) {
    const h = family(entry.id);
    const erase = await db.runTransaction(async (tx) => {
      const [house, member] = await tx.getAll(h, h.collection('members').doc(user.uid));
      if (!house.exists) {
        tx.delete(u.collection('households').doc(h.id));
        return false;
      }
      if (member.exists) {
        await removeCredentials(tx, h, user.uid);
        tx.delete(member.ref);
      }
      if (house.get('deleting') === user.uid) return true;
      tx.delete(u.collection('households').doc(h.id));
      return false;
    });
    if (erase) {
      await getStorage()
        .bucket()
        .deleteFiles({ prefix: 'incoming/' + h.id + '/' });
      await db.recursiveDelete(h);
      await u.collection('households').doc(h.id).delete();
    }
  }
  await db.recursiveDelete(u);
  await auth.deleteUser(user.uid);
  return { deleted: true };
}

export async function leave(h, user) {
  await db.runTransaction(async (tx) => {
    const m = await membership(h, user.uid, false, tx);
    requireThat(
      m.role !== 'owner',
      409,
      'Transfer ownership to another adult before leaving, or delete your account if you are the only member.',
    );
    await removeCredentials(tx, h, user.uid);
    tx.delete(h.collection('members').doc(user.uid));
    tx.delete(db.collection('users').doc(user.uid).collection('households').doc(h.id));
  });
  return { left: true };
}
