// /widget/link: opened by the Android widget (in a Chrome tab, so the person is already
// signed in). It asks the server for a one-time code and hands it back to the app,
// which swaps it for the widget's own read-only key. No board is loaded here.

import { androidPackage, mode } from "./config.js";
import { gateError, showGate, showSignIn } from "./gate.js";

export async function runWidgetLink() {
  if (mode !== "firebase") {
    showGate({ title: "Connect the widget", body: "The widget needs an account. This build runs the sample board only." });
    return;
  }
  const fb = await import("./firebase.js");
  const user = await fb.currentUser();
  if (!user) {
    showSignIn(async () => {
      await fb.signInWithGoogle();
      await issue(fb);
    });
    return;
  }
  await issue(fb);
}

async function issue(fb) {
  showGate({ title: "Connect the widget", body: "Getting a code…", busy: true });
  try {
    const { data } = await fb.call("createWidgetCode")({});
    const back = `intent://widget-pair?code=${encodeURIComponent(data.code)}#Intent;scheme=teamsheet;package=${androidPackage};end`;
    showGate({
      title: "Connect the widget",
      body:
        "The widget will show your household's next commitments. It can only read the schedule, and you can disconnect it at any time." +
        `<br><br>Code: <b class="fts-code">${data.code}</b> (valid for 10 minutes)`,
      action: { label: "Connect", onClick: () => location.assign(back) },
    });
  } catch (e) {
    showGate({ title: "Connect the widget", body: "Couldn't get a code." });
    gateError(e?.message || "Check your connection and try again.");
  }
}
