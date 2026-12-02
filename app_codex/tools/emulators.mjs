import { spawn } from 'node:child_process';
import { cp, access, writeFile } from 'node:fs/promises';
import { buildApp } from './build.mjs';
process.env.TS_EMULATORS = '1';
await buildApp();
for (const [file, defaults] of [
  ['.secret.local', 'INBOUND_HMAC_SECRET=local-demo-mail-only\nANTHROPIC_API_KEY=local-fixture-only\n'],
  ['.env.local', 'FORWARD_DOMAIN=mail.example.invalid\nAPP_ORIGIN=http://127.0.0.1:15000\n'],
]) {
  try {
    await access('functions/' + file);
    await cp('functions/' + file, 'build/emulator/server/' + file);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    await writeFile('build/emulator/server/' + file, defaults);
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
  'build/emulator/server',
  '--ignore-scripts',
  '--no-audit',
  '--no-fund',
]);
await run('firebase', [
  'emulators:start',
  '--config',
  'build/emulator/firebase.json',
  '--project',
  'demo-team-sheet',
  ...process.argv.slice(2),
]);
