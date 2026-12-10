import { ocrAssets } from '../tools/ocr-assets.mjs';
// Serve the original browser modules so descriptions can be tested before packaging the app.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { extname } from 'node:path';

const root = new URL('../', import.meta.url);
const assets = new Map();
for (const [directory, prefix] of [['web/', '/'], ['web/icons/', '/icons/'], ['shared/', '/shared/'],
  ['node_modules/postal-mime/src/', '/vendor/postal-mime/']]) {
  for (const file of await readdir(new URL(directory, root), { withFileTypes: true })) {
    if (file.isFile()) assets.set(prefix + file.name, new URL(directory + file.name, root));
  }
}
for (const [name, path] of Object.entries(ocrAssets))
  assets.set('/ocr/' + name, new URL('node_modules/' + path, root));
const fixture = '/tests/fixtures/autumn-cup.json';
assets.set('/vendor/tldts.js', new URL('node_modules/tldts/dist/index.esm.min.js', root));
assets.set(fixture, new URL(fixture.slice(1), root));
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const cachePaths = [...assets.keys()].filter(path => path !== '/sw.js');
createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const path = ({ '/': '/index.html', '/privacy': '/privacy.html', '/delete-account': '/delete-account.html' })[pathname] || pathname;
  const file = assets.get(path);
  if (!file || req.method !== 'GET') {
    res.writeHead(404).end();
    return;
  }
  try {
    let bytes = await readFile(file);
    if (path === '/index.html')
      bytes = bytes.toString().replace('<script type="module"', '<script type="importmap">{"imports":{"postal-mime":"/vendor/postal-mime/postal-mime.js","tldts":"/vendor/tldts.js"}}</script><script type="module"');
    if (path === '/firebase-config.js')
      bytes = bytes.toString().replace('__TEAM_SHEET_RUNTIME__', JSON.stringify({ firebase: null, emulators: false, vapidKey: '' }));
    if (path === '/sw.js')
      bytes = bytes.toString().replace('__BUILD_ID__', 'source-test')
        .replace('__PRECACHE_ASSETS__', JSON.stringify(cachePaths)).replaceAll('__PREVIEW__', 'true');
    res.writeHead(200, { 'Content-Type': types[extname(path)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(bytes);
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(4189, '127.0.0.1');
