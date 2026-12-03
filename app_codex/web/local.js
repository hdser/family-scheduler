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
export async function updateLocal(key, change, consumeKey = null) {
  let outcome, failure;
  try {
    await operation('readwrite', (records) => {
      const source = consumeKey ? records.getKey(consumeKey) : null;
      const current = records.get(key);
      current.onsuccess = () => {
        try {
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
export function clearLocal() {
  return operation('readwrite', (s) => s.clear());
}
export async function listDrafts(scope) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('records', 'readwrite');
    const req = tx.objectStore('records').openCursor(IDBKeyRange.bound('draft:', 'draft:\uffff'));
    const drafts = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      const row = cursor.value;
      if (Date.now() - row.created > 86400000) cursor.delete();
      else if (row.scope === scope)
        drafts.push({
          id: String(cursor.key).slice(6),
          text: row.text,
          created: row.created,
          fileCount: row.files.length,
        });
      cursor.continue();
    };
    tx.oncomplete = () => {
      database.close();
      resolve(drafts.sort((a, b) => b.created - a.created));
    };
    tx.onabort = tx.onerror = () => {
      database.close();
      reject(tx.error);
    };
  });
}
export async function saveDraft({ text = '', files = [], kind = null, personId = null }, scope = null) {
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
  await localSet('draft:' + id, { text, files, kind, personId, scope, created: Date.now() });
  return id;
}
