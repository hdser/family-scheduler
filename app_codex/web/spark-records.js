import { doc, getDocFromServer, runTransaction, serverTimestamp } from 'firebase/firestore';
import { applyRecordEdit, collections, complete, id, mergePatch, Problem, requireThat } from '../shared/records.js';
import { possibleEvent } from '../shared/schedule.js';
import { editBase } from './edits.js';

export async function recordRequest(db, user, householdId, collection, recordId, body = {}, method = 'POST') {
  requireThat(user?.uid, 401, 'Sign in to edit the household.');
  requireThat(collections.includes(collection), 400, 'Unknown record type.');
  requireThat(['POST', 'PATCH', 'PUT', 'DELETE'].includes(method), 405, 'Unsupported record action.');
  const household = doc(db, 'households', id(householdId));
  const member = doc(household, 'members', user.uid);
  const target = doc(household, collection, id(recordId));
  const receipt = body.idempotencyKey && doc(member, 'recordReceipts', id(body.idempotencyKey));
  const remove = method === 'DELETE';

  let observedRevision;
  const commit = () => runTransaction(db, async tx => {
    const role = (await tx.get(member)).data()?.role;
    requireThat(role === 'owner' || (role === 'adult' && !['people','teamSymbols'].includes(collection)), 403,
      collection === 'people' ? 'Only the household owner can manage family profiles.' : 'Editing requires an adult household member.');
    if (receipt) {
      const prior = (await tx.get(receipt)).data();
      if (prior) {
        requireThat(prior.collection === collection && prior.recordId === recordId && prior.remove === remove,
          409, 'This change identifier was already used.');
        return { id: recordId, revision: prior.revision, replayed: true };
      }
    }

    const snap = await tx.get(target);
    const current = snap.data() || {};
    observedRevision = current.revision ?? null;
    const revision = (observedRevision || 0) + 1;
    try {
      if (body.revision != null)
        requireThat(revision - 1 === body.revision, 409, 'This record has changed.');
      if (remove) {
        requireThat(snap.exists(), 404, 'This item has already been removed.');
        if (body.base)
          mergePatch(current, Object.fromEntries(Object.keys(body.base).map(key => [key, undefined])), body.base);
        requireThat(current.source === 'manual', 403, 'Only manually added items can be removed here.');
        tx.delete(target);
      } else {
        requireThat(!(body.create === true && snap.exists()), 409, 'Another change already created this item.');
        requireThat(!(body.create === false && !snap.exists()), 409, 'Another caregiver removed this item.');
        requireThat(body.fields && typeof body.fields === 'object' && !Array.isArray(body.fields), 400, 'Invalid record fields.');
        const merged = complete(collection, applyRecordEdit(collection, current, body.fields, body.base));
        tx.set(target, {
          ...merged,
          ...(collection === 'events' && possibleEvent(current) ? { wasPossible: true } : {}),
          source: current.source || 'manual',
          updatedAt: new Date().toISOString(),
          revision,
        });
      }
    } catch (error) {
      if (error instanceof Problem && error.status === 409)
        error.data = { current: error.current || editBase(current, body.fields || body.base || {}) };
      throw error;
    }
    if (receipt)
      tx.set(receipt, { collection, recordId, revision, remove, at: serverTimestamp() });
    return { id: recordId, revision };
  });
  // During a race Firestore may evaluate the revision rule against the winning
  // write before reporting a transaction precondition failure to the SDK.
  // Re-read with the same user's access and retry only if that state changed.
  for (let attempt = 1; ; attempt++) {
    observedRevision = undefined;
    try {
      return await commit();
    } catch (error) {
      if (error.code !== 'permission-denied' || observedRevision === undefined || attempt >= 5) throw error;
      const latestRevision = (await getDocFromServer(target)).data()?.revision ?? null;
      if (latestRevision === observedRevision && !(receipt && (await getDocFromServer(receipt)).exists()))
        throw error;
    }
  }
}
