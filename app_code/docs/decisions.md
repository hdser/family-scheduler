# App decisions

Newest first. Each entry says what was decided and why. The board's own decisions are in
`../../docs/decisions.md`.

## 2026-12-01: Firestore port 8085 for the emulators
Port 8080 is often taken on a development machine (here by an SSH tunnel). The web app's
emulator settings and `firebase.json` use 8085.

## 2026-12-01: The widget has its own key, paired with a one-time code
The Android app can't read the web app's sign-in or storage (they belong to Chrome). The
widget's setup opens `/widget/link` in a Chrome tab, where the person is signed in; the
page gets a one-time code (10 minutes, single use) and hands it back through
`teamsheet://widget-pair`. The app swaps it for a random key that can only read that
household's agenda. Only a hash of the key is stored on the server; removing the last
widget, or "Disconnect", deletes it. A typed code works too, in case the hand-back doesn't.

## 2026-12-01: The widget feed is worked out on the server
The widget gets a ready list (who, what, when, meet time, link) from `/api/widget/agenda`,
so no scheduling rules exist in Kotlin. The server uses `shared/plan.js`, a port of
`scripts/calendar_plan.py` that is tested against it, so the widget, reminders and
calendar feeds agree. It reads only events from two weeks back onwards, not the whole
collection.

## 2026-12-01: Notifications are data messages drawn by the service worker
The server sends data only (title, body, link, tag). The web app's service worker shows
them and opens the link when tapped; inside the Android app they appear as the app's own
notifications. One format everywhere, and a tap always opens the right item.

## 2026-12-01: Reading messages runs on the server, capped per household
The board's "Fill in from a message" and timetable import now call `readMessage`, which
calls Claude with the household's key kept on the server. Structured output in the shape
the board already expects. Each household gets 40 reads a month by default
(`AI_MONTHLY_LIMIT`); a read counts when attempted and is given back if no answer came.
Token counts (never content) are added up per household and month to measure real cost.
While the board still writes the prompt (step 1), only `AI_ALLOWED_EMAILS` may use it.

## 2026-12-01: Step 1 runs the board unchanged, through a stand-in runtime
The board expects the claude.ai artifact runtime (`window.claude.use("db" | "user" |
"sample" | "downloads")`). `web/src/runtime/shim.js` provides the same surface backed by
Firestore, so the 2,500-line board runs unchanged while the phone experience is proven.
`prepare.mjs` renders it with the fictional example config and adds one hook
(`window.__board`) for share, links and settings. Step 2 replaces this with a module split.

## 2026-12-01: An installable web app in a thin Android package, on Firebase
Replaces the board's 2026-10-10 "no PWA" decision for the phone app. The board's screens
are reused, not rewritten. Firebase was chosen because Firestore's listeners and field
updates match what the board already does, and it keeps edits made offline. The Android
package is a Trusted Web Activity plus a Kotlin widget; Capacitor is the fallback if the
first device trial finds a blocker.
