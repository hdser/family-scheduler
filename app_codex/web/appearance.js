// Runs in the document head so the calendar and privacy notice use the same first paint.
(() => {
  const key = 'team-sheet-theme';
  const root = document.documentElement;
  function apply(value) {
    if (value === 'light' || value === 'dark') root.dataset.theme = value;
    else delete root.dataset.theme;
    const color = getComputedStyle(root).getPropertyValue('--bg').trim();
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = color;
    const picker = document.querySelector('select[name="theme"]');
    if (picker) picker.value = root.dataset.theme || 'auto';
  }
  function restore() {
    let value;
    try { value = localStorage.getItem(key); } catch { /* Device appearance is the fallback. */ }
    apply(value);
  }
  restore();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => apply(root.dataset.theme));
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
  document.addEventListener('change', event => {
    if (!event.target.matches?.('select[name="theme"]')) return;
    const value = event.target.value;
    apply(value);
    try { localStorage.setItem(key, value); } catch { /* Keep the choice for this page. */ }
  });
})();
