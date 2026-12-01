// Links into the board, used by the widget, notifications and app shortcuts:
//   #event=<event id>          open that event
//   #routine=<routine id>@<date>  open that weekly session on that date
//   #add                        open the add sheet
// The board's own hashes (#overview, #cal, #todos, …) are left to the board.

export function handleDeepLinks(board) {
  const go = () => {
    const h = decodeURIComponent(location.hash.slice(1));
    let m;
    if ((m = /^event=(.+)$/.exec(h))) whenLoaded(board, "events", () => board.openEvent(m[1]));
    else if ((m = /^routine=(.+)@(\d{4}-\d{2}-\d{2})$/.exec(h))) whenLoaded(board, "routine", () => board.openRoutine(m[1], m[2]));
    else if (h === "add") whenLoaded(board, "clubs", () => board.S.canWrite !== false && board.openAdd());
  };
  window.addEventListener("hashchange", go);
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if (e.data?.type === "open-url") {
      const target = new URL(e.data.url);
      if (target.hash && target.hash !== location.hash) location.hash = target.hash;
      else go();
    }
  });
  go();
}

function clearHash() {
  history.replaceState(null, "", location.pathname + location.search);
}

// The board shows its loading skeleton until these have arrived (board: render(), "allLoaded"),
// and can only open an item after that.
const BOARD_DATA = ["events", "todos", "routine", "clubs", "meta"];

function whenLoaded(board, _collection, open) {
  clearHash();
  const started = Date.now();
  const tick = () => {
    if (BOARD_DATA.every((k) => board.S.loaded?.[k])) setTimeout(open, 0);
    else if (Date.now() - started < 15000) setTimeout(tick, 150);
  };
  tick();
}
