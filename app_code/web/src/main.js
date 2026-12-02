// Starts the app: sign-in and household first (or the sample board), then the board itself,
// then the phone features around it (share into the app, links from the widget and
// notifications, the account sheet).

import "./app.css";
import { mode, native } from "./config.js";
import { registerServiceWorker, set as setBanner, startBanner } from "./banner.js";
import { gateError, hideGate, showGate, showSignIn } from "./gate.js";
import { makeClaude } from "./runtime/shim.js";
import { handleDeepLinks } from "./deeplink.js";
import { closeSheetsOnBack } from "./back.js";
import { takeShare } from "./share.js";
import { accountLabel, setupAccount } from "./account.js";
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
  // In the demo Android app, edits stay on the phone and the Today widget gets the agenda.
  const db = memoryDb(data, native ? { persistKey: DEMO_KEY, onChange: (all) => feedWidget(house, all) } : {});
  const board = startBoard(makeClaude({ db, canWrite: true, sample: offlineSample(notify) }), house);
  setBanner({ note: native ? "Sample family · edits stay on this phone" : "Sample board · nothing is saved" });
  afterBoard(board, { mode: "demo", native: Boolean(native), resetDemo: () => (localStorage.removeItem(DEMO_KEY), location.reload()) });
}

// An invitation link (/?invite=CODE) is kept through sign-in, which may leave the page.
const INVITE_KEY = "teamsheet-invite";
function pendingInvite() {
  const params = new URLSearchParams(location.search);
  const code = params.get("invite");
  if (code) {
    try {
      sessionStorage.setItem(INVITE_KEY, code);
    } catch {}
    params.delete("invite");
    history.replaceState(null, "", location.pathname + (params.size ? `?${params}` : "") + location.hash);
  }
  try {
    return code || sessionStorage.getItem(INVITE_KEY);
  } catch {
    return code;
  }
}

const DEMO_KEY = "teamsheet-demo-v1";

/** The demo app's widget reads what the page hands it (the connected app's widget asks the server). */
async function feedWidget(house, all) {
  if (!native?.saveAgenda) return;
  const { widgetFeed } = await import("@teamsheet/shared/widget-feed");
  const list = (col) => Object.entries(all[col] || {}).map(([id, v]) => ({ id, ...v }));
  const feed = widgetFeed({ family: { name: house.name, timezone: house.timezone }, events: list("events"), routine: list("routine"), people: house.people || [] });
  try {
    native.saveAgenda(JSON.stringify(feed));
  } catch {}
}

async function startFirebase() {
  const fb = await import("./firebase.js");
  const invite = pendingInvite();
  const user = await fb.currentUser();
  if (!user) {
    showSignIn(
      async () => {
        const u = await fb.signInWithGoogle(); // a redirect leaves the page; a popup returns the user
        if (u) await openBoard(fb, u);
      },
      invite ? "You've been invited to a family's Team Sheet. Sign in to join." : undefined,
    );
    return;
  }
  await openBoard(fb, user);
}

async function openBoard(fb, user) {
  showGate({ title: "Team Sheet", body: "Opening your board…", busy: true });
  const [hh, { familyDb }, { serverSample }, push] = await Promise.all([
    import("./household.js"),
    import("./runtime/firestore-db.js"),
    import("./ai.js"),
    import("./push.js"),
  ]);
  let household;
  let fresh = false;
  try {
    const invite = pendingInvite();
    if (invite) {
      showGate({ title: "Team Sheet", body: "Joining the family…", busy: true });
      try {
        await fb.call("acceptInvite")({ code: invite });
      } catch (e) {
        await new Promise((resolve) =>
          showGate({
            title: "Couldn't join",
            body: e?.message || "This invitation didn't work. Ask for a new link.",
            action: { label: "Continue", onClick: resolve },
          }),
        );
      } finally {
        try {
          sessionStorage.removeItem(INVITE_KEY);
        } catch {}
      }
    }
    household = await hh.findHousehold(fb.db, user);
    if (!household) {
      const { askForHousehold } = await import("./onboarding.js");
      const answer = await askForHousehold(user);
      showGate({ title: "Team Sheet", body: "Setting up your board…", busy: true });
      household = answer.sample ? await hh.createSampleHousehold(fb.db, user) : await hh.createHousehold(fb.db, user, answer);
      fresh = !answer.sample;
    }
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
  const board = startBoard(makeClaude({ db, canWrite, sample: serverSample(fb.call("readMessage"), notify) }), { ...household.house, me: { personId: household.personId, name: String(user.displayName || "").split(" ")[0] || user.email } }, user);
  hideGate();
  window.addEventListener("teamsheet:write-error", (e) =>
    notify(e.detail?.code === "invalid_argument" ? "A change couldn't be saved: you can view this board but not change it." : "A change couldn't be saved."),
  );
  let notifyPrefs = {}; // the parent's reminder and change-alert switches
  try {
    const { doc, getDoc } = await import("firebase/firestore");
    notifyPrefs = (await getDoc(doc(fb.db, "users", user.uid))).get("notify") || {};
  } catch {}
  const ctx = {
    mode: "firebase",
    fb,
    user,
    household,
    notify: notifyPrefs,
    pushPermission: push.pushPermission,
    enablePush: () => push.enablePush(fb, user),
    sendTestPush: async () => (await fb.call("sendTestPush")({})).data,
    signOut: fb.signOutAndForget,
    forget: fb.forgetHere,
  };
  afterBoard(board, ctx);
  import("./review.js").then((m) => m.watchReview(board, ctx));
  if (fresh) firstSteps(board, ctx);
}

// A new household: open the add sheet for the first event, and only once something is on
// the board suggest reminders and inviting the other parent.
async function firstSteps(board, ctx) {
  const { offerNextSteps } = await import("./account.js");
  setTimeout(() => {
    board.openAdd();
    notify("Add your first event: paste a message, add a screenshot, or fill in the form.");
  }, 400);
  const timer = setInterval(() => {
    if (board.S.events.length) {
      clearInterval(timer);
      setTimeout(() => offerNextSteps(board, ctx), 1500);
    }
  }, 1000);
}

/** Starts the board for one household: its people's colours first, then the board itself. */
let openSettings = () => {};
function startBoard(claude, house, user = null) {
  const people = withSlots(house.people);
  installBoardCss(people);
  window.__board = runBoard(claude, { ...house, people, account: accountLabel(user), onAccount: () => openSettings() });
  return window.__board;
}

function afterBoard(board, ctx) {
  openSettings = setupAccount(board, ctx);
  board.render(); // now with the account button
  closeSheetsOnBack(board);
  handleDeepLinks(board);
  takeShare(board, notify).catch((e) => console.error("share", e));
}

function notify(message) {
  if (window.__board) window.__board.toast(message);
}
