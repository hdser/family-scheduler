import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { backfillMemberCounts } from '../tools/migrate/spark-member-counts.mjs';
import { host, ports, projectId } from './spark-emulators.js';

test('legacy family counts are initialized once from account memberships, independently of schedule profiles', {
  skip: process.env.TS_SPARK_TEST !== '1',
}, async t => {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, host + ':' + ports.firestore);
  const require = createRequire(new URL('../functions/package.json', import.meta.url));
  const { initializeApp, deleteApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const app = initializeApp({ projectId }, randomUUID());
  const db = getFirestore(app);
  const houses = db.collection('households');
  const single = houses.doc(), shared = houses.doc(), counted = houses.doc(), retired = houses.doc();
  t.after(async () => {
    for (const ref of [single, shared, counted, retired]) await db.recursiveDelete(ref);
    await deleteApp(app);
  });
  const seed = db.batch();
  for (const ref of [single, shared, counted]) {
    seed.create(ref, { name: 'Fictional home', ownerUid: 'owner', ownerVersion: 1,
      ...(ref.id === counted.id ? { memberCount: 1 } : {}) });
    seed.create(ref.collection('members').doc('owner'), { role: 'owner' });
  }
  seed.create(single.collection('people').doc('child'), { name: 'Fictional child' });
  seed.create(shared.collection('members').doc('other'), { role: 'viewer' });
  seed.create(retired, { deletedAt: new Date() });
  await seed.commit();
  assert.equal((await backfillMemberCounts(db)).initialized, 2);
  assert.equal((await single.get()).get('memberCount'), undefined);
  assert.equal((await backfillMemberCounts(db, true)).initialized, 2);
  assert.deepEqual((await db.getAll(single, shared, counted, retired)).map(row => row.get('memberCount')), [1, 2, 1, undefined]);
  assert.equal((await backfillMemberCounts(db, true)).initialized, 0);
});
