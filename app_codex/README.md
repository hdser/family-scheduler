# Family Team Sheet for Android

A private household agenda for Android and the web. The original board runs independently.

## Test the free shared agenda on Android

Open [Family Team Sheet staging](https://phoneapp-bf45e.web.app/) in Chrome on each phone. In Chrome’s menu, choose **Install app** or **Add to Home screen**. The previously distributed standalone demo opens its own local example. The staging installation uses the shared Firebase schedule.

On a computer, open the same staging link in your browser. The signed-out welcome screen offers **Continue with Google** and **Continue with email**. If an older desktop tab still offers only email, hard-refresh it once with **Command–Shift–R** on Mac or **Ctrl–Shift–R** on Windows or Linux.

1. Tap **Continue with Google**, choose your Google account, and create a household. You can also use **Continue with email**. Add the people whose schedules you want to track and confirm the household time zone.
2. Tap **Invite an adult** on Today, or open **Settings → Family members → Invite an adult**. A child or adult schedule profile can appear on the board without a login. Choose whether the person can edit or view, enter the email they will sign in with, and share the invitation link privately.
3. On the second phone, open the link, choose the Google account or email login matching the invitation, then tap **Accept invitation**. If the app asks you to verify your email, open the verification message, return to the invitation and tap **I verified my email**.
4. Add an event with **+**. Try changing its venue on one phone and marking the child **Going** on the other. On a personal phone, **Settings → Offline access → Trust this device** enables offline agenda access and queues changes. On reconnect, competing edits to the same field appear for review.
5. The three entry choices let you describe an activity, enter its fields, or consult a photo while filling in the event. The text reader runs on-device. In this edition, household members see the saved fields. The original photo is only visible during entry.

**Add from email.** Open **Settings → Add from email**. Paste the whole message or open an `.eml` file, then tap **Find events and to-dos**. A Swedish or English notice can contain several events and a reply deadline. Check the items you want, use **Edit details** for any corrections and tap **Add selected**. The app reads the message on your device. Your family sees the items you save. This installation has no receiving email address.

**Automatic email forwarding.** On an installation with a receiving service, open **Settings → Email forwarding → Create forwarding address**. To forward future messages, choose **Set up a Gmail filter**. Verify the address once from Gmail on a computer and choose the club or school senders to forward. The household owner can add a sender to **Trusted senders** to let clear notices update the schedule automatically. [Gmail forwarding](https://support.google.com/mail/answer/10957?hl=en) · [Sender filters](https://support.google.com/mail/answer/6579?hl=en)

### Develop and deploy the Spark edition

This edition uses Firebase Authentication (Google and email/password), Cloud Firestore and Hosting. Its security rules and build directory are separate from the Functions edition. The staging project is `phoneapp-bf45e` with its default Firestore database in `europe-west1`. Widget pairing, push reminders, email forwarding, AI extraction and continuously updating calendar subscriptions require the full-service backend. A one-time calendar file export is available for possible events.

From this directory, install dependencies with `npm ci` and `npm ci --prefix functions` (the migration test uses the Firebase Admin SDK). With Java 21 and Playwright Chromium installed, run:

```sh
npm test
npm run test:spark
```

The Spark suite starts isolated Auth and Firestore emulators, exercises the access rules with separate users, then builds the client and runs the two-phone browser journey. The test data is fictional. For an interactive session, run `npm run dev:spark` and open `http://localhost:15010`. It uses a separate build directory from staging.

To deploy the Spark edition, select a Firebase project with Google and email/password enabled in **Authentication → Sign-in method**, a default Firestore database and a registered web app. In the Google provider setup, choose the public app name and a support email you want sign-in users to see. Use the project’s registered Google OAuth web client and authorize the app’s hosting domain in Firebase Authentication. Put its browser SDK configuration JSON in `FIREBASE_WEB_CONFIG`. For a same-tab Google sign-in on phones, register the hosting origin’s `/__/auth/handler` redirect URI on the Google OAuth web client and set the SDK’s `authDomain` to that hostname. Keep Firebase’s default handler registered. For an Android package, set `ANDROID_SHA256` to its signing certificate fingerprint. Build and deploy only the Spark rules and Hosting:

```sh
npm run build:spark
npx firebase deploy --project "$STAGING_PROJECT" --config firebase.spark.json --only firestore:rules
node tools/migrate/spark-member-counts.mjs --project "$STAGING_PROJECT"
node tools/migrate/spark-member-counts.mjs --project "$STAGING_PROJECT" --apply
npx firebase deploy --project "$STAGING_PROJECT" --config firebase.spark.json --only hosting
```

On an existing project, run the membership count migration with Application Default Credentials after the new rules are active. It counts sign-in accounts for each legacy household. Child and adult schedule profiles are separate. The first run previews the number of affected families and the second writes missing counts. A rerun verifies none remain. Keep these rules active during a Hosting rollback. Earlier membership rules allow counts to diverge and must be reconciled before using self-service deletion again.

**Delete an account.** Open **Settings → Account and membership → Delete my account**, then confirm **Delete account**. The app removes the sign-in identity, signs out and clears its cached household data. A sole account holder’s family and schedule are deleted too. An owner with other members transfers ownership to another adult in **Settings → Family members** first. An interrupted deletion can resume from sign-in. Older sessions may require identity verification. Previous administrator requests do not start a deletion automatically. The public entry point is `/delete-account`.

Deletion retains minimal ID and timestamp markers to prevent stale clients from recreating erased data. Households track departures for cleanup of edit receipts. For members who left before these rules were installed, old receipt metadata can remain under an absent member document. Administrators can remove these receipts under the known historical membership path, or identify retired household IDs from `accountClosures/{uid}/households` and recursively clean their remaining member subcollections while keeping the retirement markers.

## Transfer your current board

For a complete transfer, open the signed-in original board and choose **Export for Family Team Sheet**. Save the JSON on your device. If the published Claude artifact still has the old page, update the HTML of the **same artifact** with the newly built `dist/index.html` to enable that button. Its existing database supplies the export. For events from the current calendar view, the older board already offers **Export to calendar**.

In the destination household, open **Settings → Import schedule or logos**, choose the JSON, calendar file or original `logos.json`, then tap **Preview import**. Check the household, counts and warnings before choosing **Import**. The complete board export carries schedule profiles, events, weekly activities and their exceptions, tasks, clubs, timetables, breaks and the available logo library. The app matches existing profiles by name and role, keeps IDs for linked schedule items and adds missing records. The review counts existing and conflicting items so repeat imports preserve household edits. The owner’s device shares assigned club crests and matching team crests from the schedule with the household. Opening an existing import online also fills missing team crests on other devices. The complete searchable library stays on the importing device.

A calendar file transfers its dated events and supported weekly activities. Use the complete JSON to carry the other board data. Attachments and the old Google Calendar synchronization are separate from the shared agenda. The calendar reader uses [ICAL.js](https://github.com/kewisch/ical.js).

Use **Settings → Export schedule and logos** to make a portable backup of the current app schedule with the logo library on that device.

## Demo and full-service edition

**Shared households.** With the local Firebase emulators running, open the connected app, create an account and a household, then invite a second adult from **Settings → Family members**. The invitation shows the account currently signed in. Choose **Use a different account** if it was sent to another address. For an Android phone, the connected test APK reaches the same backend over USB. [Open the connected app](http://localhost:15000) · [Android USB setup](android/README.md#try-the-connected-apk-over-usb)

**Offline demo.** On Android 8 or later, download the APK, tap **Install** or **Update**, then open **Family Team Sheet Demo**. The demo opens with the fictional Autumn Cup schedule and saves edits on that phone. Android may ask you to allow the browser or file manager to install the APK. To build the demo locally, run `npm run android:demo` and look in `build/artifacts/`. [Download the Android phone demo](https://github.com/hdser/family-scheduler/releases/download/app-codex-android-demo-v0.3.7/family-team-sheet-demo.apk)

- **Add to the calendar.** Tap **+** and choose **Describe an event**, **Enter details** or **Import an image**. For a description, write the event in your own words and tap **Fill in details**. Try “Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik.” Review the date, person, times, and place, then tap **Add event**. The description works offline. The demo clock starts on Saturday 17 October 2026, so tomorrow is Sunday 18 October. In the offline demo, select a photo and tap **Add event** to save it on that date. You can change the suggested name or add a time. Open the saved entry to see the image again. A connected household can extract entries from an image and review them before saving.
- **Add a weekly series.** Try “Handball training for Alva every Monday starting next week until the end of February, 16:00–18:30, club Northside HF.” Review the weekday, people, times, club and final session, then tap **Save series**. On the demo clock this adds 19 Mondays from 19 October 2026 through 22 February 2027.
- **Add a family member.** Open **Settings → Family members → Add family member**. Choose Child or Adult and a color. To give someone access on a second phone, a connected household owner opens **Settings → Family members → Invite an adult** and shares the invitation link.
- **Manage club symbols.** Open **Settings → Club directory**. Add a club or choose an existing one to upload a crest or pick one from the symbol library. Owners can import the original board’s `logos.json`. Search by name or sport, save a single image, or use **Export all icons (.zip)** for every image and its manifest. **Export logos.json** creates a pack that another phone can import. In a connected household, assigned crests sync with the club. The complete imported library stays on the importing device. The demo includes six fictional symbols.
- **Review and export possible events.** Open **Calendar settings → Calendar subscriptions → Export possible events**. Select the dates you want in one `.ics` file. Open **Details → Confirm in household schedule** when an event becomes a commitment. Its link and attendance choices carry over. To add a tentative school trip, family outing, or game, choose **+ → Enter details**, then set its status to **Possible** under **More details**.
- **Subscribe to updates.** In a connected household, open **Settings → Calendar subscriptions** and choose **Possible events** to follow tentative dates through confirmation, time changes and cancellation. Choose **Club and team matches** for a sports fixture list. Add the private link to your calendar app to receive changes on its next refresh. A downloaded `.ics` file is a snapshot.

On this Mac, double-click **Open Family Team Sheet.command** in Finder. It opens Today in your browser and starts the preview if needed. If it starts a server, keep its Terminal window open while you use the app. Double-click the launcher again after a restart.

Tap the sliders beside **Calendar** to open **Calendar settings**. Under **School schedule**, choose **School-day slot** for one block per child or **Individual lessons** for the full timetable. Tap a school-day block to see its lessons. The **Calendar legend** in settings explains the status symbols.

Calendar settings also controls the first weekday, timeline hours and visibility of possible, cancelled or skipped events. These choices are saved for this household on this device. **Sports** includes weekly practices. Select **Work** alongside it to see shifts on the same calendar, or choose **All** to show every category. Your selection carries across Day, Week and Month. Use the **+** button in the lower-right corner to add an event. To delete an event, open its details, choose **Remove** and confirm. [Day preview](http://127.0.0.1:4173/?calendar=day) · [Week preview](http://127.0.0.1:4173/?calendar=week)

From this directory, use Node 22 and npm.

```sh
npm ci
npm run dev
```

Open [the local app](http://127.0.0.1:4173). The default build opens a fictional household at 07:30 on cup day. Alva meets at 08:30 and plays at 09:00. Mark her Going. Open the inbox, import **Autumn Cup meet 08:15**, and choose **Update**. Return to Today and check the new meeting time, the original start, and the saved attendance. This demo stores changes in the browser. Shared accounts, automatic imports, feeds and widget pairing use the backend below.

To try the web experience on a USB-connected Android phone, enable USB debugging, authorize the development computer, and run:

```sh
adb reverse tcp:4173 tcp:4173
adb shell am start -a android.intent.action.VIEW -d http://localhost:4173
```

Install from Chrome’s menu. Android treats device localhost as a secure context, which lets the service worker and share target operate during local development. Use the Play package to test the native widget.

## Install the Android test APK

Before building, run `npm run test:descriptions` from this directory. It exercises typed and pasted descriptions against the source in a phone-sized browser, including saves and calendar dates. Run `npx playwright install chromium` once if Playwright asks for a browser.

For the updated offline demo, run `npm run android:demo` and install `build/artifacts/family-team-sheet-demo.apk`. This builds v0.3.7-demo.

The local Android test package opens the live Firebase emulator app and can pair the native widget. It uses USB forwarding to this computer. Build it again with `npm run android:local` when needed. For the standard Play build, use the HTTPS deployment instructions below.

With the emulator suite running and USB debugging enabled on an Android phone:

```sh
adb reverse tcp:15000 tcp:15000
adb reverse tcp:19099 tcp:19099
adb reverse tcp:18080 tcp:18080
adb install -r build/artifacts/family-team-sheet-local.apk
```

Open **Family Team Sheet** on the phone and create a fictional household. Long-press the home screen and choose **Widgets → Family agenda** to pair the widget. USB debugging requires approval on the phone. For this loopback test build the browser may display its toolbar. The Play build uses verified HTTPS links.

## Run a shared household locally

Install a Java 21 JDK for Firebase emulators. The Android Gradle project supports JDK 17. Start the Firebase suite in a separate terminal:

```sh
npm run emulators
```

Open [the connected app](http://localhost:15000) and [the emulator console](http://127.0.0.1:14000). The command stages Functions, installs their locked dependencies, builds the browser client with emulator settings, and uses the isolated project `demo-team-sheet`. Use the same `http://localhost:15000` address on your computer and USB-connected phones. Create two fictional accounts using two browser profiles. The Auth emulator logs the verification link for an email/password account. Each invited adult opens the copied invitation and signs in with the address it was sent to.

| Emulator | Local port |
|---|---|
| Hosting and the same-origin API | 15000 |
| Auth | 19099 |
| Firestore | 18080 |
| Functions | 15001 |
| Storage | 19199 |
| Emulator UI | 14000 |

For a USB phone on this local backend, reverse ports 15000, 19099 and 18080 with adb and open http://localhost:15000 in Chrome. The first run downloads emulator components. To save and reload fictional emulator data, pass Firebase’s `--export-on-exit` and `--import` flags through `npm run emulators -- …`. Keep that directory outside git. Optional local function configuration can go in `functions/.env.local` and `functions/.secret.local`. The built-in emulator secrets are fictional.

The deterministic emulator extraction fixture is **Fixture: Autumn Cup, 2026-10-17 at 09:00, meet 08:30 at North Arena.** The emulator tests also deliver authenticated forwarded notices into its inbox endpoint. No mailbox connection or paid model call is needed for these fixtures.

## Build and verify

```sh
npm ci --prefix functions
npm ci --prefix email-worker
npm run build
npm test
npm run test:relay
npm exec playwright install chromium
npm run test:phone
```

Run `npm run test:connected` to start fresh local Firebase emulators, exercise the backend and signed-in phone journeys, and shut the emulators down. The test run uses fictional data and the default local settings. If the emulators are already running, use:

```sh
npm run test:backend
npm run test:household-phone
```

Set `TS_CHROME_CHANNEL=chrome` to use an installed Google Chrome. The demo phone suite covers a cold event link, attendance, calendar and task navigation, the offline shell, and the Android share POST. The emulator suites exercise the authenticated API and independent browser sessions. Tests use fictional data. To rebuild after changing a Function while emulators are running, run `TS_EMULATORS=1 npm run build`.

The Android project produces an APK and a Play App Bundle. The widget and app links require a deployed HTTPS origin with the signing association for the actual installed package. The Android guide includes the Gradle commands, keystore variables, and Pixel/Samsung checklist. [Android builds and device testing](android/README.md)

## Architecture and data

The architecture guide traces a calendar edit from one phone to another, follows a coach’s correction through the import service, and records the remaining public-release checks. [Implementation diagrams and release status](ARCHITECTURE.md)

- **web/** contains Today, the shared calendar for sports, work, school and other activities, To-dos, import review, sign-in and household settings. The service worker caches versioned public assets. On a trusted device, the web adapter stores a household-scoped agenda and pending edits in IndexedDB. A rejected edit remains available for resolution. The browser never receives an AI key or the mail relay secret.
- **shared/** expands dated events, routine preferences and one-date exceptions in household wall time, derives practical meeting times, and generates reminder instants and stable calendar entries. Daylight-saving transitions and exclusive all-day end dates have regression fixtures.
- **functions/** implements the authenticated HTTP API, Firestore import processing and reminder planning and dispatch. All public client writes pass through role and field checks. Original model input is temporary. The database holds proposed and accepted changes, per-household monthly usage, and event-source metadata.
- **email-worker/** receives the actual mail envelope at Cloudflare, parses MIME, and signs the relay to the backend. Matching trusted authenticated sources can update the schedule automatically. Other imports go to review. Each household adult sees their own verification under **Settings → Email forwarding**.
- **android/** supplies the Trusted Web Activity, Android share handling, notification delegation, and a native resizable Today widget. The credential for the widget is separately revocable and read-only.
- **tools/migrate/** reads the legacy export formats, checks the destination, preserves IDs and verifies a canonical digest of each imported collection.

## Deploy a test or public instance

1. Provision a Firebase project on a billing-enabled plan. Enable Firestore, a default Storage bucket, Firebase Hosting, Authentication (Google and email/password), Cloud Messaging, Cloud Functions, and scheduled functions. Choose Firestore and Storage locations before creating them. Functions are configured for `europe-west1`. Add the public hostname to Firebase Auth’s authorized domains.
2. Obtain the public Firebase web-app configuration and Web Push VAPID public key. Set `FIREBASE_WEB_CONFIG` to the JSON object and `WEB_PUSH_VAPID_KEY` to the public key in the build environment. Set `PRIVACY_CONTACT` to the operator’s public contact address for the privacy notice at `/privacy`. Set `APP_ORIGIN` to the app’s HTTPS origin, `FORWARD_DOMAIN` to the inbound mail subdomain and `ANTHROPIC_MODEL` to the enabled model ID. Set `ANDROID_SHA256` to the comma-separated SHA-256 certificate fingerprints for the Android build(s) this origin should trust.
3. In the intended Firebase project, use Secret Manager through the Firebase CLI for `INBOUND_HMAC_SECRET` and `ANTHROPIC_API_KEY`. Never put either secret in the client configuration. Set an AI spending limit and alerts on the provider account. The application also enforces a monthly input cap of 40 per household.
4. From this directory run the release build below. The staged Functions package lives in `build/server`; the web client and Digital Asset Links live in `build/public`. Deploy only to the project used by the web configuration.

   ```sh
   npm run build:release
   npm ci --prefix build/server --ignore-scripts
   npx firebase deploy --project YOUR_FIREBASE_PROJECT --only firestore:rules,storage,functions,hosting
   ```
5. Configure a one-day deletion lifecycle rule for objects under the Storage prefix `incoming/` as recovery for interrupted processing. Enable Firestore TTL on disposable records with an `expiry` field (including pairing codes, pairing rate limits, and reminder jobs). Configure backup retention and verify restoration into a separate test environment.
6. In `email-worker/`, set the Worker variable `INBOUND_URL` to `https://YOUR_HOST/api/inbound` and use Wrangler’s secret store for the same `INBOUND_HMAC_SECRET`. Deploy the Worker. On the receiving domain, enable Cloudflare Email Routing and subaddressing, then route the single address `family@YOUR_FORWARD_DOMAIN` to the Worker. Cloudflare preserves the private `+tag` in the envelope recipient for each adult. Keep existing routes for previously issued addresses while those addresses are in use. Test a Gmail verification, a sender-specific forward, a duplicate and an ambiguous cancellation. [Cloudflare routing and subaddressing](https://developers.cloudflare.com/email-service/configuration/email-routing-addresses/#subaddressing)
7. Build the Android package against the same hostname. Upload the signed AAB to an authorized Play internal track, then confirm the website serves the **Play app signing** fingerprint. Check a cold event link, shared photo, notification permission and closed-app delivery, a widget resize, revocation, and an offline reconnect on a Pixel and Samsung. Complete the applicable Play testing gate, privacy policy, Data safety disclosures and public account deletion URL at `/delete-account` before production distribution.

## Migrate and recover

Dry-run the included fictional export:

```sh
npm run migrate -- --dump tests/fixtures/autumn-cup.json --family tests/fixtures/family.json
```

For a real household, export the seven legacy collections and use the matching private family configuration. The dump may be a JSON object keyed by collection and ID, or a folder of `collection/id.json` files. Keep the export outside this project. The tool reports counts, a digest, and attachment references requiring separate recovery. A live import needs the target adult’s existing Firebase Auth UID and authorized Admin credentials.

```sh
npm run migrate -- --dump /secure/board-export --family /secure/family.json \
  --project YOUR_FIREBASE_PROJECT --household TARGET_ID --owner AUTH_UID --apply
npm run migrate -- --dump /secure/board-export --family /secure/family.json \
  --project YOUR_FIREBASE_PROJECT --household TARGET_ID --owner AUTH_UID --verify
```

Compare a trial import with the original agenda for two weeks. Keep production reminders off during the comparison. At cutover, pause old writers, take a fresh export and import into a fresh destination. The tool refuses to overwrite an unrelated household or silently replace destination edits. Confirm counts, attendance, task completion, skipped practices, roster exceptions and legacy calendar exclusions. Hide or unsubscribe the old calendar on each phone when enabling the replacement reminders; stopping a sync job alone leaves future Google alerts scheduled. Once edits begin on the new app, export and reconcile those edits before reverting to the legacy board.
