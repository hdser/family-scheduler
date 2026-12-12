import { imageDescriptionFor } from '../shared/ai-extract.js';
import { isEmailFile } from './email-share.js';

const db = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open('team-sheet-device-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
async function operation(mode, callback) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('records', mode);
    const request = callback(tx.objectStore('records'));
    tx.oncomplete = () => {
      database.close();
      resolve(request?.result);
    };
    tx.onabort = tx.onerror = () => {
      database.close();
      reject(tx.error || Error('Device storage unavailable'));
    };
  });
}
export function localGet(key) {
  return operation('readonly', (s) => s.get(key));
}
export function localSet(key, value) {
  return operation('readwrite', (s) => s.put(value, key));
}
// Read the latest value and commit its replacement in the same transaction.
// A shared draft, when supplied, is consumed only if that commit succeeds.
export async function updateLocal(key, change, consumeKey = null, expectedScope = null) {
  let outcome, failure;
  try {
    await operation('readwrite', (records) => {
      const active = expectedScope ? records.get('activeScope') : null;
      const source = consumeKey ? records.getKey(consumeKey) : null;
      const current = records.get(key);
      current.onsuccess = () => {
        try {
          if (active && active.result !== expectedScope) throw Error('The active household changed.');
          if (source && source.result === undefined) throw Error('This shared draft is no longer available.');
          outcome = change(current.result);
          records.put(outcome.data, key);
          if (source) records.delete(consumeKey);
        } catch (error) {
          failure = error;
          records.transaction.abort();
        }
      };
    });
  } catch (error) {
    throw failure || error;
  }
  return outcome;
}
export function localDelete(key) {
  return operation('readwrite', (s) => s.delete(key));
}
// Check the revision and remove the same value inside one transaction.
export async function removeLocalIf(key, accept) {
  let removed = false;
  await operation('readwrite', store => {
    const current = store.get(key);
    current.onsuccess = () => {
      if (accept(current.result)) { store.delete(key); removed = true; }
    };
  });
  return removed;
}
export function clearLocal(keepKey = null) {
  // A deliberately local family is the primary copy, independent of signed-in account caches.
  return operation('readwrite', s => {
    const cursor = s.openKeyCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) return;
      if (row.key !== 'private-family:on-device' && row.key !== keepKey) s.delete(row.key);
      row.continue();
    };
  });
}
function draftExpired(row, now) {
  const lifetime = row?.scope ? 86400000 : 15 * 60 * 1000;
  return !Number.isFinite(row?.created) || row.created > now || now - row.created >= lifetime;
}
async function scanDrafts(scope) {
  const now = Date.now(), drafts = [];
  await operation('readwrite', records => {
    const req = records.openCursor(IDBKeyRange.bound('draft:', 'draft:\uffff'));
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const row = cursor.value;
      if (draftExpired(row, now)) cursor.delete();
      else if (scope && row.scope === scope)
        drafts.push({
          id: String(cursor.key).slice(6),
          text: row.kind === 'email' ? 'Shared email' : row.text,
          created: row.created,
          fileCount: row.kind === 'email' ? 0 : row.files?.length || 0,
        });
      cursor.continue();
    };
  });
  return drafts.sort((a, b) => b.created - a.created);
}
export const pruneDrafts = () => scanDrafts();
export const listDrafts = scope => scanDrafts(scope);

// Check the active account and claim or compact the share in one transaction. A
// concurrent sign-out, deletion or claim by another account cannot revive a draft.
export async function ownedDraft(id, scope, reviewRows) {
  const key = 'draft:' + id;
  let result, expired = false;
  await operation('readwrite', records => {
    const active = records.get('activeScope'), item = records.get(key);
    item.onsuccess = () => {
      const row = item.result;
      if (!row) return;
      if (draftExpired(row, Date.now())) {
        expired = true;
        records.delete(key);
        return;
      }
      if (!scope || scope !== active.result || (row.scope && row.scope !== scope)) return;
      result = row;
      if (reviewRows && row.kind === 'email') {
        result = { scope, kind: 'email', created: row.created, reviewRows, files: [], text: '' };
        records.put(result, key);
      } else if (!row.scope) {
        result.scope = scope;
        records.put(result, key);
      }
    };
  });
  if (!result) throw Error(expired ? 'This shared draft expired. Share it again.' : 'This shared draft is unavailable for this account.');
  return result;
}
export async function saveDraft({ text = '', files = [], kind = null, personId = null, imageDescription = '' }, scope) {
  const description = imageDescriptionFor({ images: files, imageDescription });
  const emailFile = kind === 'email' && files.length === 1 && isEmailFile(files[0]);
  if (
    files.length > 4 ||
    files.some(
      (f) => !emailFile && !['image/png', 'image/jpeg', 'image/webp'].includes(f.type),
    ) ||
    files.reduce((total, f) => total + f.size, 0) > 6 * 1024 * 1024
  ) {
    throw Error('Share one .eml file or up to four JPEG, PNG or WebP images, up to 6 MB in total.');
  }
  if (String(text).length > (kind === 'email' ? 200000 : 30000))
    throw Error(kind === 'email' ? 'Share the latest email from this thread.' : 'Shorten the message to 30,000 characters.');
  const id = crypto.randomUUID();
  let written = false;
  await operation('readwrite', records => {
    const active = records.get('activeScope');
    active.onsuccess = () => {
      if (scope !== undefined && scope !== (active.result || null)) return;
      records.put({ text, files, kind, personId, ...(description ? { imageDescription: description } : {}), scope: active.result || null, created: Date.now() }, 'draft:' + id);
      written = true;
    };
  });
  if (!written) throw Error('The active household changed. Share the item again.');
  return id;
}
