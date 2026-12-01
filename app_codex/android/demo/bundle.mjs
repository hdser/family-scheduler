import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { buildApp } from '../../tools/build.mjs';

const [assets, resources] = process.argv.slice(2);
if (!assets || !resources) throw Error('Expected generated Android asset and resource directories.');
// Always package the fictional fixture, even on a workstation configured for deployment.
for (const name of ['TS_EMULATORS', 'FIREBASE_WEB_CONFIG', 'WEB_PUSH_VAPID_KEY', 'ANDROID_SHA256', 'PRIVACY_CONTACT']) {
  delete process.env[name];
}
const site = join(assets, 'board');
await buildApp({ server: false, output: site });
await copyFile(new URL('./packaged-sw.js', import.meta.url), join(site, 'sw.js'));
const icons = join(resources, 'drawable-nodpi');
await mkdir(icons, { recursive: true });
await copyFile(join(site, 'icons/icon-192.png'), join(icons, 'demo_icon.png'));
