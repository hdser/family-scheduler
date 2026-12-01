// One small status line: offline, a new version ready, or the sample-board note.

const state = { offline: !navigator.onLine, update: null, note: "" };
let el;

export function startBanner() {
  el = document.getElementById("fts-banner");
  window.addEventListener("online", () => set({ offline: false }));
  window.addEventListener("offline", () => set({ offline: true }));
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-reload]") && state.update) {
      state.update.postMessage("skip-waiting");
    }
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
  if (state.update) html = 'A new version is ready. <button type="button" data-reload>Reload</button>';
  else if (state.offline) html = "Offline · changes sync when you're back";
  else if (state.note) html = state.note;
  el.innerHTML = html;
  el.hidden = !html;
}

/** Registers the service worker and offers "Reload" when a new version is waiting. */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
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
