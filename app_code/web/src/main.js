// Starts the app: sign-in and household first (or the sample board), then the board itself,
// then the phone features around it (share into the app, links from the widget and
// notifications, the account sheet).

import "./app.css";
import { mode } from "./config.js";
import { registerServiceWorker, set as setBanner, startBanner } from "./banner.js";
import { gateError, hideGate, showGate, showSignIn } from "./gate.js";
import { makeClaude } from "./runtime/shim.js";
import { handleDeepLinks } from "./deeplink.js";
import { takeShare } from "./share.js";
import { setupAccount } from "./account.js";
import { startBoard as runBoard } from "./board/board.js";
import { installBoardCss, withSlots } from "./board/board-css.js";
import demoHousehold from "./demo/household.json";

installBoardCss([]); // the board's look (and colour tokens) before anyone is known
registerServiceWorker();
startBanner();

if (location.pathname === "/widget/link") {
  import("./widget-link.js").then((m) => m.runWidgetLink());
} else if (mode === "demo") {
  startDemo();
} else {
  startFirebase().catch((e) => {
    console.error(e);
    showGate({ title: "Team Sheet", body: "Something went wrong while opening your board." });
    gateError(e?.message || String(e));
  });
}

async function startDemo() {
  const [{ memoryDb }, { offlineSample }, { sampleShiftDays, shiftDates }, { nowIn }, sample] = await Promise.all([
    import("./runtime/memory-db.js"),
    import("./ai.js"),
    import("@teamsheet/shared/sample"),
    import("@teamsheet/shared/time"),
    import("../.generated/sample-db.json"),
  ]);
  const today = nowIn(Intl.DateTimeFormat().resolvedOptions().timeZone).slice(0, 10);
  let data = shiftDates(sample.default, sampleShiftDays(today));
  let house = demoHousehold;
  // Tests can try the sample board with another family (tests/e2e/families.spec.js).
  if (typeof window.__demoSetup === "function") ({ house, data } = window.__demoSetup({ house: structuredClone(house), data }));
  const board = startBoard(makeClaude({ db: memoryDb(data), canWrite: true, sample: offlineSample(notify) }), house);
  setBanner({ note: "Sample board · nothing is saved" });
  afterBoard(board, { mode: "demo" });
}

async function startFirebase() {
  const fb = await import("./firebase.js");
  const user = await fb.currentUser();
  if (!user) {
    showSignIn(async () => {
      const u = await fb.signInWithGoogle(); // a redirect leaves the page; a popup returns the user
      if (u) await openBoard(fb, u);
    });
    return;
  }
  await openBoard(fb, user);
}

async function openBoard(fb, user) {
  showGate({ title: "Team Sheet", body: "Opening your board…", busy: true });
  const [{ ensureHousehold }, { familyDb }, { serverSample }, push] = await Promise.all([
    import("./household.js"),
    import("./runtime/firestore-db.js"),
    import("./ai.js"),
    import("./push.js"),
  ]);
  let household;
  try {
    household = await ensureHousehold(fb.db, user, (status) => showGate({ title: "Team Sheet", body: status, busy: true }));
  } catch (e) {
    if (e?.code === "unavailable" || !navigator.onLine) {
      showGate({ title: "You're offline", body: "Connect to the internet once to set up Team Sheet on this phone." });
      window.addEventListener("online", () => location.reload(), { once: true });
      return;
    }
    throw e;
  }
  const canWrite = household.role === "owner" || household.role === "adult";
  const db = familyDb(fb.db, household.fid, user.uid);
  const board = startBoard(makeClaude({ db, canWrite, sample: serverSample(fb.call("readMessage"), notify) }), household.house);
  hideGate();
  window.addEventListener("teamsheet:write-error", (e) =>
    notify(e.detail?.code === "invalid_argument" ? "A change couldn't be saved: you can view this board but not change it." : "A change couldn't be saved."),
  );
  afterBoard(board, {
    mode: "firebase",
    user,
    household,
    pushPermission: push.pushPermission,
    enablePush: () => push.enablePush(fb, user),
    sendTestPush: async () => (await fb.call("sendTestPush")({})).data,
    signOut: fb.signOutAndForget,
  });
}

/** Starts the board for one household: its people's colours first, then the board itself. */
function startBoard(claude, house) {
  const people = withSlots(house.people);
  installBoardCss(people);
  window.__board = runBoard(claude, { ...house, people });
  return window.__board;
}

function afterBoard(board, ctx) {
  setupAccount(board, ctx);
  handleDeepLinks(board);
  takeShare(board, notify).catch((e) => console.error("share", e));
}

function notify(message) {
  if (window.__board) window.__board.toast(message);
}
