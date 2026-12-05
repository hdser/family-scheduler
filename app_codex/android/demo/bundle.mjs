import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildApp } from '../../tools/build.mjs';

const [assets, edition] = process.argv.slice(2);
if (!assets) throw Error('Expected the generated Android asset directory.');
// A developer's deployment configuration never enters a standalone Android package.
for (const name of ['TS_EMULATORS','TS_SPARK','TS_LOCAL_ONLY','TS_LOCAL_AI','GMAIL_WEB_CLIENT_ID','FIREBASE_WEB_CONFIG','WEB_PUSH_VAPID_KEY','ANDROID_SHA256','PRIVACY_CONTACT']) {
  delete process.env[name];
}
if (['--local-only','--local-ai'].includes(edition)) process.env.TS_LOCAL_ONLY = '1';
if (edition === '--local-ai') process.env.TS_LOCAL_AI = '1';
const site = join(assets, 'board');
await buildApp({ server: false, output: site });
await copyFile(new URL('./packaged-sw.js', import.meta.url), join(site, 'sw.js'));
