import { localGet, saveDraft } from './local.js';
// Lists and version are generated from the built client on every production build.
const CACHE = 'team-sheet-__BUILD_ID__';
const ASSETS = __PRECACHE_ASSETS__;
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Stable URLs such as /main.js can still be fresh in the previous release's HTTP cache.
    await cache.addAll(ASSETS.map((path) => new Request(path, { cache: 'reload' })));
    if (__PREVIEW__) await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('team-sheet-') && name !== CACHE) await caches.delete(name);
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname === '/share-target' && event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const form = await event.request.formData();
          const text = ['title', 'text', 'url']
            .map((k) => form.get(k))
            .filter(Boolean)
            .join('\n');
          const files = form.getAll('files').filter((f) => typeof f !== 'string' && f.size);
          const id = await saveDraft({ text, files }, await localGet('activeScope'));
          return Response.redirect(location.origin + '/?share=' + encodeURIComponent(id), 303);
        } catch (error) {
          return Response.redirect(
            location.origin + '/?shareError=' + encodeURIComponent(error.message),
            303,
          );
        }
      })(),
    );
    return;
  }
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/'))
    return;
  let asset = url.pathname;
  if (asset === '/privacy' || asset === '/delete-account') asset += '.html';
  if (!ASSETS.includes(asset)) {
    if (event.request.mode !== 'navigate') return;
    asset = '/index.html';
  }
  async function cached() {
    const cache = await caches.open(CACHE);
    return cache.match(asset);
  }
  // The local preview picks up source edits on reload even when another tab stays open.
  event.respondWith(__PREVIEW__
    ? fetch(event.request).catch(async () => (await cached()) || Response.error())
    : cached().then((hit) => hit || fetch(event.request)));
});
self.addEventListener('push', (event) => {
  if (!event.data) return;
  let p;
  try {
    p = event.data.json();
  } catch {
    return;
  }
  const d = p.data || {},
    n = p.notification || {};
  event.waitUntil(
    (async () => {
      const url = new URL(
        d.url || d.href || p.fcmOptions?.link || p.fcm_options?.link || '/',
        location.origin,
      );
      const active = await localGet('activeScope');
      if (
        url.origin !== location.origin ||
        !active ||
        url.searchParams.get('household') !== active.split(':').at(-1)
      )
        return;
      await self.registration.showNotification(n.title || d.title || 'Family Team Sheet', {
        body: n.body || d.body,
        icon: '/icons/icon-192.png',
        tag: d.tag || d.occurrenceId,
        data: { url: url.href },
      });
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', location.origin);
  if (url.origin !== location.origin) return;
  event.waitUntil(clients.openWindow(url.href));
});
