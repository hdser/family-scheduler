import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
const run = promisify(execFile);
test(
  'legacy export migrates into an isolated household, retries safely, and refuses edited destination data',
  { skip: process.env.TS_BACKEND_EMULATOR_TEST !== '1', timeout: 120000 },
  async () => {
    Object.assign(process.env, {
      GCLOUD_PROJECT: 'demo-team-sheet',
      FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19099',
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:18080',
    });
    const { auth, db } = await import('../functions/store.js');
    const id = 'import-' + randomUUID(),
      { uid } = await auth.createUser({ email: id + '@example.invalid' });
    const args = [
      'tools/migrate/import.mjs',
      '--dump',
      'tests/fixtures/autumn-cup.json',
      '--family',
      'tests/fixtures/family.json',
      '--project',
      'demo-team-sheet',
      '--household',
      id,
      '--owner',
      uid,
    ];
    const command = (flag) =>
      run(process.execPath, [...args, flag], {
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        env: process.env,
      });
    await command('--apply');
    await command('--apply');
    assert.match((await command('--verify')).stdout, /Verified all imported collections/);
    const house = db.collection('households').doc(id);
    assert.equal((await house.collection('members').doc(uid).get()).get('role'), 'owner');
    const cup = house.collection('events').doc('ev-20261017-northside-cup');
    assert.equal((await cup.get()).get('meet'), '08:30');
    await cup.update({ attend: 'going' });
    await assert.rejects(command('--apply'), /Destination changed/);
    assert.equal((await cup.get()).get('attend'), 'going');
  },
);
