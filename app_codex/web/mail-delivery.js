import { doc, getDocsFromServer, onSnapshot, runTransaction } from 'firebase/firestore';
import { openVault, sealVault } from '../shared/private-vault.js';
import { cleanFields, complete } from '../shared/records.js';
import { emailIdentity } from '../shared/mail-import.js';
const bytes = new TextEncoder();
const hex = (data) => Array.from(new Uint8Array(data), (n) => n.toString(16).padStart(2, '0')).join('');

export async function mailDeliveryKey(access) {
  const root = await crypto.subtle.importKey('raw', bytes.encode(access.key), 'HKDF', false, ['deriveBits']);
  const data = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: bytes.encode(access.householdId),
      info: bytes.encode('kinday-mail-delivery-v1'),
    },
    root,
    256,
  );
  return btoa(String.fromCharCode(...new Uint8Array(data)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export function mailDeliveries({ db, access, role, incoming, items, itemId }) {
  const deliveryKey = mailDeliveryKey(access);
  async function decode(snap) {
    const row = await openVault({
      key: await deliveryKey,
      householdId: access.householdId + '_' + snap.id,
      revision: 1,
      envelope: snap.data(),
    });
    if (!['events', 'todos'].includes(row.collection)) throw Error('Unsupported forwarded item.');
    const allowed =
      row.collection === 'events'
        ? ['title', 'kind', 'start', 'end', 'place', 'personIds']
        : ['title', 'due', 'personIds'];
    if (!row.fields || Object.keys(row.fields).some((field) => !allowed.includes(field)))
      throw Error('Unsupported forwarded field.');
    const fields = complete(row.collection, cleanFields(row.collection, row.fields, true));
    const id =
      'email-' +
      hex(
        await crypto.subtle.digest(
          'SHA-256',
          bytes.encode(emailIdentity({ collection: row.collection, fields })),
        ),
      );
    return { collection: row.collection, id, data: { ...fields, revision: 1, source: 'email' } };
  }
  async function receive(snap) {
    let row;
    try {
      row = await decode(snap);
    } catch {
      // A damaged or unrecognized mail submission must not prevent a family from opening its calendar.
      return null;
    }
    if (role === 'viewer') return row;
    const dest = doc(items, await itemId(row.collection, row.id));
    await runTransaction(db, async (tx) => {
      const [old, pending] = await Promise.all([tx.get(dest), tx.get(snap.ref)]);
      if (!pending.exists()) return;
      if (!old.exists()) {
        const envelope = await sealVault({
          key: access.key,
          householdId: access.householdId + '_' + dest.id,
          revision: 1,
          data: row,
        });
        tx.set(dest, { ...envelope, ownerOnly: false, revision: 1 });
      }
      tx.delete(snap.ref);
    });
    return row;
  }
  async function consume(snapshot) {
    const result = [];
    for (const snap of snapshot.docs) {
      const row = await receive(snap);
      if (row) result.push(row);
    }
    return result;
  }
  return {
    get: async () => consume(await getDocsFromServer(incoming)),
    watch: (fn, fail) =>
      onSnapshot(
        incoming,
        { includeMetadataChanges: true },
        (snapshot) => {
          if (!snapshot.metadata.fromCache) fn(snapshot);
        },
        fail,
      ),
    consume,
  };
}
