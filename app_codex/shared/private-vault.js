const version = 1;
const limit = 700 * 1024;
const maxEncoded = Math.ceil((limit + 16) * 4 / 3);
const encoder = new TextEncoder();
const tooLarge = 'This item exceeds the 700 KiB encrypted item limit. Use a smaller image or split the data before saving.';

function encode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function decode(text, min, max, message) {
  if (typeof text !== 'string' || text.length < min || text.length > max || !/^[a-zA-Z0-9_-]+$/u.test(text)) throw Error(message);
  let binary;
  try { binary = atob(text.replaceAll('-', '+').replaceAll('_', '/')); } catch { throw Error(message); }
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (encode(bytes) !== text) throw Error(message);
  return bytes;
}

export function createVaultKey() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

function cipherKey(key, usage) {
  const bytes = decode(key, 43, 43, 'Enter the complete household recovery key.');
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [usage]);
}

function context(householdId, revision) {
  if (typeof householdId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(householdId) || !Number.isSafeInteger(revision) || revision < 0)
    throw Error('The encrypted household reference or revision is invalid.');
  return encoder.encode(JSON.stringify(['family-team-sheet-vault', version, householdId, revision]));
}

export async function sealVault({ key, householdId, revision, data }) {
  const additionalData = context(householdId, revision);
  let json;
  try {
    json = JSON.stringify(data, (_, value) => {
      if (['bigint', 'function', 'undefined', 'symbol'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)))
        throw Error();
      return value;
    });
  } catch { throw Error('This item contains a value that cannot be saved as JSON.'); }
  if (json.length > limit) throw Error(tooLarge);
  const bytes = encoder.encode(json);
  if (bytes.length > limit) throw Error(tooLarge);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const algorithm = { name: 'AES-GCM', iv, additionalData, tagLength: 128 };
  const ciphertext = await crypto.subtle.encrypt(algorithm, await cipherKey(key, 'encrypt'), bytes);
  return { v: version, iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

export async function openVault({ key, householdId, revision, envelope }) {
  const additionalData = context(householdId, revision);
  const invalid = 'This encrypted item is damaged or uses an unsupported format.';
  if (!envelope || envelope.v !== version || Object.keys(envelope).sort().join(',') !== 'ciphertext,iv,v') throw Error(invalid);
  const iv = decode(envelope.iv, 16, 16, invalid);
  const ciphertext = decode(envelope.ciphertext, 23, maxEncoded, invalid);
  const algorithm = { name: 'AES-GCM', iv, additionalData, tagLength: 128 };
  const imported = await cipherKey(key, 'decrypt');
  try {
    const bytes = await crypto.subtle.decrypt(algorithm, imported, ciphertext);
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { throw Error('This key could not open the item. Check the household recovery key and backup.'); }
}
