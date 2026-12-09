import assert from 'node:assert/strict';
import test from 'node:test';

test('a complete shell update reaches new navigations while open editors can load their earlier chunks', async (t) => {
  const origin = 'https://schedule.example.test';
  const assets = ['/index.html', '/main.js', '/style.css'];
  const extras = ['/ocr/eng.traineddata', '/chunks/club-crests-12345678.js'];
  const oldChunk = '/chunks/adapter-DV3WX2NX.js';
  const previous = 'team-sheet-0123456789abcdef';
  const oldBytes = new Map([...assets, oldChunk].map((path) => [path, 'old ' + path]));
  const network = new Map(assets.map((path) => [path, 'new ' + path]));
  const unrelated = new Map([['/chunks/unrelated-ABCDEFGH.js', 'third-party cache']]);
  const versions = new Map([[previous, new Map(oldBytes)], ['unrelated', unrelated]]);
  const handlers = new Map();
  const windows = [{ id: 'existing-editor' }];
  const NativeRequest = Request;
  const pathOf = (request) => new URL(request.url || request, origin).pathname;
  const match = (entries, request) => {
    const body = entries?.get(pathOf(request));
    return body === undefined ? undefined : new Response(body);
  };
  let skips = 0, claims = 0;
  const globals = {
    __PRECACHE_ASSETS__: [...assets, ...extras],
    __PREVIEW__: false,
    location: new URL(origin),
    Request: class extends NativeRequest {
      constructor(input, options) { super(new URL(input, origin), options); }
    },
    fetch: async (req) => match(network, req) || new Response('missing', { status: 404 }),
    self: {
      registration: {},
      addEventListener: (name, handler) => handlers.set(name, handler),
      skipWaiting: () => { skips++; },
      clients: { claim: () => { claims++; }, matchAll: async () => windows },
    },
    caches: {
      async open(name) {
        if (!versions.has(name)) versions.set(name, new Map());
        return {
          async add(request) {
            const path = pathOf(request);
            if (!network.has(path)) throw new TypeError('Network unavailable');
            versions.get(name).set(path, network.get(path));
          },
          async addAll(inputs) {
            // Cache.addAll commits only once the complete batch succeeds.
            const batch = inputs.map((req) => {
              const path = pathOf(req);
              const body = (req.cache === 'reload' ? network : oldBytes).get(path);
              if (!body) throw new TypeError('Network unavailable');
              return [path, body];
            });
            for (const [path, body] of batch) versions.get(name).set(path, body);
          },
          match: async (request) => match(versions.get(name), request),
          delete: async (request) => versions.get(name).delete(pathOf(request)),
          put: async (request, response) => versions.get(name).set(pathOf(request), await response.text()),
        };
      },
      match: async (request, { cacheName }) => match(versions.get(cacheName), request),
      keys: async () => [...versions.keys()],
      delete: async (name) => versions.delete(name),
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  await import('../web/sw.js');
  const lifecycle = (name) => {
    let task;
    handlers.get(name)({ waitUntil(promise) { task = promise; } });
    return task;
  };
  const request = async (path, mode, destination) => {
    let response, upkeep;
    handlers.get('fetch')({
      request: { url: origin + path, method: 'GET', mode, destination },
      waitUntil(promise) { upkeep = promise; },
      respondWith(promise) { response = promise; },
    });
    await upkeep;
    return response;
  };

  network.delete('/main.js');
  await assert.rejects(lifecycle('install'), /Network unavailable/);
  assert.deepEqual(versions.get(previous), oldBytes);
  assert.equal(skips, 0);
  const candidate = [...versions.keys()].find((name) => name.startsWith('team-sheet-') && name !== previous);
  assert.equal(versions.get(candidate).size, 0);

  network.set('/main.js', 'new /main.js');
  await lifecycle('install');
  assert.deepEqual(versions.get(candidate), network);
  assert.deepEqual(versions.get(previous), oldBytes);
  assert.equal(skips, 1);
  assert.equal(claims, 0);

  // Redeploying these bytes can reuse a retained cache left from its earlier retirement.
  versions.get(candidate).set('/.team-sheet-shell-clients', JSON.stringify(['closed-before-rollback']));
  await lifecycle('activate');
  assert.equal(versions.get(candidate).has('/.team-sheet-shell-clients'), false);
  assert.equal(claims, 1);
  assert.equal(await (await request('/?invite=abc', 'navigate', 'document')).text(), 'new /index.html');
  // An unavailable feature pack must not block launch. A later online visit fills the missing files.
  const warm = () => new Promise(resolve => handlers.get('message')({
    source: {id:'client'}, data: {type:'warm-offline-extras'}, waitUntil: resolve,
  }));
  network.set(extras[1], 'club badges');
  await warm();
  assert.equal(versions.get(candidate).has(extras[0]), false);
  assert.equal(versions.get(candidate).get(extras[1]), 'club badges');
  network.set(extras[0], 'image reader');
  await warm();
  assert.equal(versions.get(candidate).get(extras[0]), 'image reader');
  assert.equal(await (await request('/main.js', 'cors', 'script')).text(), 'new /main.js');
  assert.equal(await (await request(oldChunk, 'cors', 'script')).text(), 'old ' + oldChunk);
  assert.equal((await request('/chunks/unrelated-ABCDEFGH.js', 'cors', 'script')).status, 404);
  assert.equal(await request('/__/auth/handler', 'navigate', 'document'), undefined);
  assert.equal(await request('/api/account', 'cors', ''), undefined);

  const installing = 'team-sheet-fedcba9876543210';
  versions.set(installing, new Map());
  windows.splice(0, 1, { id: 'new-document' });
  self.registration.installing = { state: 'installing' };
  await request('/', 'navigate', 'document');
  assert.equal(versions.has(previous), true);
  self.registration.installing = null;
  assert.equal(await (await request('/', 'navigate', 'document')).text(), 'new /index.html');
  assert.equal(versions.has(previous), false);
  assert.equal(versions.has(installing), true);
  assert.equal(versions.has('unrelated'), true);
});
