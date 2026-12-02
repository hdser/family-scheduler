# App decisions

Newest first. Each entry says what was decided and why. The board's own decisions are in
`../../docs/decisions.md`.

## 2026-12-02: Your data, importing the old board, and the pages a public app needs
- **Download** (owners and parents): one JSON file with everything kept about the household.
  Secrets (feed links, widget keys) and account ids are left out. The same file restores the
  household through `tools/migrate/`, and a test runs export → delete → import and compares
  the boards.
- **Delete the household** (owner only, typing its name): the board and everything the server
  keeps for it elsewhere (address, invitations, widget codes and keys, reminders, usage).
- **Delete my account** (anyone): first it says what happens to each household, then it does
  it. A household you own passes to the parent who joined first. Viewers can't take one over,
  so with no other parent it is deleted. Member records now carry `uid`, so an account's
  households can be found. Older records are found through the household the person opens.
- **Import** (`tools/migrate/import.mjs`): the old board's ArtifactData dump plus
  `private/family.json`, with ids kept. It checks that everyone the data names is a person on
  the board before writing, and reads back the counts after. Imported events are stamped as
  the owner's, so the import doesn't send them "New: …" notes. `--into` replaces an existing
  household's board, for re-importing during the trial run.
- **Joining an imported board**: an invited parent becomes the unclaimed adult with their first
  name, instead of a second copy of themselves.
- **Privacy and terms** are pages of their own (`web/privacy.html`, `terms.html`), filled with
  the operator's name and address at build time. They are linked from sign-in and Settings,
  and `/privacy.html#delete` serves as Google Play's account-deletion link. They are a
  plain-language draft to be reviewed, not legal advice. The service worker now caches them
  under their own address, not as the app's start page.
- **App Check** is ready but off: the page sends tokens when `VITE_APPCHECK_SITE_KEY` is set,
  and `APP_CHECK=true` makes the callables require them. `/api` keeps its own keys.

## 2026-12-01: Email intake replaces the Gmail task, with "Needs review"
Each household gets a private address (`<name>-<random>@<INBOUND_DOMAIN>`, replaceable in
Settings). A Cloudflare Email Worker posts each message, signed (HMAC-SHA256 with a shared
secret), to `/api/intake`; unknown addresses are refused at the door. The rules the Gmail task
followed in prose (`tasks/gmail-sync.md`) are code in `functions/src/intake.js`: one reading
per Message-ID, merge-only updates, never writing what parents set on the board, a reply
to-do for a reply deadline, the inbox log. Claude only reads (text, screenshots and PDFs, which
the Gmail task couldn't), next to the household's upcoming events, and returns add / update
(which event) / cancel (which event) with whether it is certain. An item goes straight on the
board only when it is from a parent or a trusted sender, certain, has a clear date and child,
and adds or updates an event a parent didn't add by hand; an "add" that matches an existing
event by the board's own rule (`shared/match.js`) becomes an update. Cancellations, unclear
items and other senders wait under "From email" for a parent to apply or dismiss. Changed
events keep a short `history`. The email is never stored. Gmail's forwarding confirmation is
caught and shown in Settings, so a parent can confirm without opening that mailbox. Email reads
count against the household's monthly cap; when it is used up the email waits as "not read".
In the local emulators a stand-in answers instead of Claude (`claude-stand-in.js`), so the
whole flow, and "Fill in", can be tried and tested without an API key.

## 2026-12-01: Reminders and change alerts come from the server
Reminders are planned from the same agenda as the widget and feeds (`shared/reminders.js`),
with the board's calendar-sync timings: matches, cups and parties at 19:00 the evening before
and an hour before (the meeting time when there is one); trainings an hour before; all-day
events at 18:00 the evening before; an unanswered reply deadline at 18:00 the day before.
Any change to a household's events, weekly sessions or people re-plans its reminders
(`onBoardWrite`), so a moved meeting time moves the reminder and a cancelled event loses its
own; a 6-hourly job brings weekly sessions into the 8-day window. A 5-minute job sends what
is due and drops anything more than 2 hours late (an offline phone shouldn't get yesterday's
reminder). A changed, cancelled or newly arrived event (from email; not one a parent added
themself) alerts the other parents, never its author, and waits for 07:00 during quiet hours
(21:00–07:00) unless it is about today. Parents can turn reminders or change alerts off in
Settings; viewers get nothing unless they turn it on.

## 2026-12-01: Private calendar links instead of writing to Google Calendar
Calendar apps subscribe to a private link per household (`/api/ics/<fid>.<secret>.ics`,
only a hash of the secret stored; "Stop sharing" ends it). The family feed uses the same
rules as the widget (`shared/plan.js`): events from a week back to 90 days ahead, weekly
sessions 3 weeks ahead, starting at the meeting time, with the meeting time and notes in the
description and a link back into the app. A work feed shows one adult's shifts, one block
per working day (`workBlocks`, as the old calendar sync merged them), so that parent can
have work alerts on their own calendar. Times are written in UTC from the household's wall
clock and zone, which keeps them right across daylight saving without time zone tables in
the file. Feeds carry no reminders (calendar apps ignore them in subscriptions); the app
sends its own. Writing into people's Google Calendar would need Google's OAuth review and
per-household sync state, so it stays out.

## 2026-12-01: The server writes the instructions for reading messages
The app now sends only what to read (`{kind, text, person, slotKind}` and the images);
`functions/src/prompts.js` writes the instructions from the household's own records (area,
kids and their clubs, today in the household's zone), ported from the board's prompts, and
tells Claude to treat the message as information only. Swedish school-subject codes are
included only for households in Stockholm's zone. With nothing left for a caller to steer,
"Fill in" is open to every signed-in parent by default (`AI_ALLOWED_EMAILS=*`), still within
the monthly cap. The Claude call (`claude.js`) and the cap (`usage.js`) are shared with
email intake.

## 2026-12-01: The board keeps the household's time, and says what is waiting
- **Time zone.** Board times are the household's wall clock, read as the phone's local time.
  "Now" is now the household's wall clock too (`NOW()` in board.js), so a phone set to
  another zone still shows the household's today, countdowns and now-line. Calendar files
  and Google Calendar links carry the household's zone instead of Stockholm. Timestamps
  for saving (`…At`) stay real time.
- **Waiting.** The status line tells apart edits saved on the phone that the server doesn't
  have yet ("Offline · 1 change waiting to sync", then "Syncing…") from things shared into
  the app that need a connection to be read ("1 shared item to read later", then "Read now"
  / "Dismiss" once online). A share that arrives offline stays in the inbox until it is
  read, instead of living only in the open form.
- **No hover-only information.** Who is at work during an activity is a line in its event or
  session sheet; the school and work bars in the week view show their times when tapped;
  viewers tap a timetable slot to read it instead of finding it disabled.
- **Who answered.** Going / Maybe / Not going stays one answer per event (it is about the
  child or the family going), now saved with who answered (`attendBy`, the parent's person
  on the board) and shown as "Going · answered by Robin". Separate answers per child on a
  family event were left out: every view counts an event as one commitment.
- **English first.** The interface launches in English (the plan as approved); Swedish is
  not part of step 2.

## 2026-12-01: First run, invitations, and settings behind one button
- A new person sets up their household on one short screen: its name, time zone (detected),
  the kids, and their own name on the board. The add sheet opens straight after; reminders
  and inviting the other parent are offered only once the first event is on the board. A
  sample family and a look-around mode (nothing saved) are one tap away.
- Invitations are links (`/?invite=CODE`, single use, 7 days) sent through the phone's share
  sheet; the code survives a sign-in redirect. "Parent" can change the board and gets a
  person of their own on it; "can view" (grandparents, a nanny) can only see it.
- Settings (account, household name and time zone, people, who can see it, invitations,
  appearance, notifications, widget, sign out) open from one account button: in the phone
  header where the appearance switch was, and in the desktop rail. Changes to people restart
  the board, which is drawn for a fixed set of people. A person can't be removed while
  something on the board is theirs.
- "Up next" is now "Today". On touch screens the frequent controls are at least 48px tall
  and the rest at least 44px; the page leaves room under the last row for the add button;
  Android's back gesture closes an open sheet instead of leaving the app.

## 2026-12-01: Functions are defined after their region is set
They were created in us-central1, not europe-west1: ES modules run their imports before
their own code, so `setGlobalOptions` in `index.js` came after the functions were defined.
`src/setup.js` is imported first now, and `test/region.test.js` checks every function. Found
by the invitation test running against the functions emulator.

## 2026-12-01: Firebase CLI 14.27, pinned in the project
firebase-tools 13 can't run functions written for firebase-functions 7 (it calls the removed
`functions.config()`), and 15 needs Java 21. 14.27 runs both here (Java 20) and in CI. The
emulators read `functions/.env.demo-teamsheet` so they don't stop to ask for settings.

## 2026-12-01: The board moved into the app, driven by the household
`web/src/board/board.js` and `board.css` are the board from `board/index.src.html`, with the
build-time placeholders replaced by the household passed in at run time: its people
(any number of kids and adults, each with a colour slot), forwarding address, area,
league and club settings. CSS rules that were written once per kid or adult are written
once as a template and repeated per person in place, so their order (which decides which
rule wins) is unchanged. Kids from the third on get new colours. A one-off conversion
checked every replacement, and all 28 reference screenshots (every view, phone and
desktop, light and dark) matched pixel for pixel afterwards. Python and
`private/family.json` are no longer needed to build the app. The original board keeps
running from `board/` until the cut-over.

## 2026-12-01: Previews on port 4317, never someone else's server
Port 4173 (Vite's default) was taken by another project's preview, and the tests reused it.
The app's previews use 4317 and the tests refuse to reuse a running server.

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
