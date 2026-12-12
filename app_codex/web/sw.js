import { localGet, pruneDrafts, saveDraft } from './local.js';
import { historyKey, notificationHistory } from './notification-history.js';
import { sharedInput } from './email-share.js';
// Lists and version are generated from the built client on every production build.
const CACHE = 'team-sheet-__BUILD_ID__';
const ASSETS = __PRECACHE_ASSETS__;
// Large feature packs can finish after the calendar is already usable offline.
const extras = ASSETS.filter(path => path.startsWith('/ocr/') || path === '/club-crests.json' ||
  path.startsWith('/chunks/club-crests-'));
const shell = ASSETS.filter(path => !extras.includes(path));
const SHELL_CLIENTS = '/.team-sheet-shell-clients';

let warming;
function warmExtras() {
  if (!warming) warming = (async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(extras.map(async path => {
      if (!await cache.match(path)) await cache.add(new Request(path, {cache: 'reload'}));
    }));
  })().finally(() => { warming = null; });
  return warming;
}

async function olderShells() {
  return (await caches.keys()).filter((name) => name !== CACHE && /^team-sheet-[a-f0-9]{16}$/.test(name));
}

// An open editor may still import a chunk from the release that created its document.
// Remember those windows across worker restarts and subsequent updates.
async function retireUnusedShells(activating) {
  const names = await olderShells();
  if (!names.length) return;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const openIds = new Set(windows.map((client) => client.id));
  for (const name of names) {
    const cache = await caches.open(name);
    const record = await cache.match(SHELL_CLIENTS);
    if (record) {
      if ((await record.json()).some((id) => openIds.has(id))) continue;
    } else {
      // On navigation a newly installing worker can already have opened its own cache.
      if (!activating) continue;
      if (openIds.size) {
        await cache.put(SHELL_CLIENTS, Response.json([...openIds]));
        continue;
      }
    }
    // A rollback may be filling an already marked cache under its original name.
    const registration = self.registration;
    if (!activating && (registration.installing || registration.waiting || registration.active?.state === 'activating')) return;
    await caches.delete(name);
  }
}

async function oldChunk(request) {
  for (const name of await olderShells()) {
    const hit = await caches.match(request, { cacheName: name });
    if (hit) return hit;
  }
  return fetch(request);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Stable URLs such as /main.js can still be fresh in the previous release's HTTP cache.
    await cache.addAll(shell.map((path) => new Request(path, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      // A rollback can make an earlier release current again. Its next retirement
      // must capture the windows using this activation.
      const current = await caches.open(CACHE);
      await current.delete(SHELL_CLIENTS);
      await pruneDrafts().catch(() => {});
      await retireUnusedShells(true);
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
          const id = await saveDraft(sharedInput(form));
          return Response.redirect(location.origin + '/?share=' + encodeURIComponent(id), 303);
        } catch {
          return Response.redirect(location.origin + '/?shareError=1', 303);
        }
      })(),
    );
    return;
  }
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/__/'))
    return;
  if (event.request.mode === 'navigate') event.waitUntil(retireUnusedShells(false));
  let asset = url.pathname;
  if (asset === '/privacy' || asset === '/delete-account') asset += '.html';
  if (!ASSETS.includes(asset)) {
    if (event.request.destination === 'script' && /^\/chunks\/[\w.-]+-[A-Z0-9]{8}\.js$/.test(asset)) {
      event.respondWith(oldChunk(event.request));
      return;
    }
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
      const title = n.title || d.title || 'Samdag', detail = n.body || d.body || '';
      const task = url.searchParams.get('task'), id = task || url.searchParams.get('event');
      const batch = {id:'push:' + (d.tag || p.messageId || crypto.randomUUID()),at:Date.now(),count:1,
        lines:[{title,detail,...(id ? {id,group:task ? 'todos' : 'events',reminder:true} : {})}]};
      await self.registration.showNotification(title, {
        body: n.body || d.body,
        icon: '/icons/samdag-192.png',
        tag: d.tag || d.occurrenceId,
        data: { url: url.href },
      });
      // Only a trusted browser has a history record. Open untrusted windows keep reminders in memory.
      await notificationHistory(historyKey(active),batch).catch(() => {});
      for (const client of await clients.matchAll({type:'window'}))
        client.postMessage({type:'received-reminder',scope:active,batch});
    })(),
  );
});
self.addEventListener('message', event => {
  const m = event.data;
  if (m?.type === 'warm-offline-extras' && event.source?.id) {
    event.waitUntil(warmExtras());
    return;
  }
  if (m?.type !== 'schedule-update' || !event.source?.id) return;
  event.waitUntil((async () => {
    const active = await localGet('activeScope');
    if (!active || active !== m.scope || !await localGet('update-alerts:' + active)) return;
    await self.registration.showNotification(m.title,{
      body:m.body,tag:'kinday-updates',icon:'/icons/samdag-192.png',
      data:{update:m.id,scope:active,client:event.source.id,url:'/?notifications=1'},
    });
  })());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data;
  if (data?.update && data.client) {
    event.waitUntil((async () => {
      if (data.scope && await localGet('activeScope') !== data.scope) return;
      const source = await clients.get(data.client);
      if (!source) return clients.openWindow('/?notifications=1');
      await source.focus();
      source.postMessage({type:'open-schedule-updates',id:data.update,scope:data.scope});
    })());
    return;
  }
  const url = new URL(event.notification.data?.url || '/', location.origin);
  if (url.origin !== location.origin) return;
  event.waitUntil(clients.openWindow(url.href));
});
