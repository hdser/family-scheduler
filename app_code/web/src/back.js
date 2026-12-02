// Android's back gesture closes an open sheet instead of leaving the app: opening a sheet
// adds a history entry, going back closes it, and closing it any other way removes the entry.

export function closeSheetsOnBack(board) {
  const root = document.getElementById("drawerRoot");
  let entry = false; // a history entry belongs to the open sheet
  let leaving = false; // we're removing that entry ourselves

  new MutationObserver(() => {
    const open = Boolean(root.firstChild);
    if (open && !entry) {
      history.pushState({ sheet: true }, "", location.href);
      entry = true;
    } else if (!open && entry) {
      entry = false;
      if (history.state?.sheet) {
        leaving = true;
        history.back();
      }
    }
  }).observe(root, { childList: true });

  window.addEventListener("popstate", () => {
    if (leaving) {
      leaving = false;
      return;
    }
    if (entry) {
      entry = false;
      board.closeDrawer();
    }
  });
}
