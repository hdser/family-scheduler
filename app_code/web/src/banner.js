// One small status line: a new version ready; offline, with what is waiting; changes still
// syncing; shared screenshots waiting to be read; or the sample-board note.
// "Changes" are edits saved on this phone that the server doesn't have yet; "shared" are
// screenshots and messages shared into the app that need a connection to be read.

const state = { offline: !navigator.onLine, update: null, note: "", pending: 0, shares: 0, onReadShares: null, onDismissShares: null, review: 0, onReview: null };
let el;

export function startBanner() {
  el = document.getElementById("fts-banner");
  window.addEventListener("online", () => set({ offline: false }));
  window.addEventListener("offline", () => set({ offline: true }));
  window.addEventListener("teamsheet:pending", (e) => set({ pending: e.detail }));
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-reload]") && state.update) {
      state.update.postMessage("skip-waiting");
    }
    if (e.target.closest("[data-read-shares]") && state.onReadShares) state.onReadShares();
    if (e.target.closest("[data-dismiss-shares]") && state.onDismissShares) state.onDismissShares();
    if (e.target.closest("[data-review]") && state.onReview) state.onReview();
  });
  render();
}

export function set(patch) {
  Object.assign(state, patch);
  render();
}

function render() {
  if (!el) return;
  let html = "";
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  if (state.update) html = 'A new version is ready. <button type="button" data-reload>Reload</button>';
  else if (state.offline) {
    const parts = ["Offline"];
    parts.push(state.pending ? `${n(state.pending, "change", "changes")} waiting to sync` : "changes sync when you're back");
    if (state.shares) parts.push(`${n(state.shares, "shared item", "shared items")} to read later`);
    html = parts.join(" · ");
  } else if (state.shares) {
    html = `${n(state.shares, "shared item", "shared items")} waiting <button type="button" data-read-shares>Read now</button><button type="button" data-dismiss-shares>Dismiss</button>`;
  } else if (state.review) {
    html = `${n(state.review, "thing", "things")} from email to check <button type="button" data-review>Review</button>`;
  } else if (state.pending) html = `Syncing ${n(state.pending, "change", "changes")}…`;
  else if (state.note) html = state.note;
  el.innerHTML = html;
  el.hidden = !html;
}

/** Registers the service worker and offers "Reload" when a new version is waiting. */
export function registerServiceWorker() {
  // Not in dev, and not in the demo Android app (its files are in the app already).
  if (!("serviceWorker" in navigator) || import.meta.env.DEV || window.TeamSheetNative) return;
  navigator.serviceWorker.register("/sw.js").then((reg) => {
    const offer = (worker) => worker && navigator.serviceWorker.controller && set({ update: worker });
    offer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const worker = reg.installing;
      worker?.addEventListener("statechange", () => worker.state === "installed" && offer(worker));
    });
  });
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!reloading && state.update) {
      reloading = true;
      location.reload();
    }
  });
}
