// The worker claims this page after saving all files needed to open the agenda.
export function prepareOfflineLaunch(changed) {
  const workers = navigator.serviceWorker;
  if (!workers) { changed('unavailable'); return; }
  function controlled() {
    if (!workers.controller) return;
    changed('ready');
    if (navigator.onLine) workers.controller.postMessage({type: 'warm-offline-extras'});
  }
  async function register() {
    controlled();
    if (!workers.controller) changed(navigator.onLine ? 'preparing' : 'unavailable');
    try {
      const registration = await workers.register('/sw.js', {type: 'module'});
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'redundant' && !workers.controller) changed('unavailable');
      });
    } catch {
      if (!workers.controller) changed('unavailable');
    }
  }
  workers.addEventListener('controllerchange', controlled);
  window.addEventListener('online', register);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !workers.controller && navigator.onLine) void register();
  });
  void register();
}

export function keepDeviceStorage() {
  // Chrome decides whether this origin qualifies for protection from storage pressure.
  void navigator.storage?.persist?.().catch(() => {});
}
