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
| `functions/` | Server: widget pairing and feed (`/api/widget/*`), test notification, reading messages with Claude (`readMessage`, capped per household per month). |
| `shared/` | Scheduling rules used by the web app, the server and the widget feed. `plan.js` is a port of `../scripts/calendar_plan.py` and is tested against it. |
| `android/` | The Android app: the web app full screen (Trusted Web Activity), "Share → Team Sheet", notifications, and the Today widget. See `android/README.md`. |
| `firestore.rules` | Who can read and change what. Households are private to their members. |
| `tests/` | Security-rules tests. |
| `docs/` | Decisions and the household data model. |

## Run it

Needs Node 22+ (Python 3 only for one test that compares with `scripts/calendar_plan.py`). The emulators and deploys also need
the Firebase CLI (`npm install -g firebase-tools`) and Java; firebase-tools 15 needs Java 21
(older CLIs run on earlier Java). From this folder:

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

New households currently start with the fictional sample board. Step 2 replaces that with
onboarding (name the household, add people, invite the other adult) and splits the board
into modules so it can show any number of people.
