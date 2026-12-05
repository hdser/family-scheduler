import { spawn } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { host, ports, projectId } from '../tests/spark-emulators.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const relativeDir = 'build/spark-test';
const dir = resolve(root, relativeDir);
const sourceOnly = process.argv.includes('--source-only');
const serve = process.argv.includes('--serve');
const env = { ...process.env, TS_EMULATORS: '1', TS_SPARK: '1', TS_SPARK_TEST: '1' };
// The phone tests intercept the Google chooser and Gmail API with fictional fixtures.
if (!serve) env.KINDAY_GMAIL_DEPLOYMENT = 'fictional-sync-deployment-id';
if (!serve) env.GMAIL_WEB_CLIENT_ID = 'mock-device-test.apps.googleusercontent.com';

function run(command, args, cwd = root) {
  return new Promise((ok, fail) => {
    const child = spawn(command, args, { cwd, env, stdio: 'inherit' });
    child.on('error', fail);
    child.on('exit', (code, signal) =>
      code === 0 ? ok() : fail(Error(command + ' stopped with ' + (signal || code))));
  });
}

async function buildPhoneApp() {
  Object.assign(process.env, env);
  const { buildApp } = await import('./build.mjs');
  await buildApp({ server: false, emulatorDir: relativeDir, output: resolve(dir, 'public') });
}

if (process.argv.includes('--inside-emulators')) {
  if (process.env.FIRESTORE_EMULATOR_HOST !== host + ':' + ports.firestore ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST !== host + ':' + ports.auth)
    throw Error('Start the isolated Spark emulators via npm run test:spark.');
  // The migration suite needs an isolated database while it enumerates existing households.
  await run(process.execPath, ['--test', 'tests/spark-member-counts.test.js']);
  // Exercise actual rules with authenticated SDK clients before bundling the phone app.
  await run(process.execPath, ['--test', 'tests/spark-access.test.js', 'tests/spark-records.test.js', 'tests/spark-transfer.test.js', 'tests/spark-deletion.test.js', 'tests/schedule-persistence.test.js', 'tests/private-cloud.test.js']);
  if (!sourceOnly) {
    await buildPhoneApp();
    await run(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--config', 'tests/playwright.spark.config.js']);
  }
} else {
  await mkdir(resolve(dir, 'public'), { recursive: true });
  await cp(resolve(root, 'firestore.spark.rules'), resolve(dir, 'firestore.spark.rules'));
  const { hosting } = JSON.parse(await readFile(resolve(root, 'firebase.spark.json'), 'utf8'));
  const emulators = Object.fromEntries(Object.entries(ports).map(([name, port]) => [name, { host, port }]));
  // Explicit secondary port avoids conflicts with concurrent Firestore emulator instances.
  emulators.firestore.websocketPort = 19159;
  const config = {
    ...(sourceOnly ? {} : { hosting: { ...hosting, public: 'public' } }),
    firestore: { rules: 'firestore.spark.rules' },
    emulators: { ...emulators, ui: { enabled: false }, singleProjectMode: true },
  };
  await writeFile(resolve(dir, 'firebase.json'), JSON.stringify(config, null, 2));
  if (serve) {
    await run(process.execPath, ['--test', 'tests/event-description.test.js', 'tests/weekly-description.test.js']);
    await buildPhoneApp();
  }
  await run(process.execPath, [
    resolve(root, 'node_modules/firebase-tools/lib/bin/firebase.js'), serve ? 'emulators:start' : 'emulators:exec',
    '--project', projectId, '--config', 'firebase.json',
    '--only', sourceOnly ? 'auth,firestore' : 'auth,firestore,hosting',
    ...(serve ? [] : ['node ../../tools/spark-test.mjs --inside-emulators' + (sourceOnly ? ' --source-only' : '')]),
  ], dir);
}
