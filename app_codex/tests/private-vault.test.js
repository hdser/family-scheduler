import assert from 'node:assert/strict';
import test from 'node:test';
import { createVaultKey, sealVault, openVault } from '../shared/private-vault.js';

test('encrypted schedule items disclose only version, nonce and ciphertext', async () => {
  const context = { key:createVaultKey(), householdId:'7ee7f6d1', revision:42 };
  const data = { name:'Fictional family', labels:['Höstlov', '🏀'], flags:{ confirmed:true } };
  const envelope = await sealVault({ ...context, data });
  const second = await sealVault({ ...context, data });
  assert.notEqual(envelope.iv, second.iv);
  assert.notEqual(envelope.ciphertext, second.ciphertext);
  assert.match(context.key, /^[a-zA-Z0-9_-]{43}$/);
  assert.deepEqual(Object.keys(envelope).sort(), ['ciphertext','iv','v']);
  assert.ok(!JSON.stringify(envelope).includes(data.name));
  assert.deepEqual(await openVault({ ...context, envelope:JSON.parse(JSON.stringify(envelope)) }), data);
  for (const changed of [{ key:createVaultKey() }, { householdId:'elsewhere' }, { revision:43 }])
    await assert.rejects(openVault({ ...context, ...changed, envelope }));
  for (const changed of [{ v:2 }, { iv:second.iv }, { ciphertext:second.ciphertext }, { cleartext:'oops' }])
    await assert.rejects(openVault({ ...context, envelope:{...envelope,...changed} }));
});

test('size limits use UTF-8 bytes and do not silently discard values on export', async () => {
  const context = { key:createVaultKey(), householdId:'example', revision:0 };
  await assert.rejects(sealVault({ ...context, data:'å'.repeat(360000) }), /700 KiB/);
  await assert.rejects(sealVault({ ...context, data:{n:NaN} }), /as JSON/);
  await assert.rejects(sealVault({ ...context, data:{n:undefined} }), /as JSON/);
  await assert.rejects(sealVault({ ...context, revision:-1, data:{} }), /revision/);
  const envelope = await sealVault({ ...context, data:'a'.repeat(700 * 1024 - 2) });
  assert.ok(JSON.stringify(envelope).length < 960000);
  assert.equal((await openVault({ ...context, envelope })).length, 700 * 1024 - 2);
});
