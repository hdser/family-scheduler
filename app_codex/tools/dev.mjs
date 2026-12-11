import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { watch } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { buildApp } from './build.mjs';
import { fileURLToPath } from 'node:url';
import { localFixtureHandler } from './local-fixtures.mjs';
const publicDir = fileURLToPath(new URL('../build/preview/', import.meta.url)).replace(/\/$/, '');
const options = { server: false, output: publicDir, preview: true };
await buildApp(options);
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const localFixtures = localFixtureHandler({ host, port, makePacket:async url => {
  const { createFixturePacket } = await import('./fixture-file.mjs');
  return createFixturePacket(url);
} });
createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (await localFixtures(req, res, path)) return;
    if (req.method !== 'GET' || path.startsWith('/api/')) {
      res.writeHead(404);
      res.end();
      return;
    }
    let file = resolve(publicDir, '.' + path);
    if (file !== publicDir && !file.startsWith(publicDir + sep)) {
      res.writeHead(403);
      res.end();
      return;
    }
    if (path === '/privacy') file = resolve(publicDir, 'privacy.html');
    else if (path === '/delete-account') file = resolve(publicDir, 'delete-account.html');
    else if (path === '/' || !(await stat(file).catch(() => null))?.isFile()) {
      if (extname(path)) {
        res.writeHead(404);
        res.end();
        return;
      }
      file = resolve(publicDir, 'index.html');
    }
    res.writeHead(200, {
      'Content-Type': types[extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(await readFile(file));
  } catch {
    res.writeHead(400);
    res.end();
  }
}).listen(port, host, () => console.log('Samdag at http://' + host + ':' + port));
let timer,
  building = Promise.resolve();
for (const directory of ['web', 'shared'])
  watch(new URL('../' + directory + '/', import.meta.url), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      building = building
        .then(() => buildApp(options))
        .catch((e) => console.error(e.message));
    }, 200);
  });
