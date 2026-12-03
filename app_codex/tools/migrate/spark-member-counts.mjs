import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// Run after deploying the member-count rules. They freeze joins and departures on
// legacy households until this transaction establishes the initial count.
export async function backfillMemberCounts(db, apply = false) {
  const totals = { initialized: 0, alreadyCounted: 0, skipped: 0 };
  for await (const row of db.collection('households').select('memberCount', 'deletedAt').stream()) {
    if (row.get('memberCount') !== undefined) { totals.alreadyCounted++; continue; }
    if (row.get('deletedAt')) { totals.skipped++; continue; }
    const result = await db.runTransaction(async tx => {
      const [house] = await tx.getAll(row.ref, { fieldMask: ['memberCount', 'ownerUid', 'ownerVersion', 'deletedAt'] });
      if (!house.exists || house.get('deletedAt')) return 'skipped';
      if (house.get('memberCount') !== undefined) return 'alreadyCounted';
      if (!Number.isInteger(house.get('ownerVersion'))) return 'skipped';
      const members = await tx.get(row.ref.collection('members').select('role'));
      const owners = members.docs.filter(member => member.get('role') === 'owner');
      if (owners.length !== 1 || owners[0].id !== house.get('ownerUid'))
        throw Error('A household has inconsistent owner metadata. Repair its membership before retrying.');
      if (apply) tx.update(row.ref, { memberCount: members.size });
      return 'initialized';
    });
    totals[result]++;
  }
  return totals;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { values } = parseArgs({ options: { project: { type: 'string' }, apply: { type: 'boolean' } } });
  if (!values.project) throw Error('Supply --project PROJECT. Add --apply to initialize missing member counts.');
  const require = createRequire(new URL('../../functions/package.json', import.meta.url));
  const { initializeApp } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const db = getFirestore(initializeApp({ projectId: values.project }));
  try {
    console.log(values.apply ? 'Membership count migration' : 'Membership count preview', await backfillMemberCounts(db, values.apply));
  } finally { await db.terminate(); }
}
