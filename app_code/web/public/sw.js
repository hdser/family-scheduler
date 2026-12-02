/* Team Sheet service worker.
 * - Offline: the page shell is cached on every visit (network first), build assets
 *   are cached for good (their names change with every build), fonts and icons are
 *   served from cache while being refreshed. Data comes from Firestore's own offline
 *   cache, not from here. /api/ is never cached.
 * - Share into the app: Android "Share → Team Sheet" POSTs to /share; the text and
 *   images are kept in a cache until the page has opened them in the add sheet.
 * - Notifications: shows pushes sent through Firebase Cloud Messaging and opens the
 *   event they are about when tapped.
 * A new version waits until the page asks it to take over (after "Reload"). */

const VERSION = "v1";
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;
const STATIC = `static-${VERSION}`;
const INBOX = "share-inbox"; // kept across versions so a pending share survives an update
const KEEP = [SHELL, ASSETS, STATIC, INBOX];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png"])).catch(() => {}),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (!KEEP.includes(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === "POST" && url.origin === location.origin && url.pathname === "/share") {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== "GET") return;
  if (url.origin === location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/__/")) return;
    if (req.mode === "navigate") event.respondWith(networkFirst(req));
    else if (url.pathname.startsWith("/assets/")) event.respondWith(cacheFirst(req, ASSETS));
    else event.respondWith(staleWhileRevalidate(req, STATIC));
  } else if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidate(req, STATIC));
  }
});

// The privacy and terms pages are pages of their own; every other route serves the app.
const OWN_PAGE = /^\/(privacy|terms)\.html$/;

async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  const key = OWN_PAGE.test(new URL(req.url).pathname) ? req : "/";
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch {
    return (await cache.match(key)) || new Response("You're offline and the app isn't cached yet.", { status: 503 });
  }
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

async function staleWhileRevalidate(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  const fresh = fetch(req)
    .then((res) => {
      if (res.ok || res.type === "opaque") cache.put(req, res.clone());
      return res;
    })
    .catch(() => hit);
  return hit || fresh;
}

/* ---------- share into the app ---------- */

async function receiveShare(req) {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  try {
    const form = await req.formData();
    const cache = await caches.open(INBOX);
    const files = [];
    let n = 0;
    for (const f of form.getAll("media")) {
      if (!(f instanceof File) || !f.size) continue;
      const key = `/share-inbox/${id}/${n++}`;
      await cache.put(key, new Response(f, { headers: { "content-type": f.type || "application/octet-stream" } }));
      files.push({ key, name: f.name || `Shared image ${n}`, type: f.type });
    }
    const meta = {
      id,
      at: new Date().toISOString(),
      title: String(form.get("title") || ""),
      text: String(form.get("text") || ""),
      url: String(form.get("url") || ""),
      files,
    };
    await cache.put(`/share-inbox/${id}/meta`, new Response(JSON.stringify(meta), { headers: { "content-type": "application/json" } }));
    return Response.redirect(`/?share=${id}`, 303);
  } catch {
    return Response.redirect("/?share=failed", 303);
  }
}

/* ---------- notifications ---------- */

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { data: { title: "Team Sheet", body: event.data && event.data.text() } };
  }
  // Messages are sent as data only (see functions/src/push.js), so this worker draws them.
  const d = payload.data || payload.notification || {};
  const title = d.title || "Team Sheet";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: d.body || "",
      tag: d.tag || undefined,
      renotify: Boolean(d.tag),
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      data: { url: d.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", location.origin).href;
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = all.find((c) => new URL(c.url).origin === location.origin);
      if (open) {
        await open.focus();
        open.postMessage({ type: "open-url", url: target });
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
