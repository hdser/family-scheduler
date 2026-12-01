// Android "Share → Team Sheet": the service worker keeps what was shared (sw.js,
// receiveShare) and opens /?share=<id>. Here it goes into the board's add sheet, and
// "Fill in for me" runs when the phone is online. Nothing is saved until the person
// checks the details and taps Save.

const INBOX = "share-inbox";
const KEEP_DAYS = 7;

export async function takeShare(board, notify) {
  const params = new URLSearchParams(location.search);
  const id = params.get("share");
  if (!id) return tidyInbox();
  params.delete("share");
  history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : "") + location.hash);
  if (id === "failed") return notify("Couldn't receive what you shared. Try sharing it again.");
  if (!("caches" in window)) return;

  const cache = await caches.open(INBOX);
  const metaRes = await cache.match(`/share-inbox/${id}/meta`);
  if (!metaRes) return;
  const meta = await metaRes.json();
  const files = [];
  for (const f of meta.files) {
    const r = await cache.match(f.key);
    if (r) files.push(new File([await r.blob()], f.name, { type: f.type || r.headers.get("content-type") || "" }));
  }

  if (board.S.canWrite === false) {
    notify("You can view this board but not add to it.");
  } else {
    board.openAdd();
    const text = [meta.title, meta.text, meta.url].filter((v, i, all) => v && all.indexOf(v) === i).join("\n");
    const paste = document.getElementById("a-paste");
    if (paste && text) paste.value = text.slice(0, 8000);
    if (files.length) board.addPending(files);
    else board.renderPend();
    const fill = document.getElementById("a-fill");
    if (fill && !fill.disabled && navigator.onLine) fill.click();
    else if (!navigator.onLine) notify("You're offline. It's in the form; tap Fill in for me when you're back online.");
  }
  await forget(cache, id);
}

async function forget(cache, id) {
  for (const req of await cache.keys()) {
    if (new URL(req.url).pathname.startsWith(`/share-inbox/${id}/`)) await cache.delete(req);
  }
}

/** Drop shares that were never opened (for example, the person was signed out). */
async function tidyInbox() {
  if (!("caches" in window)) return;
  const cache = await caches.open(INBOX);
  const cutoff = Date.now() - KEEP_DAYS * 86400000;
  for (const req of await cache.keys()) {
    if (!req.url.endsWith("/meta")) continue;
    const meta = await (await cache.match(req)).json().catch(() => null);
    if (!meta || Date.parse(meta.at) < cutoff) await forget(cache, meta?.id || new URL(req.url).pathname.split("/")[2]);
  }
}
