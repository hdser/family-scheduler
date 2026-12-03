// Cache and fetch behavior shipped with the email-only Spark welcome in bcbfd5c.
// Only the assets needed by this old client are installed in the browser fixture.
const version = 'team-sheet-0123456789abcdef';
const assets = ['/index.html', '/chunks/login-ABCDEF23.js'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache =>
    cache.addAll(assets.map(path => new Request(path, { cache: 'reload' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  const asset = event.request.mode === 'navigate' ? '/index.html' : url.pathname;
  if (!assets.includes(asset)) return;
  event.respondWith(caches.open(version).then(async cache =>
    (await cache.match(asset)) || fetch(event.request)));
});
