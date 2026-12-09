import { mailDeliveries, mailDeliveryKey } from './mail-delivery.js';
import { getApps, initializeApp } from 'firebase/app';
import { connectAuthEmulator, deleteUser, getAuth, signInAnonymously } from 'firebase/auth';
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore,
  Timestamp, onSnapshot, runTransaction, writeBatch as firestoreBatch } from 'firebase/firestore';
import { createVaultKey, openVault, sealVault } from '../shared/private-vault.js';
import { resetDigest, validateResetBatch } from '../shared/schedule-reset.js';

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const opaque = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const ownerData = new Set(['household', 'people', 'teamSymbols']);
const encoder = new TextEncoder();
const knownGrants = ['owner', 'adult', 'viewer'];
const noAccess = () => Object.assign(Error('This private family link has been disconnected. Ask the owner for a new link.'), {status:403});
const grantContext = (access, capability) => ({key:access.key, householdId:access.householdId + '_' + capability, revision:0});
async function newGrant(access, capability, role) {
  return {role, proof:await sealVault({...grantContext(access,capability),data:role})};
}

async function initializeClient(config, name, options) {
  const instance = 'team-sheet-private:' + name;
  const existing = getApps().find(app => app.name === instance);
  const app = existing || initializeApp(config, instance);
  const auth = getAuth(app), db = getFirestore(app);
  if (!existing && options.emulatorHost) {
    connectAuthEmulator(auth, 'http://' + options.emulatorHost + ':' + (options.authPort || 19089), { disableWarnings:true });
    connectFirestoreEmulator(db, options.emulatorHost, options.firestorePort || 18089);
  }
  await auth.authStateReady();
  const user = auth.currentUser || (await signInAnonymously(auth)).user;
  if (!user.isAnonymous) throw Error('A private family requires an anonymous device session.');
  return { db, user };
}

// Logical IDs from imports can contain names. Derive a separate indexing key so only
// the encrypted payload and its authorized readers know those IDs and their links.
async function indexKey(access) {
  const root = await crypto.subtle.importKey('raw', encoder.encode(access.key), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF', hash:'SHA-256', salt:encoder.encode(access.householdId),
    info:encoder.encode('team-sheet-record-index-v1')}, root, {name:'HMAC', hash:'SHA-256', length:256}, false, ['sign']);
}

async function makeSession(db, user, access, role, deleting, retireDevice) {
  const uid = user.uid;
  const { householdId, key, capability } = access;
  const home = doc(db, 'privateVaults', householdId);
  const items = collection(home, 'items');
  const index = await indexKey(access);
  async function itemId(group, id) {
    if (typeof group !== 'string' || !group || typeof id !== 'string' || !id) throw Error('Invalid item reference.');
    const digest = await crypto.subtle.sign('HMAC', index, encoder.encode(JSON.stringify([group, id])));
    return (ownerData.has(group) ? 'o_' : 'e_') + hex(new Uint8Array(digest));
  }
  async function unpack(snap) {
    const {v, iv, ciphertext, revision, ownerOnly} = snap.data();
    const row = await openVault({ key, householdId:householdId + '_' + snap.id, revision, envelope:{v, iv, ciphertext} });
    if (row === null || typeof row !== 'object' || !(Object.hasOwn(row,'data')) ||
        ownerData.has(row.collection) !== ownerOnly || await itemId(row.collection, row.id) !== snap.id)
      throw Error('An encrypted item could not be verified.');
    return row;
  }
  const mail = mailDeliveries({db, access, role, incoming:collection(home,'mailEvents'), items, itemId});
  async function rows(snapshot, delivered) {
    const saved = await Promise.all(snapshot.docs.map(unpack));
    const seen = new Set(saved.map(row => row.collection + '/' + row.id));
    return [...saved.filter(row => row.data !== null), ...delivered.filter(row => !seen.has(row.collection + '/' + row.id))];
  }
  const getRows = async () => {
    const delivered = deleting ? [] : await mail.get();
    return rows(await getDocsFromServer(items), role === 'viewer' ? delivered : []);
  };
  function watch(onRows, onError) {
    let active = true, serial = 0, mailSerial = 0, base, delivered;
    let stopItems = () => {}, stopGrant = () => {}, stopMail = () => {};
    async function publish() {
      if (!base || !delivered || !active) return;
      const current = ++serial;
      try {
        const result = await rows(base, delivered);
        if (active && current === serial) onRows(result);
      } catch (error) { if (current === serial) fail(error); }
    }
    function stop() {
      active = false;
      stopItems();
      stopGrant();
      stopMail();
    }
    function fail(error) {
      if (!active) return;
      stop();
      onError(error);
    }
    stopGrant = onSnapshot(doc(home, 'grants', capability), { includeMetadataChanges:true }, snapshot => {
      if (!snapshot.metadata.fromCache && !snapshot.exists()) fail(noAccess());
    }, fail);
    stopMail = mail.watch(async snapshot => {
      const current = ++mailSerial;
      try {
        const next = await mail.consume(snapshot);
        if (active && current === mailSerial) { delivered = role === 'viewer' ? next : []; void publish(); }
      } catch (error) { if (current === mailSerial) fail(error); }
    }, fail);
    stopItems = onSnapshot(items, { includeMetadataChanges:true }, snapshot => {
      if (!snapshot.metadata.fromCache) { base = snapshot; void publish(); }
    }, fail);
    return stop;
  }

  async function writeBatch(changes) {
    if (role === 'viewer') throw Error('This link is read-only.');
    if (!Array.isArray(changes) || changes.length > 450) throw Error('Save at most 450 changes at once.');
    if (!changes.length) return [];
    const targets = await Promise.all(changes.map(async change => {
      if (typeof change.edit !== 'function') throw Error('An item change is missing.');
      if (role !== 'owner' && ownerData.has(change.collection)) throw Error('Only the owner can change family settings and profiles.');
      return doc(items, await itemId(change.collection, change.id));
    }));
    if (new Set(targets.map(target => target.id)).size !== changes.length) throw Error('Combine edits to the same item before saving.');
    let observed;
    const commit = () => runTransaction(db, async tx => {
      const current = await Promise.all(targets.map(target => tx.get(target)));
      observed = current.map(snap => snap.data()?.revision ?? 0);
      const writes = await Promise.all(current.map(async (snap, i) => {
        const old = snap.exists() ? await unpack(snap) : null;
        const {collection, id, edit} = changes[i];
        const data = edit(old?.data ?? null);
        if (data === undefined || data?.then) throw Error('Return the updated item or null to delete it.');
        const revision = (snap.data()?.revision || 0) + 1;
        const envelope = await sealVault({ key, householdId:householdId + '_' + snap.id, revision, data:{collection,id,data} });
        return { record:{...envelope,revision,ownerOnly:ownerData.has(collection)}, data };
      }));
      if (writes.reduce((size, item) => size + item.record.ciphertext.length, 0) > 8 * 1024 * 1024)
        throw Error('These changes exceed the transaction size limit. Import smaller groups of items.');
      writes.forEach((value,i) => tx.set(targets[i], value.record));
      return writes.map(item => item.data);
    });
    // Rules can reject the stale revision before the SDK reports a write conflict.
    // Retry only when an authorized server read confirms a competing change.
    for (let attempt = 1; ; attempt++) {
      observed = null;
      try { return await commit(); }
      catch (error) {
        if (error.code !== 'permission-denied' || !observed || attempt >= 5) throw error;
        const latest = await Promise.all(targets.map(target => getDocFromServer(target)));
        if (latest.every((snap,i) => (snap.data()?.revision ?? 0) === observed[i])) throw error;
      }
    }
  }
  async function resetScheduleBatch(targets) {
    if (role !== 'owner') throw Error('Only the household owner can reset the schedule.');
    validateResetBatch(targets);
    const refs = await Promise.all(targets.map(async row => doc(items, await itemId(row.collection, row.id))));
    return runTransaction(db, async tx => {
      const current = await Promise.all(refs.map(ref => tx.get(ref)));
      const rows = await Promise.all(current.map(snap => snap.exists() ? unpack(snap) : null));
      let changed = 0;
      for (const [i, row] of rows.entries()) {
        if (!row?.data) continue;
        if (await resetDigest(row.data) === targets[i].token) tx.delete(refs[i]);
        else changed++;
      }
      return { changed };
    });
  }
  async function invite(type, expectedAddress) {
    if (role !== 'owner' || !['viewer','adult','mail'].includes(type)) throw Error('Only the owner can share an edit or view link.');
    const pointer = doc(home, 'links', type);
    const cap = await runTransaction(db, async tx => {
      if (expectedAddress) {
        const settings = await tx.get(doc(items, await itemId('household','settings')));
        if (!settings.exists() || (await unpack(settings)).data.gmailAddress !== expectedAddress) throw Error('Reconnect the family address before enabling automatic sync.');
      }
      const current = await tx.get(pointer);
      if (current.exists()) return current.get('capability');
      const value = opaque();
      tx.set(doc(home, 'grants', value), await newGrant(access,value,type));
      tx.set(pointer, {capability:value});
      return value;
    });
    return {householdId,key,capability:cap};
  }
  async function disconnectMail() {
    if (role !== 'owner') throw Error('Only the household owner can disconnect Gmail.');
    const settings = doc(items, await itemId('household','settings')), pointer = doc(home,'links','mail');
    await runTransaction(db, async tx => {
      const [old, link] = await Promise.all([tx.get(settings), tx.get(pointer)]);
      const row = await unpack(old);
      delete row.data.gmailAddress;
      delete row.data.gmailSources;
      const revision = old.get('revision') + 1;
      const envelope = await sealVault({key, householdId:householdId + '_' + settings.id, revision, data:row});
      tx.set(settings,{...envelope,revision,ownerOnly:true});
      tx.delete(doc(home,'mailSetup','current'));
      if (link.exists()) {
        tx.delete(doc(home,'grants',link.get('capability')));
        tx.delete(pointer);
      }
    });
  }
  async function revokeRole(type, expected) {
    if (role !== 'owner' || !['viewer','adult','mail'].includes(type)) throw Error('Only the owner can disconnect shared links.');
    const pointer = doc(home, 'links', type);
    await runTransaction(db, async tx => {
      const cap = (await tx.get(pointer)).get('capability');
      if (expected && cap !== expected) return;
      if (type === 'mail') tx.delete(doc(home,'mailSetup','current'));
      if (!cap) return;
      tx.delete(doc(home, 'grants', cap));
      tx.delete(pointer);
    });
  }
  async function revoke(cap) {
    if (role !== 'owner' || !/^[a-f0-9]{32}$/u.test(cap)) throw Error('Choose a valid shared link.');
    const type = (await getDocFromServer(doc(home, 'grants', cap))).get('role');
    if (type) await revokeRole(type, cap);
  }
  let destroyed = false;
  async function destroy() {
    if (role !== 'owner') throw Error('Only the owner can delete the family.');
    if (destroyed) { await retireDevice(); return; }
    await runTransaction(db, async tx => {
      const current = await tx.get(home);
      if (current.get('state') !== 'deleting' || current.get('ownerUid') !== uid)
        tx.update(home, {state:'deleting',ownerUid:uid});
    });
    const ownerDevice = doc(home, 'devices', uid), ownerGrant = doc(home, 'grants', capability);
    for (const group of ['items','mailEvents','mailSetup','links','devices','grants']) {
      const snapshot = await getDocsFromServer(collection(home,group));
      const others = snapshot.docs.filter(d => d.ref.path !== ownerDevice.path && d.ref.path !== ownerGrant.path);
      for (let i = 0; i < others.length; i += 100) {
        const batch = firestoreBatch(db);
        for (const item of others.slice(i, i + 100)) batch.delete(item.ref);
        await batch.commit();
      }
    }
    const batch = firestoreBatch(db);
    for (const ref of [ownerDevice, ownerGrant, home]) batch.delete(ref);
    await batch.commit();
    destroyed = true;
    await retireDevice();
  }
  return { access:{householdId,key,capability}, role, deleting, getRows, watch, writeBatch, resetScheduleBatch, invite, revoke, revokeRole, destroy, retireDevice,
    async mailStatus() {
      const pointer = await getDocFromServer(doc(home, 'links', 'mail'));
      return pointer.get('lastRun')?.toDate().toISOString() || '';
    },
    async mailPairExpiry() {
      const pair = await getDocFromServer(doc(home, 'mailSetup', 'current'));
      return pair.get('expires')?.toMillis() || 0;
    },
    disconnectMail,
    async prepareMailPair(config) {
      if (role !== 'owner' || config.householdId !== householdId) throw Error('Open the family as its owner.');
      const pairKey = createVaultKey();
      const {iv,ciphertext} = await sealVault({key:pairKey, householdId, revision:0, data:config});
      await runTransaction(db, async tx => {
        const grant = await tx.get(doc(home,'links','mail'));
        if (grant.get('capability') !== config.capability) throw Error('Sync was turned off. Start setup again.');
        tx.set(doc(home,'mailSetup','current'), {iv,ciphertext,expires:Timestamp.fromMillis(Date.now() + 600000)});
      });
      return pairKey;
    },
    async mailSetup(expectedAddress) {
      const writer = await invite('mail', expectedAddress);
      return {householdId, capability:writer.capability, deliveryKey:await mailDeliveryKey(access)};
    },
    write:async (collection,id,edit) => (await writeBatch([{collection,id,edit}]))[0] };
}

export async function privateCloud(firebaseConfig, options = {}) {
  const householdId = options.householdId ?? opaque();
  if (typeof householdId !== 'string' || !/^[a-f0-9]{32}$/u.test(householdId)) throw noAccess();
  const { db, user } = await initializeClient(firebaseConfig, (options.name || 'device') + ':' + householdId, options);
  const uid = user.uid;
  const home = doc(db,'privateVaults',householdId);
  let retired = false;
  async function retireDevice() {
    if (retired) return;
    const ref = doc(home,'devices',uid);
    await runTransaction(db, async tx => {
      const device = await tx.get(ref);
      if (!device.exists()) return;
      if (device.get('role') === 'owner') {
        const state = await tx.get(home);
        if (state.get('state') === 'active' && state.get('ownerUid') === uid) tx.update(home,{ownerUid:null});
      }
      tx.delete(ref);
    });
    await deleteUser(user);
    retired = true;
  }
  async function create() {
    const access = {householdId, key:createVaultKey(), capability:opaque()};
    const batch = firestoreBatch(db);
    batch.set(home, {ownerUid:uid, state:'active'});
    batch.set(doc(home,'grants',access.capability), await newGrant(access,access.capability,'owner'));
    batch.set(doc(home,'devices',uid), {role:'owner',capability:access.capability});
    await batch.commit();
    return makeSession(db,user,access,'owner',false,retireDevice);
  }
  async function open(access) {
    if (!access || access.householdId !== householdId || !/^[a-f0-9]{32}$/u.test(access.capability)
        || !/^[a-zA-Z0-9_-]{43}$/u.test(access.key)) throw noAccess();
    const role = await runTransaction(db, async tx => {
      const grant = await tx.get(doc(home,'grants',access.capability));
      const type = grant.get('role');
      if (!knownGrants.includes(type)) throw noAccess();
      if (await openVault({...grantContext(access,access.capability), envelope:grant.get('proof')}) !== type) throw noAccess();
      const ref = doc(home,'devices',uid);
      const member = await tx.get(ref);
      if (member.get('capability') !== access.capability || member.get('role') !== type)
        tx.set(ref, {role:type,capability:access.capability});
      if (type === 'owner') tx.update(home, {ownerUid:uid});
      return type;
    });
    const deleting = (await getDocFromServer(home)).get('state') === 'deleting';
    if (deleting && role !== 'owner') throw noAccess();
    return makeSession(db,user,access,role,deleting,retireDevice);
  }
  return { uid, householdId, create, open, retireDevice };
}
