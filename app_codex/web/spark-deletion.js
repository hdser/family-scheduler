import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, limit,
  query, runTransaction, serverTimestamp, where, writeBatch,
} from 'firebase/firestore';
import { collections, Problem } from '../shared/records.js';

const pageSize = 100;
const homesFor = async (profile) => (await getDocsFromServer(collection(profile, 'households'))).docs;

async function eraseCollection(db, source) {
  while (true) {
    const page = await getDocsFromServer(query(source, limit(pageSize)));
    if (page.empty) return;
    const batch = writeBatch(db);
    for (const row of page.docs) batch.delete(row.ref);
    await batch.commit();
  }
}

async function eraseOffer(db, offer) {
  const { householdId, recipientKey } = offer.data();
  const slot = doc(db, 'households', householdId, 'inviteRecipients', recipientKey);
  const batch = writeBatch(db);
  batch.delete(offer.ref);
  batch.delete(slot);
  try {
    await batch.commit();
  } catch (error) {
    // A replacement may have claimed this address. Rules protect its slot.
    if (error.code !== 'permission-denied') throw error;
    if ((await getDocFromServer(offer.ref)).exists()) await deleteDoc(offer.ref);
  }
}

async function erasePersonalOffers(db, user) {
  const offers = collection(db, 'sparkInvites');
  const selectors = [['issuedBy', user.uid], ['redeemedBy', user.uid]];
  if (user.emailVerified && user.email) selectors.push(['email', user.email.toLowerCase()]);
  for (const [field, value] of selectors) {
    while (true) {
      const page = await getDocsFromServer(query(offers, where(field, '==', value), limit(pageSize)));
      if (page.empty) break;
      for (const row of page.docs) await eraseOffer(db, row);
    }
  }
}

async function eraseDepartures(db, parent, householdSide) {
  const source = collection(parent, householdSide ? 'departedMembers' : 'departedHomes');
  while (true) {
    const page = await getDocsFromServer(query(source, limit(pageSize)));
    if (page.empty) return;
    for (const row of page.docs) {
      const uid = householdSide ? row.id : parent.id;
      const home = householdSide ? parent : doc(db, 'households', row.id);
      await eraseCollection(db, collection(home, 'members', uid, 'recordReceipts'));
      await runTransaction(db, async tx => {
        // The departed member and the sole owner can finish this cleanup simultaneously.
        if (!(await tx.get(row.ref)).exists()) return;
        tx.delete(doc(home, 'departedMembers', uid));
        tx.delete(doc(db, 'users', uid, 'departedHomes', home.id));
      });
    }
  }
}

async function reserve(db, uid, profile, closure) {
  const phase = await runTransaction(db, async tx => {
    const existing = await tx.get(closure);
    if (existing.exists()) return existing.get('phase');
    tx.set(closure, { phase: 'checking', createdAt: serverTimestamp() });
    return 'checking';
  });
  if (phase !== 'checking') return phase;

  // The checking marker freezes joins, household creation and ownership transfers for this UID.
  // Read every membership before erasing anything, including households other than the selected one.
  const links = await homesFor(profile);
  let blocker;
  for (const link of links) {
    const home = await getDocFromServer(doc(db, 'households', link.id));
    const count = home.get('memberCount');
    if (!Number.isInteger(count) || count < 1) {
      blocker = 'This household needs its membership count updated before deletion. Try again after the update.';
      break;
    }
    if (home.get('ownerUid') === uid && count !== 1) {
      blocker = 'Transfer ownership of ' + home.get('name') + ' to another adult before deleting your account.';
      break;
    }
  }
  return runTransaction(db, async tx => {
    const current = await tx.get(closure);
    const currentPhase = current.get('phase');
    if (currentPhase && currentPhase !== 'checking') return currentPhase;
    if (blocker) {
      if (current.exists()) tx.delete(closure);
      return { blocker };
    }
    if (!current.exists()) throw new Problem(409, 'Household access changed. Open deletion again.');
    tx.update(closure, { phase: 'erasing' });
    return 'erasing';
  });
}

async function eraseSoleHome(db, uid, home, closure) {
  await eraseDepartures(db, home, true);
  for (const name of [...collections, 'inbox']) await eraseCollection(db, collection(home, name));
  await eraseCollection(db, query(collection(db, 'sparkInvites'), where('householdId', '==', home.id)));
  await eraseCollection(db, collection(home, 'inviteRecipients'));
  const batch = writeBatch(db);
  // Pin the retired ID. Former-member receipts may have a missing parent membership document.
  batch.set(home, { deletedAt: serverTimestamp() });
  batch.set(doc(closure, 'households', home.id), { deletedAt: serverTimestamp() });
  batch.delete(doc(home, 'members', uid));
  batch.delete(doc(db, 'users', uid, 'households', home.id));
  await batch.commit();
}

// Firebase Auth deletion is the caller's final step. Retain the completed marker so an unexpired
// ID token cannot recreate the account's data, and an interrupted Auth deletion can be retried.
export async function eraseAccountData(db, user, leave) {
  const uid = user.uid, profile = doc(db, 'users', uid), closure = doc(db, 'accountClosures', uid);
  const phase = await reserve(db, uid, profile, closure);
  if (phase.blocker) throw new Problem(409, phase.blocker);
  if (phase === 'complete') return { deleted: true };

  await eraseDepartures(db, profile, false);
  for (const link of await homesFor(profile)) {
    const home = doc(db, 'households', link.id);
    await eraseCollection(db, collection(home, 'members', uid, 'recordReceipts'));
    if (link.get('role') === 'owner') await eraseSoleHome(db, uid, home, closure);
    else await leave(home);
  }
  await erasePersonalOffers(db, user);
  const batch = writeBatch(db);
  batch.delete(profile);
  batch.delete(doc(db, 'deletionRequests', uid));
  batch.update(closure, { phase: 'complete' });
  await batch.commit();
  return { deleted: true };
}
