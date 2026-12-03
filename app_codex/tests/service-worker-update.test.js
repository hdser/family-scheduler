import assert from 'node:assert/strict';
import test from 'node:test';

test('a worker upgrade fetches the complete new shell before retiring the installed one', async (t) => {
  const origin = 'https://schedule.example.test';
  const assets = ['/index.html', '/main.js', '/style.css'].map((path) => origin + path);
  const previous = 'team-sheet-previous';
  const oldBytes = new Map(assets.map((url) => [url, 'old ' + url]));
  const network = new Map(assets.map((url) => [url, 'new ' + url]));
  const versions = new Map([[previous, oldBytes], ['unrelated', new Map()]]);
  const handlers = new Map();
  let skips = 0, claims = 0;
  const globals = {
    __PRECACHE_ASSETS__: assets,
    __PREVIEW__: false,
    self: {
      addEventListener: (name, handler) => handlers.set(name, handler),
      skipWaiting: () => { skips++; },
      clients: { claim: () => { claims++; } },
    },
    caches: {
      async open(name) {
        if (!versions.has(name)) versions.set(name, new Map());
        return {
          async addAll(inputs) {
            // addAll commits the batch only if all responses were fetched.
            const batch = inputs.map((input) => {
              const req = new Request(input);
              const body = (req.cache === 'reload' ? network : oldBytes).get(req.url);
              if (!body) throw new TypeError('Network unavailable');
              return [req.url, body];
            });
            versions.set(name, new Map(batch));
          },
        };
      },
      keys: async () => [...versions.keys()],
      delete: async (name) => versions.delete(name),
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    globalThis[name] = value;
    t.after(() => { delete globalThis[name]; });
  }
  await import('../web/sw.js');
  const dispatch = (name) => {
    let task;
    handlers.get(name)({ waitUntil(promise) { task = promise; } });
    return task;
  };

  const script = assets[1];
  network.delete(script);
  await assert.rejects(dispatch('install'), /Network unavailable/);
  assert.deepEqual(versions.get(previous), oldBytes);
  const candidate = [...versions.keys()].find((name) => name.startsWith('team-sheet-') && name !== previous);
  assert.equal(versions.get(candidate).size, 0);

  network.set(script, 'new ' + script);
  await dispatch('install');
  assert.deepEqual(versions.get(candidate), network);
  assert.deepEqual(versions.get(previous), oldBytes);
  assert.equal(skips, 0);
  assert.equal(claims, 0);

  await dispatch('activate');
  assert.equal(versions.has(previous), false);
  assert.equal(versions.has('unrelated'), true);
  assert.equal(claims, 1);
});
