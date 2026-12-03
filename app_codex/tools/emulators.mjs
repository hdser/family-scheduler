import { spawn } from 'node:child_process';
import { cp, access, writeFile } from 'node:fs/promises';
import { buildApp } from './build.mjs';
const args = process.argv.slice(2);
const runTests = args.includes('--test');
const emulatorDir = runTests ? 'build/emulator-test' : 'build/emulator';
process.env.TS_EMULATORS = '1';
await buildApp({ emulatorDir });
for (const [file, defaults] of [
  ['.secret.local', 'INBOUND_HMAC_SECRET=local-demo-mail-only\nANTHROPIC_API_KEY=local-fixture-only\n'],
  ['.env.local', 'FORWARD_DOMAIN=mail.example.invalid\n'],
]) {
  if (runTests) {
    await writeFile(emulatorDir + '/server/' + file, defaults);
    continue;
  }
  try {
    await access('functions/' + file);
    await cp('functions/' + file, emulatorDir + '/server/' + file);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    await writeFile(emulatorDir + '/server/' + file, defaults);
  }
}
function run(cmd, args) {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { stdio: 'inherit' });
    p.on('error', fail);
    p.on('exit', (code) => (code === 0 ? ok() : fail(Error(cmd + ' exited ' + code))));
  });
}
await run('npm', [
  'ci',
  '--prefix',
  emulatorDir + '/server',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
]);
await run('firebase', [
  runTests ? 'emulators:exec' : 'emulators:start',
  '--config',
  emulatorDir + '/firebase.json',
  '--project',
  'demo-team-sheet',
  ...args.filter((arg) => arg !== '--test'),
  ...(runTests ? ['npm run test:backend && npm run test:household-phone'] : []),
]);
