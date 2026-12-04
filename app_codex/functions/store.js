import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { possibleEvent } from '../shared/schedule.js';
import { applyRemoteReset, previewRemoteReset, validateResetBatch } from '../shared/schedule-reset.js';
import { applyScheduleRecords, scheduleChunkSize, validateScheduleRecords } from '../shared/schedule-persistence.js';
import {
  collections,
  id,
  label,
  email,
  zone,
  opaque,
  digest,
  nowISO,
  requireThat,
  cleanFields,
  complete,
  mergePatch,
  applyRecordEdit,
  Problem,
} from './domain.js';

if (!getApps().length) initializeApp();
export const db = getFirestore();
export const auth = getAuth();
export const family = (hid) => db.collection('households').doc(id(hid));
export const documents = async (collection) =>
  (await collection.get()).docs.map((doc) => ({ ...doc.data(), id: doc.id }));
export async function identity(req) {
  const match = /^Bearer (\S+)$/i.exec(req.get('Authorization') || '');
  requireThat(match, 401, 'Please sign in.');
  try {
    return await auth.verifyIdToken(match[1], true);
  } catch {
    throw new Problem(401, 'Please sign in again.');
  }
}
export async function membership(h, uid, owner = false, tx) {
  const ref = h.collection('members').doc(uid);
  const member = (tx ? await tx.get(ref) : await ref.get()).data();
  requireThat(
    member && (owner === true ? member.role === 'owner' : owner !== 'write' || member.role !== 'viewer'),
    403,
    owner === true ? 'Only the household owner can do this.' : 'You no longer have access to this household.',
  );
  return member;
}
export async function board(h, extra = false) {
  const names = extra ? [...collections, 'members', 'inbox'] : collections.filter(c => c !== 'teamSymbols');
  const [snapshot, ...data] = await Promise.all([h.get(), ...names.map((k) => documents(h.collection(k)))]);
  requireThat(snapshot.exists && !snapshot.get('deleting'), 404, 'Household unavailable.');
  return {
    household: { ...snapshot.data(), id: h.id },
    ...Object.fromEntries(names.map((k, i) => [k, data[i]])),
  };
}
export async function me(user) {
  const ref = db.collection('users').doc(user.uid);
  const memberships = await documents(ref.collection('households'));
  const selected = (await ref.get()).get('householdId');
  const active = memberships.find((x) => x.id === selected) || memberships[0];
  return {
    userId: user.uid,
    householdId: active?.id || null,
    role: active?.role || null,
    households: memberships,
  };
}
export async function createHousehold(user, body) {
  const h = family(opaque(15)),
    name = label(body.name),
    timezone = zone(body.timezone);
  const prefs = { reminders: true, workReminders: false };
  const profiles = body.people || [];
  requireThat(Array.isArray(profiles) && profiles.length <= 40, 400, 'Use up to 40 profiles.');
  const rows = profiles.map((p) => ({
    id: id(p.id || opaque(9)),
    ...complete(
      'people',
      cleanFields('people', {
        name: p.name,
        kind: p.kind || 'child',
        ...(p.color ? { color: p.color } : {}),
      }),
    ),
  }));
  requireThat(new Set(rows.map((r) => r.id)).size === rows.length, 400, 'Profile IDs must differ.');
  const userRef = db.collection('users').doc(user.uid);
  await db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    requireThat(!userSnap.get('deleting'), 409, 'Account deletion is in progress.');
    const memberships = await tx.get(userRef.collection('households').limit(20));
    requireThat(memberships.size < 20, 429, 'Household limit reached.');
    tx.create(h, { name, timezone, createdAt: nowISO() });
    tx.create(h.collection('members').doc(user.uid), {
      role: 'owner',
      email: user.email || '',
      name: user.name || '',
      createdAt: nowISO(),
    });
    tx.set(userRef, { householdId: h.id }, { merge: true });
    tx.set(userRef.collection('households').doc(h.id), { role: 'owner', name });
    tx.create(h.collection('preferences').doc(user.uid), prefs);
    for (const { id, ...p } of rows) tx.create(h.collection('people').doc(id), p);
  });
  return { householdId: h.id };
}
export function siteOrigin() {
  const raw = process.env.APP_ORIGIN || (process.env.FUNCTIONS_EMULATOR === 'true' ? 'http://localhost:15000' : null);
  requireThat(raw, 503, 'Configure APP_ORIGIN to generate share links.');
  return new URL(raw).origin;
}
export async function issueInvite(h, user, body) {
  const role = body.role ?? 'adult';
  requireThat(['adult', 'viewer'].includes(role), 400, 'Choose edit or view-only access.');
  const recipient = email(body.email),
    token = opaque(),
    expiresAt = Date.now() + 7 * 86400000;
  await db.runTransaction(async (tx) => {
    await membership(h, user.uid, true, tx);
    const [members, prior] = await Promise.all([
      tx.get(h.collection('members')),
      tx.get(db.collection('invites').where('email', '==', recipient)),
    ]);
    requireThat(
      !members.docs.some((m) => String(m.get('email') || '').toLowerCase() === recipient),
      409,
      'This person already has access. Manage their access in Family members.',
    );
    for (const previous of prior.docs)
      if (previous.get('householdId') === h.id) tx.delete(previous.ref);
    tx.create(db.collection('invites').doc(digest(token)), {
      householdId: h.id,
      email: recipient,
      role,
      issuer: user.uid,
      expiresAt,
    });
  });
  return { url: siteOrigin() + '/?invite=' + token, token, expiresAt };
}
export async function acceptInvite(user, token) {
  requireThat(user.email_verified, 403, 'Verify your email address before accepting this invitation.');
  const invited = db.collection('invites').doc(digest(label(token, 120)));
  return db.runTransaction(async (tx) => {
    const invite = (await tx.get(invited)).data();
    requireThat(
      invite && invite.expiresAt > Date.now() && invite.email === email(user.email),
      403,
      'This invitation is unavailable for this account.',
    );
    const h = family(invite.householdId),
      u = db.collection('users').doc(user.uid);
    await membership(h, invite.issuer, true, tx);
    const [existing, household, account] = await tx.getAll(h.collection('members').doc(user.uid), h, u);
    const matchingInvites = await tx.get(db.collection('invites').where('email', '==', invite.email));
    requireThat(
      !household.get('deleting') && !account.get('deleting'),
      409,
      'The household or account is being removed.',
    );
    const role = existing.get('role') || invite.role || 'adult';
    tx.set(existing.ref, {
      role,
      email: user.email,
      name: user.name || '',
      createdAt: existing.get('createdAt') || nowISO(),
    });
    tx.set(u, { householdId: h.id }, { merge: true });
    tx.set(u.collection('households').doc(h.id), { role, name: household.get('name') });
    for (const pending of matchingInvites.docs)
      if (pending.get('householdId') === h.id) tx.delete(pending.ref);
    return { householdId: h.id, role };
  });
}
export async function record(h, user, collection, key, body, remove) {
  requireThat(collections.includes(collection), 400, 'Unknown record type.');
  const ref = h.collection(collection).doc(id(key));
  const replay =
    body.idempotencyKey &&
    h.collection('mutationKeys').doc(digest(user.uid + '|' + label(body.idempotencyKey, 160)));
  return db.runTransaction(async (tx) => {
    await membership(h, user.uid, ['people', 'teamSymbols'].includes(collection) ? true : 'write', tx);
    if (replay && (await tx.get(replay)).exists) return { id: key, replayed: true };
    const snap = await tx.get(ref),
      current = snap.data() || {};
    if (body.revision != null)
      requireThat((current.revision || 0) === body.revision, 409, 'This record has changed.');
    if (remove) {
      if (body.base)
        mergePatch(current, Object.fromEntries(Object.keys(body.base).map((k) => [k, undefined])), body.base);
      requireThat(collection !== 'people' || snap.exists, 404, 'Profile not found.');
      if (collection === 'events' && current.source !== 'manual' && current.source)
        tx.set(
          ref,
          { hidden: true, hiddenAt: nowISO(), revision: (current.revision || 0) + 1 },
          { merge: true },
        );
      else tx.delete(ref);
    } else {
      const merged = applyRecordEdit(collection, current, body.fields, body.base);
      complete(collection, merged);
      tx.set(ref, {
        ...merged,
        ...(collection === 'events' && possibleEvent(current) ? { wasPossible: true } : {}),
        ...(!snap.exists ? { source: 'manual' } : {}),
        updatedAt: nowISO(),
        revision: (current.revision || 0) + 1,
      });
    }
    if (replay) tx.create(replay, { at: nowISO() });
    return { id: key, revision: (current.revision || 0) + 1 };
  });
}

export async function importSchedule(h, user, body) {
  const records = validateScheduleRecords(body.records, scheduleChunkSize);
  const targets = records.map(row => h.collection(row.collection).doc(row.id));
  return db.runTransaction(async tx => {
    await membership(h, user.uid, true, tx);
    const [home, account, ...saved] = await tx.getAll(h, db.collection('users').doc(user.uid), ...targets);
    requireThat(home.exists && !home.get('deleting') && !account.get('deleting'), 409, 'Deletion is in progress.');
    return applyScheduleRecords(records, (_row, i) => saved[i].data(), (_row, i, value, patch) => {
      if (patch) tx.update(targets[i], value);
      else tx.create(targets[i], value);
    });
  });
}
export async function resetSchedule(h, user, targets, preview) {
  if (preview) {
    await membership(h, user.uid, true);
    return previewRemoteReset(name => h.collection(name).get());
  }
  validateResetBatch(targets);
  return db.runTransaction(async tx => {
    await membership(h, user.uid, true, tx);
    const [home, account, ...snapshots] = await tx.getAll(h, db.collection('users').doc(user.uid),
      ...targets.map(target => h.collection(target.collection).doc(target.id)));
    requireThat(!home.get('deleting') && !account.get('deleting'), 409, 'Deletion is in progress.');
    return applyRemoteReset(targets, snapshots, ref => tx.delete(ref));
  });
}
export async function timetable(h, user, body) {
  const person = id(body.personId || body.person),
    kind = body.kind || 'school';
  requireThat(
    Array.isArray(body.rows) && body.rows.length > 0 && body.rows.length <= 150,
    400,
    'Choose 1–150 timetable rows.',
  );
  const rows = body.rows.map((r) => complete('timetable', cleanFields('timetable', { ...r, person, kind })));
  const replace = body.replaceWeekly === true;
  requireThat(
    !replace || rows.some((r) => !r.date && r.day),
    400,
    'A dated import cannot replace a weekly timetable.',
  );
  return db.runTransaction(async (tx) => {
    await membership(h, user.uid, 'write', tx);
    const docs = await tx.get(h.collection('timetable').where('person', '==', person));
    const dates = new Set(rows.filter((r) => r.date).map((r) => r.date));
    const obsolete = docs.docs.filter(
      (s) =>
        s.get('kind') === kind && (s.get('date') ? kind === 'work' && dates.has(s.get('date')) : replace),
    );
    requireThat(
      obsolete.length + rows.length <= 480,
      400,
      'This timetable is too large to replace in one operation.',
    );
    for (const s of obsolete) tx.delete(s.ref);
    for (const r of rows) {
      const key = (r.date || 'weekday-' + r.day) + '|' + r.start + '|' + r.label + '|' + r.end;
      tx.set(h.collection('timetable').doc('tt-' + digest(person + '|' + kind + '|' + key).slice(0, 32)), {
        ...r,
        updatedAt: nowISO(),
        source: 'manual',
      });
    }
    return { count: rows.length };
  });
}
