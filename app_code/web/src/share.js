// Android "Share → Team Sheet": the service worker keeps what was shared (sw.js,
// receiveShare) and opens /?share=<id>. Here it goes into the board's add sheet, and
// "Fill in for me" runs when the phone is online. Nothing is saved until the person
// checks the details and taps Save.
//
// Shared while offline, it stays in the inbox (and the status line says so) until it can be
// read: once online, "Read now" opens it again and reads it. "Dismiss" drops it.

import { set as setBanner } from "./banner.js";

const INBOX = "share-inbox";
const KEEP_DAYS = 7;

export async function takeShare(board, notify) {
  // The demo Android app receives "Share → Team Sheet" itself and hands it over here:
  // {title, text, url, files: [{url, name, type}]}, the files served by the app.
  window.__teamsheetShare = async (payload) => {
    const files = [];
    for (const f of payload?.files || []) {
      try {
        const blob = await (await fetch(f.url)).blob();
        files.push(new File([blob], f.name || "Shared image", { type: f.type || blob.type }));
      } catch {}
    }
    fillSheet(board, notify, payload || {}, files);
  };
  if (window.__pendingShare) window.__teamsheetShare(window.__pendingShare);
  if (!("caches" in window)) return;
  const params = new URLSearchParams(location.search);
  const id = params.get("share");
  if (id) {
    params.delete("share");
    history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : "") + location.hash);
    if (id === "failed") notify("Couldn't receive what you shared. Try sharing it again.");
    else await openShare(board, notify, id);
  }
  await tidyInbox();
  await showWaiting(board, notify);
  window.addEventListener("online", () => showWaiting(board, notify));
}

/** Puts a shared item into the add sheet; reads it at once when online, else keeps it waiting. */
async function openShare(board, notify, id) {
  const cache = await caches.open(INBOX);
  const meta = await readMeta(cache, id);
  if (!meta) return;
  if (board.S.canWrite === false) {
    notify("You can view this board but not add to it.");
    return forget(cache, id);
  }
  const files = [];
  for (const f of meta.files) {
    const r = await cache.match(f.key);
    if (r) files.push(new File([await r.blob()], f.name, { type: f.type || r.headers.get("content-type") || "" }));
  }
  const read = fillSheet(board, notify, meta, files);
  if (read) await forget(cache, id); // it's in the form, being read
  else notify("You're offline. It's in the form, and kept until it can be read.");
  await showWaiting(board, notify);
}

/** Opens the add sheet with what was shared, and reads it when online. Returns whether it read. */
function fillSheet(board, notify, meta, files) {
  if (board.S.canWrite === false) {
    notify("You can view this board but not add to it.");
    return true;
  }
  board.openAdd();
  const text = [meta.title, meta.text, meta.url].filter((v, i, all) => v && all.indexOf(v) === i).join("\n");
  const paste = document.getElementById("a-paste");
  if (paste && text) paste.value = text.slice(0, 8000);
  if (files.length) board.addPending(files);
  else board.renderPend();
  const fill = document.getElementById("a-fill");
  if (!navigator.onLine) return false;
  if (fill && !fill.disabled) fill.click();
  return true;
}

async function showWaiting(board, notify) {
  const cache = await caches.open(INBOX);
  const metas = (await Promise.all((await cache.keys()).filter((r) => r.url.endsWith("/meta")).map((r) => cache.match(r).then((x) => x.json()).catch(() => null))))
    .filter(Boolean)
    .sort((a, b) => a.at.localeCompare(b.at));
  setBanner({
    shares: metas.length,
    onReadShares: metas.length ? () => openShare(board, notify, metas[0].id) : null,
    onDismissShares: metas.length ? async () => (await forget(cache, metas[0].id), showWaiting(board, notify)) : null,
  });
}

async function readMeta(cache, id) {
  const res = await cache.match(`/share-inbox/${id}/meta`);
  return res ? res.json() : null;
}

async function forget(cache, id) {
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith(`/share-inbox/${id}/`)) await cache.delete(req);
  }
}

/** Drop shares that were never read within a week. */
async function tidyInbox() {
  const cache = await caches.open(INBOX);
  const cutoff = Date.now() - KEEP_DAYS * 86400000;
  for (const req of await cache.keys()) {
    if (!req.url.endsWith("/meta")) continue;
    const meta = await (await cache.match(req)).json().catch(() => null);
    if (!meta || Date.parse(meta.at) < cutoff) await forget(cache, meta?.id || new URL(req.url).pathname.split("/")[2]);
  }
}
