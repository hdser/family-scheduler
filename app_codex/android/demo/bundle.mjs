import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildApp } from '../../tools/build.mjs';

const [assets, resources, edition] = process.argv.slice(2);
if (!assets || !resources) throw Error('Expected generated Android asset and resource directories.');
// A developer's deployment configuration never enters a standalone Android package.
for (const name of ['TS_EMULATORS','TS_SPARK','TS_LOCAL_ONLY','GMAIL_WEB_CLIENT_ID','FIREBASE_WEB_CONFIG','WEB_PUSH_VAPID_KEY','ANDROID_SHA256','PRIVACY_CONTACT']) {
  delete process.env[name];
}
if (edition === '--local-only') process.env.TS_LOCAL_ONLY = '1';
const site = join(assets, 'board');
await buildApp({ server: false, output: site });
await copyFile(new URL('./packaged-sw.js', import.meta.url), join(site, 'sw.js'));
const icons = join(resources, 'drawable-nodpi');
await mkdir(icons, { recursive: true });
await copyFile(join(site, 'icons/icon-192.png'), join(icons, 'demo_icon.png'));
