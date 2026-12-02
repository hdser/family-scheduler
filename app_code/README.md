# Team Sheet for Android

The family board as a phone app: an installable web app on Firebase, a thin Android
package for Google Play, and a native home-screen widget. Anyone can start a private
household; the board works offline, takes screenshots and messages shared from other
apps, and sends reminders.

Everything for the app lives in this folder. The original board (`../board/`, the
scheduled tasks in `../tasks/`) is untouched and keeps running until the cut-over.

## Where things are

| Folder | What |
|---|---|
| `web/` | The web app: the board (`web/src/board/`, moved from `../board/index.src.html` and run for any household) inside an app shell: sign-in, households, offline, share into the app, links from the widget and notifications, settings. |
| `functions/` | Server: reading messages and email with Claude (prompts written here, capped per household per month), email intake and "From email" review, reminders and change alerts, calendar feeds, invitations, widget pairing and feed. |
| `shared/` | Scheduling rules used by the web app, the server and the widget feed. `plan.js` is a port of `../scripts/calendar_plan.py` and is tested against it. |
| `email-worker/` | Cloudflare Email Worker: hands mail sent to a household's address to the intake. See `email-worker/README.md`. |
| `android/` | The Android app: the web app full screen (Trusted Web Activity), "Share → Team Sheet", notifications, and the Today widget. See `android/README.md`. |
| `tools/migrate/` | Imports a family's existing board (or restores a Team Sheet export) into a household. See `tools/migrate/README.md`. |
| `firestore.rules` | Who can read and change what. Households are private to their members. |
| `tests/` | Security-rules tests. |
| `docs/` | How it works (`architecture.md`, diagrams), decisions, and the household data model. |

## Run it

Needs Node 22+ (Python 3 only for one test that compares with `scripts/calendar_plan.py`). The emulators and deploys also need
Java (11 or later; 21 recommended). The Firebase CLI comes with the project (firebase-tools
14.27, pinned: 13.x can't run these functions and 15 needs Java 21). From this folder:

```bash
npm install
```

The sample board, no account, nothing saved:

```bash
npm run dev
```

The real app against local Firebase emulators (sign-in, database), in two terminals:

```bash
npm run emulators
```

```bash
npm run dev:emulator
```

## Test it

```bash
npm test
```

```bash
npm run test:emulator
```

```bash
npm run build && npm run test:e2e
```

```bash
npm run test:e2e:emulator
```

- `npm test`: scheduling rules (including a check against `scripts/calendar_plan.py`) and server helpers.
- `test:emulator`: security rules and the widget pairing and feed, in the Firestore emulator.
- `test:e2e`: on a Pixel-sized Chrome: the board, links from the widget and notifications, sharing a screenshot into the add sheet, opening offline.
- `test:e2e:emulator`: sign in, get a household, change the board, and a change made offline syncing later.

When changing how the board looks, compare every view before and after (`web/tests/golden/`):

```bash
cd web && npm run build && npx playwright test -c playwright.golden.config.js --update-snapshots
```

then make the change and run the same without `--update-snapshots`.

CI runs all of these and builds the Android app (`../.github/workflows/app_code.yml`).

## Put it online

What only you can set up is in `docs/setup.md` (Firebase project, Claude API key, Play
developer account). After that:

```bash
npm run deploy
```

## Where this is in the plan

Step 1, *prove the Android experience*, is built and tested on the computer: the board
runs in the app shell on Firebase, offline, share into the app, notifications, the widget
feed and pairing, and the Android package. What step 1 still needs is the check on real
phones (a Pixel and a Samsung): install from Play internal testing, sign in, connect the
widget, tap through to an event, share a screenshot from another app, and receive a
notification with the app closed. If the Trusted Web Activity can't pass those reliably,
the fallback is a Capacitor wrapper around the same `web/` build.

Step 2, *ship a private, usable agenda*, is done in code: the board runs from the household
(any number of kids and adults, in the household's time zone), new people set up their
household on first run, invite the other parent or a viewer by link, and manage everything
from one settings button; the status line says what is waiting to sync or to be read;
details no longer hide in hover tooltips; and answers record who gave them. The checks the
plan lists for step 2 are automated: one-kid and larger households, two households kept
apart (security rules), sign-out clearing the phone, and two parents editing while offline.

Step 3, *intake, alerts and feeds*, is done in code: forwarded email goes on the board by
itself when it's clear and from someone trusted, and waits under "From email" otherwise;
reminders and change alerts are sent from the server; families and working parents can
subscribe to private calendar links. Its check is automated: an invitation, a corrected
meeting time and a cancellation end as one event with its history and the family's answer
intact, the widget and calendar feed updated, and no reminder left behind; plus duplicate
forwards, unclear dates, daylight saving and a one-day school import.
