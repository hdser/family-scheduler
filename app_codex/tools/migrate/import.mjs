import { readFile, readdir, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
const collections = ['events', 'routine', 'todos', 'timetable', 'breaks', 'clubs', 'meta'];
const readJSON = async (p) => JSON.parse(await readFile(p, 'utf8'));
export async function readDump(path) {
  if (!(await stat(path)).isDirectory()) return readJSON(path);
  const out = {};
  for (const collection of collections) {
    const files = await readdir(join(path, collection)).catch((e) => {
      if (e.code === 'ENOENT') return [];
      throw e;
    });
    out[collection] = {};
    for (const f of files.sort().filter((f) => f.endsWith('.json')))
      out[collection][f.slice(0, -5)] = await readJSON(join(path, collection, f));
  }
  return out;
}
const normalize = (x) =>
  Array.isArray(x)
    ? x.map(normalize)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, normalize(x[k])]),
        )
      : x;
const fingerprint = (x) =>
  createHash('sha256')
    .update(JSON.stringify(normalize(x)))
    .digest('hex');
export function prepare(dump, cfg) {
  const people = Object.fromEntries(
    [
      ...cfg.kids.map((p) => ({ ...p, kind: 'kid' })),
      ...cfg.adults.map((p) => ({ ...p, kind: 'adult' })),
    ].map(({ id, name, kind }) => [id, { name, kind }]),
  );
  const rows = { people };
  const warnings = [];
  for (const key of collections) {
    rows[key] = {};
    for (const [id, doc] of Object.entries(dump[key] || {})) {
      if (!id || id.includes('/')) throw Error('Invalid document identifier in ' + key);
      if (!doc || typeof doc !== 'object' || Array.isArray(doc))
        throw Error('Invalid document: ' + key + '/' + id);
      rows[key][id] = structuredClone(doc);
      if (doc.attachments?.length)
        warnings.push(
          key + '/' + id + ' has legacy attachment references. Export the original files separately.',
        );
    }
  }
  const counts = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, Object.keys(v).length]));
  const household = { name: cfg.board.title, timezone: cfg.board.timezone };
  new Intl.DateTimeFormat('en', { timeZone: household.timezone });
  return { household, rows, counts, warnings, hash: fingerprint({ household, rows }) };
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      dump: { type: 'string' },
      family: { type: 'string' },
      household: { type: 'string' },
      owner: { type: 'string' },
      project: { type: 'string' },
      apply: { type: 'boolean' },
      verify: { type: 'boolean' },
    },
  });
  if (!v.dump || !v.family)
    throw Error(
      'Use --dump FILE_OR_DIR --family FAMILY_JSON. Add --project PROJECT --household ID --owner AUTH_UID and --apply or --verify for Firestore.',
    );
  const result = prepare(await readDump(resolve(v.dump)), await readJSON(resolve(v.family)));
  console.log(
    JSON.stringify({ counts: result.counts, sourceHash: result.hash, warnings: result.warnings }, null, 2),
  );
  if (!v.apply && !v.verify) return;
  if (!v.project || !v.household || !v.owner || [v.household, v.owner].some((x) => x.includes('/')))
    throw Error('Project, household ID and owner UID are required.');
  const require = createRequire(new URL('../../functions/package.json', import.meta.url));
  const { initializeApp } = require('firebase-admin/app'),
    { getFirestore } = require('firebase-admin/firestore'),
    { getAuth } = require('firebase-admin/auth');
  initializeApp({ projectId: v.project });
  const db = getFirestore(),
    h = db.collection('households').doc(v.household),
    marker = h.collection('_migration').doc('source');
  if (v.apply) {
    await getAuth().getUser(v.owner);
    await db.runTransaction(async (tx) => {
      const [old, mark] = await Promise.all([tx.get(h), tx.get(marker)]);
      if (old.exists && (mark.get('hash') !== result.hash || mark.get('owner') !== v.owner))
        throw Error('Destination household already exists with another origin. Import to a new household.');
      if (!old.exists) {
        tx.create(h, { ...result.household, ownerUid: v.owner, createdAt: new Date().toISOString() });
        tx.create(marker, { hash: result.hash, owner: v.owner, status: 'importing' });
      }
    });
    for (const [col, docs] of Object.entries(result.rows)) {
      for (const [id, doc] of Object.entries(docs)) {
        const ref = h.collection(col).doc(id);
        await db.runTransaction(async (tx) => {
          const old = await tx.get(ref);
          if (!old.exists) tx.create(ref, doc);
          else if (fingerprint(old.data()) !== fingerprint(doc))
            throw Error('Destination changed: ' + col + '/' + id + '. Reconcile before resuming.');
        });
      }
    }
  }
  for (const [col, docs] of Object.entries(result.rows)) {
    const target = await h.collection(col).get();
    const actual = Object.fromEntries(target.docs.map((d) => [d.id, d.data()]));
    if (fingerprint(actual) !== fingerprint(docs)) throw Error('Verification failed for ' + col);
  }
  if (v.apply) {
    const uid = db.collection('users').doc(v.owner);
    await db.runTransaction(async (tx) => {
      const user = await tx.get(uid);
      if (user.get('householdId') && user.get('householdId') !== h.id)
        throw Error('Owner already has an active household. Reconcile membership before cutover.');
      tx.set(
        h.collection('members').doc(v.owner),
        { role: 'owner', joinedAt: new Date().toISOString() },
        { merge: true },
      );
      tx.set(uid, { householdId: h.id }, { merge: true });
      tx.set(
        uid.collection('households').doc(h.id),
        { role: 'owner', name: result.household.name },
        { merge: true },
      );
      tx.update(marker, { status: 'verified' });
    });
  }
  console.log('Verified all imported collections for household ' + h.id + '.');
}
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
