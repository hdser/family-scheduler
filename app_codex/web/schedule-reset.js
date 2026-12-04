import { digestResetKey, resetCollections, resetRecordKey } from '../shared/schedule-reset.js';

export async function resetReview(targets) {
  return Promise.all(targets.map(async ({ collection, id, token }) =>
    ({ collection, id, token: await digestResetKey(token) })));
}

// Keep only hashes in the review screen's history. Compare again inside the
// write transaction so edits arriving between this read and commit survive.
export async function matchingResetTargets(review, current) {
  const selected = new Map(review.map(row => [row.collection + '/' + row.id, row.token]));
  const present = current.filter(row => selected.has(row.collection + '/' + row.id));
  const checked = await resetReview(present);
  const targets = present.filter((row, i) => checked[i].token === selected.get(row.collection + '/' + row.id));
  return { targets, changed: present.length - targets.length };
}

export function privateResetTargets(rows) {
  return rows.filter(row => resetCollections.includes(row.collection))
    .map(row => ({ collection: row.collection, id: row.id, token: resetRecordKey(row.data) }));
}

export function demoResetTargets(data) {
  return resetCollections.flatMap(collection =>
    (data[collection] || []).map(row => ({ collection, id: row.id, token: resetRecordKey(row) })));
}

export function resetDemo(data, targets) {
  let changed = 0;
  for (const collection of resetCollections) {
    const selected = new Map(targets.filter(row => row.collection === collection).map(row => [row.id, row.token]));
    data[collection] = (data[collection] || []).filter(record => {
      if (!selected.has(record.id)) return true;
      if (selected.get(record.id) === resetRecordKey(record)) return false;
      changed++;
      return true;
    });
  }
  return { changed };
}

export async function resetPrivateBatch(session, targets) {
  if (session.role !== 'owner') throw Error('Only the household owner can reset the schedule.');
  const kept = new Set();
  await session.writeBatch(targets.map(({ collection, id, token }, index) => {
    if (!resetCollections.includes(collection)) throw Error('Only schedule items can be reset.');
    return { collection, id, edit(current) {
      kept.delete(index);
      if (current === null || resetRecordKey(current) === token) return null;
      kept.add(index);
      return current;
    } };
  }));
  return { changed: kept.size };
}
