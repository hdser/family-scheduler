import { localDelete, localGet, localSet, removeLocalIf, updateLocal } from './local.js';

const localKey = 'private-family:on-device';
const trustedKey = 'private-family:trusted';
const encode = new TextEncoder();
const decode = new TextDecoder();
const freshKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
async function encrypt(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encode.encode(JSON.stringify(data)));
  return { iv, ciphertext };
}
async function decrypt(saved) {
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: saved.iv }, saved.key, saved.ciphertext);
  return JSON.parse(decode.decode(bytes));
}
export const hasDeviceFamily = async () => Boolean(await localGet(localKey));

// The primary device record survives sign-out. A synced family's optional icon library
// is also local, encrypted under a device key, and cleared on household exit.
export function logoStorageKey(s) {
  const scope = JSON.stringify([s.mode, s.user?.uid || '', s.household.id]);
  return s.localFamily ? localKey : (s.privateFamily ? 'private-family:logos:' : 'club-symbols:') + scope;
}
export async function readDeviceLogoPack(s) {
  const saved = await localGet(logoStorageKey(s));
  if (!s.privateFamily) return saved;
  if (s.localFamily && saved?.id !== s.household.id) throw Error('Open the family on this device again.');
  return saved?.logos ? decrypt({ key: saved.key, ...saved.logos }) : null;
}
export async function updateDeviceLogoPack(s, change, active = () => true) {
  const storageKey = logoStorageKey(s), household = s.household.id, local = s.localFamily;
  if (!s.privateFamily) return updateLocal(storageKey, change);
  for (let attempt = 0; attempt < 12; attempt++) {
    const saved = await localGet(storageKey);
    if (!active() || (local && saved?.id !== household)) throw Error('The active household changed.');
    const key = saved?.key || await freshKey();
    const pack = saved?.logos ? await decrypt({ key, ...saved.logos }) : null;
    const outcome = change(pack), logos = await encrypt(key, outcome.data);
    const revision = saved?.logoRevision || 0;
    const commit = await updateLocal(storageKey, current => {
      if (!active() || (local && current?.id !== household)) throw Error('The active household changed.');
      if ((current?.logoRevision || 0) !== revision) return { data: current, result: false };
      return { data: { ...current, key, logos, logoRevision: revision + 1,
        ...(local ? { revision: current.revision + 1 } : {}) }, result: true };
    });
    if (commit.result) return outcome;
  }
  throw Error('This device is updating its club library. Try again.');
}
// The optional trial log is encrypted on the device and never joins a household export.
export async function deviceTrialJournal(scope, uid, change, active) {
  const storageKey = 'trial-journal:' + JSON.stringify([scope,uid]);
  for (let attempt = 0; attempt < 8; attempt++) {
    const saved = await localGet(storageKey);
    const journal = saved ? await decrypt(saved) : {next:1,rows:[]};
    if (!active()) throw Error('Open the trial household again.');
    if (!change) return journal;
    const updated = change(journal);
    const key = saved?.key || await freshKey();
    const envelope = {key,revision:crypto.randomUUID(),...await encrypt(key,updated)};
    const commit = await updateLocal(storageKey, current => {
      if (!active()) throw Error('Open the trial household again.');
      if (current?.revision !== saved?.revision) {
        if (!current) throw Error('The journal was cleared. Open it again.');
        return {data:current,result:false};
      }
      return {data:envelope,result:true};
    },null,scope);
    if (commit.result) return updated;
  }
  throw Error('Another tab is saving the trial journal. Reopen it and try again.');
}

export async function deviceFamily(create = false, initialRows = []) {
  let saved = await localGet(localKey);
  if (create) {
    if (saved) throw Error('A family already lives on this device. Open it to edit or export its schedule.');
    const key = await freshKey();
    saved = { key, id: crypto.randomUUID(), revision: 0, ...await encrypt(key, initialRows) };
    await updateLocal(localKey, previous => {
      if (previous) throw Error('A family already lives on this device.');
      return { data: saved };
    });
  }
  if (!saved) throw Error('This device has no saved family.');
  const house = saved.id;
  const channel = new BroadcastChannel('teamsheet-device-family');
  let notify = () => {}, fail = () => {}, watching = false, changeNumber = 0;
  async function current() {
    const row = await localGet(localKey);
    if (!row || row.id !== house) throw Error('This family was removed from this device.');
    return row;
  }
  const getRows = async () => decrypt(await current());
  async function changed() {
    if (!watching) return;
    const sequence = ++changeNumber;
    try {
      const rows = await getRows();
      if (watching && sequence === changeNumber) notify(rows);
    } catch (error) { if (watching) fail(error); }
  }
  channel.onmessage = changed;
  async function writeBatch(changes) {
    for (let attempt = 0; attempt < 12; attempt++) {
      const prior = await current(), rows = await decrypt(prior);
      const byId = new Map(rows.map(row => [JSON.stringify([row.collection, row.id]), row]));
      for (const { collection, id, edit } of changes) {
        const key = JSON.stringify([collection, id]);
        const data = edit(byId.get(key)?.data ?? null);
        if (data === null) byId.delete(key);
        else byId.set(key, { collection, id, data });
      }
      const sealed = await encrypt(prior.key, [...byId.values()]);
      const committed = await updateLocal(localKey, latest => {
        if (!latest || latest.id !== house) throw Error('Open the family on this device again.');
        if (latest.revision !== prior.revision) return { data: latest, result: false };
        return { data: { ...latest, ...sealed, revision: latest.revision + 1 }, result: true };
      });
      if (committed.result) { channel.postMessage('changed'); await changed(); return; }
    }
    throw Error('This device is saving other changes. Try again.');
  }
  return {
    access: { householdId: house }, role: 'owner', uid: 'local', local: true, getRows, writeBatch,
    write(collection, id, edit) { return writeBatch([{ collection, id, edit }]); },
    watch(listener, error) {
      watching = true; notify = listener; fail = error;
      return () => { watching = false; channel.close(); };
    },
    version: async () => (await current()).revision,
    async destroy(expected) {
      const removed = await removeLocalIf(localKey, row => row?.id === house && (expected == null || row.revision === expected));
      if (!removed) throw Error('This family changed on another tab. The local schedule has been kept.');
      if (watching) channel.postMessage('changed');
    },
  };
}

export async function readTrustedFamily() {
  const saved = await localGet(trustedKey);
  return saved ? decrypt(saved) : null;
}
export async function saveTrustedFamily(data, active) {
  const saved = await localGet(trustedKey), key = saved?.key || await freshKey();
  const sealed = await encrypt(key, data);
  if (active()) await localSet(trustedKey, { key, ...sealed });
}
export const forgetTrustedFamily = () => localDelete(trustedKey);
