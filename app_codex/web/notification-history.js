import { localGet, updateLocal } from './local.js';
import { newDeviceKey, encryptDeviceData, decryptDeviceData } from './private-device.js';

const week = 7 * 86400000;
export const historyKey = scope => 'notifications:' + scope;
export const recentNotifications = (batches, now = Date.now()) => batches
  .filter(batch => batch.at > now - week).sort((a,b) => b.at - a.at).slice(0,30);

export function addNotification(batches, batch) {
  // Two open tabs observe the same household edit independently.
  const duplicate = batches.some(b => b.id === batch.id || (batch.source !== b.source &&
    Math.abs(b.at - batch.at) < 5000 && b.count === batch.count && JSON.stringify(b.lines) === JSON.stringify(batch.lines)));
  return recentNotifications(duplicate ? batches : [batch,...batches]);
}

export async function enableHistory(key, scope, active) {
  if (await localGet(key)) return;
  const deviceKey = await newDeviceKey(), generation = crypto.randomUUID();
  await updateLocal(key, current => {
    if (!active()) throw Error('Household changed');
    return {data:current || {key:deviceKey,generation,revision:0}};
  },null,scope);
}

// Compare revisions inside IndexedDB so simultaneous app windows and push deliveries
// can append without erasing each other's entries. A cleared history cannot be revived.
export async function notificationHistory(key, batch, active = () => true) {
  for (;;) {
    const saved = await localGet(key);
    if (!saved || !active()) return null;
    const original = saved.ciphertext ? await decryptDeviceData(saved) : [];
    const rows = batch ? addNotification(original,batch) : recentNotifications(original);
    if (!active()) return null;
    if (rows.length === original.length && rows.every((r,i) => r === original[i])) return rows;
    const sealed = await encryptDeviceData(saved.key,rows);
    const commit = await updateLocal(key, current => {
      if (!active() || current?.generation !== saved.generation) throw Error('Household changed');
      if (current.revision !== saved.revision) return {data:current,result:false};
      return {data:{...current,...sealed,revision:current.revision+1},result:true};
    });
    if (commit.result) return rows;
  }
}
