import { requireThat } from './records.js';

// Recurring skips, overrides and attendance live in events. Weekly preferences
// live in routine, and one-day school/work exceptions live in timetable.
export const resetCollections = ['events', 'routine', 'timetable', 'breaks', 'todos'];
export const resetBatchSize = 40;

export function resetRecordKey(record) {
  return JSON.stringify(record, (_key, value) => {
    if (typeof File !== 'undefined' && value instanceof File)
      return [value.name, value.size, value.lastModified, value.type];
    if (value && typeof value === 'object' && !Array.isArray(value))
      return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
    return value;
  });
}

// Only opaque comparisons and record IDs cross the legacy API. The receiving
// transaction recomputes each comparison from its current read.
export async function resetDigest(record) {
  return digestResetKey(resetRecordKey(record));
}
export async function digestResetKey(key) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function previewRemoteReset(readCollection) {
  const groups = await Promise.all(resetCollections.map(async collection => {
    const snapshot = await readCollection(collection);
    return Promise.all(snapshot.docs.map(async doc => ({
      collection, id: doc.id, token: await resetDigest(doc.data()),
    })));
  }));
  return { targets: groups.flat() };
}

export function validateResetBatch(targets) {
  requireThat(Array.isArray(targets) && targets.length > 0 && targets.length <= resetBatchSize, 400, 'Invalid reset batch.');
  const keys = new Set();
  for (const target of targets) {
    requireThat(target && resetCollections.includes(target.collection) &&
      typeof target.token === 'string' && /^[a-f0-9]{64}$/.test(target.token), 400, 'Invalid schedule reset item.');
    // Older board imports may use spaces, colons or Unicode in their Firestore IDs.
    requireThat(typeof target.id === 'string' && target.id.length > 0 && !target.id.includes('/') &&
      target.id !== '.' && target.id !== '..' && !/^__.*__$/.test(target.id) &&
      new TextEncoder().encode(target.id).length <= 1500, 400, 'Invalid schedule record ID.');
    const key = target.collection + '/' + target.id;
    requireThat(!keys.has(key), 400, 'Duplicate schedule reset item.');
    keys.add(key);
  }
}

export async function applyRemoteReset(targets, snapshots, remove) {
  let changed = 0;
  for (const [i, snapshot] of snapshots.entries()) {
    const current = snapshot.data();
    if (current === undefined) continue; // Also covers a retry after a lost response.
    if (await resetDigest(current) === targets[i].token) remove(snapshot.ref);
    else changed++;
  }
  return { changed };
}
