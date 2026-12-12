# Samdag

<img src="web/icons/samdag.svg" alt="Samdag app icon" width="72" height="72">

Open **Samdag** in Chrome on your Android phone. Use **Install app** or **Add to Home screen** to keep it on your phone. If it’s already installed from Chrome, open your existing Samdag icon. [Open Samdag](https://phoneapp-bf45e.web.app/)

## How Samdag works

Open **Settings → App & privacy → How Samdag works** for illustrated steps and shortcuts for your household. The guide opens offline in the Android app and in a previously loaded web app.

On **Today**, the main card shows an activity in progress or the next confirmed activity that day. It brings together the meeting or start time, finish, venue, school kit notes, a change to the usual bus home, and booked work that overlaps. On days with only school or work, the card follows that timetable. Use the person filter to see one family member’s day.

To try a fresh family, follow [Try your first family email](https://phoneapp-bf45e.web.app/test-email.html). It gives you a sample to forward, the exact event to find, and separate checks for a second parent, a changed notice and a second phone. The web edition also links to it from **Settings → Email & calendars → Email forwarding**.

To clear a family calendar, the owner opens **Settings → Schedule files → Reset schedule**. Review the counts, optionally export a backup, then confirm **Reset schedule**. This clears the reviewed events, recurring activities, school and work slots, school breaks and to-dos, including attendance and dated exceptions. Family profiles, access, clubs, logos and settings stay available. Other people's changes after the review are kept. Samdag Local works offline. A shared household needs a connection, and this device must finish syncing any pending edits first.

| In Samdag | Where to go |
|---|---|
| Keep the calendar on your phone | Choose **Create a private household → On this device**. |
| Share that calendar with family | Open **Settings → Family & clubs → Private household access → Share across phones**. |
| Use AI as an invited adult | Join a funded account-based household as an adult editor. Describe an event, paste an email or import a photo. Samdag selects the household reader automatically. |
| Use your own Claude key for imports | Open **Settings → Email & calendars → Import reader** and select Anthropic. |
| Receive selected Gmail notices | The owner can connect Gmail under **Settings → Email & calendars → Email forwarding**. |

## Try Google Calendar and update notifications

To run beside an existing board, create a household and choose **Import your schedule** on Today. Leave Google Calendar publishing off or choose a separate trial calendar. Later, open **Settings → Schedule files → Compare schedules** and select a fresh board JSON export. Samdag compares events, weekly activities, school and work slots, breaks and to-dos on this device. See the [household setup and automation plan](docs/email-and-calendar-automation.md) for what works now and the shared services still needed.

1. In the hosted app, the household owner opens **Settings → Email & calendars → Google Calendar sync → Connect Google Calendar**. Choose a Google account that can edit the destination calendar. Gmail forwarding is a separate connection.
2. Select a **Family activities calendar** and tap **Start sync**. Samdag uses colors from matching, tagged board activities on that Google calendar and repairs upcoming copies it previously synced without colors. For people without a board color it uses a Google palette color close to their Samdag profile. Shared activities use the Family prefix. To include booked work shifts, tick **Include work shifts** and choose their destination. Samdag asks for a person only when several profiles have shifts. For a first trial alongside an active board, you can use a separate calendar.
3. Keep Samdag open and online. It checks the coming 30 days every five minutes. **Save and sync now** runs an immediate check. After a reload or an expired Google session, reconnect and confirm the destinations. **Stop Google Calendar sync** leaves previous copies in Google.
4. Open **Settings → App & privacy → Schedule updates → Enable update notifications** on each device where you want alerts. Try adding an event, changing its venue, and completing a to-do. Changes observed in the open household appear in the session summary. Unchanged items stay quiet.
5. To test email, use the exact tagged address under **Settings → Email & calendars → Email forwarding**, enable checks, and forward one dated notice. Check the last batch counts there and the resulting event or to-do under **Schedule updates**. A repeat delivery should leave the calendar alone. A correction that needs a decision stays in **Review forwarded mail**.

The connected edition requires Google Calendar API (`calendar-json.googleapis.com`) enabled on the web OAuth client’s project. The consent request uses `calendar.calendarlist.readonly` and `calendar.events`. Only the browser holds the token. These outgoing calendar checks require an open session. The standalone offline Android package has no Google Calendar connection.

## Use the local-first agenda on Android

To try an offline launch, open the Chrome-installed app once while connected. In **Settings → This phone → Offline access**, look for **Ready to open offline**. An on-device family saves its calendar automatically. For a shared family, select **Trust this device** while connected and check the status in Settings. Close Samdag, enable airplane mode and reopen it from the home-screen icon. Today and Calendar use the saved schedule. The header shows **Offline** in airplane mode, **Reconnecting** while Samdag checks access to a saved shared calendar, and **Online** when the device reports a connection and that check is clear. Pending shared edits show a separate count. Clearing Samdag’s site data removes its downloaded app and device calendar.

In **Settings → Family & clubs → Club directory → Add club**, start typing a club name and tap its crest. The picker searches the built-in European badges and your device’s symbol library offline. Each public badge includes its source. Use **Search another club name** to keep a custom team name while choosing its parent club’s crest.

The calendar and club picker load the bundled directory in `web/club-crests.json`. Each row has a display name and search aliases, sport, country or competition area, a public source, a credit and a small raster image. The repository’s privacy check recognizes the exact reviewed public directory by its SHA-256 digest. If it changes, ordinary privacy checks apply until the new records’ sources and images have been reviewed. Club and league marks belong to their respective owners. The bundled directory uses public sources. Family-specific logos stay in the household’s existing library or club records.

1. Choose **Create a private household** and leave **On this device** selected. Enter the names or nicknames you want on your calendar. No Samdag account is created. The app encrypts its primary schedule in browser storage with a device-held key. It works offline after the first visit. Export the schedule from Settings before clearing browser storage or switching phones. Anyone with an exported JSON file can read it.
2. Use **+ → Describe an event**, enter it manually, or import an image. The description reader runs locally. A description such as “School Christmas break for Alva from 18 December to 6 January” opens a review with both dates and the child selected.
3. For two phones, choose **Settings → Family & clubs → Private household access → Share across phones**. The app checks the encrypted copy against the local schedule before switching. Save the **Owner recovery link** privately. Share an editor or viewer link with the people who need access. Their phones decrypt the schedule. You can revoke a role link in Settings. Recipients can keep previously downloaded information.
4. New private families use no Google or email login for calendar access. Firebase sees encrypted records and pseudonymous connection and access metadata when private sync is enabled. The installed web client and the devices holding family keys must be trusted.
5. For a household created with the earlier Google or email sign-in, choose **Existing account**, then **Settings → Family & clubs → Copy to a private household**. The app copies and verifies calendar records, attendance, tasks and logos on the device. The owner decides separately when to delete the original account and data. A local copy can be closed and reopened from the welcome screen.

**Add from email.** Open **Settings → Email & calendars → Add from email**. Paste the whole message or open an `.eml` file, then tap **Find events and to-dos**. A Swedish or English notice can contain several events and a reply deadline. Check the items you want, use **Edit details** for any corrections and tap **Add selected**. On-device rules read the email locally. With Claude selected, Samdag sends the sender’s name and address, subject and message body to Anthropic. A forwarded email includes the original sender when the forward retains that header. Samdag matches the issuing club to the family’s clubs and shows its crest. Your family sees the saved schedule items.

**Import team fixtures and crests.** Owners can open **Settings → Schedule files → Import team fixtures**, paste a public schedule link or choose a fixture file, enter a team name, and review the matches. Select the dates and crests you want, or choose **Save crests only** to update the club library. Imported fixtures appear as possible events. A fresh import recognizes games already saved. The web edition reads supported volleyball team and match pages, iCalendar feeds and pages with structured sports events when the provider permits access. If Handboll Play blocks the hosted browser, open its official fixture-file links and import the downloaded files. The Mac preview can read the competition link on your own computer. Use **Save selected for an offline phone** to transfer a reviewed file to the on-device Android calendar. A standalone logo library can be imported in **Settings → Schedule files → Import schedule or logos**.

**Forward to a family Gmail inbox.** In the web edition, the household owner opens **Settings → Email & calendars → Email forwarding**. Choose **Connect family Gmail** and select your existing personal Gmail account. To reuse a plus address already used by the board, enter its tag (for example, `board`) before connecting. Leave the field blank for a new plus address. Both options deliver to the selected inbox. To read original notices without forwarding, add a From address or an organization’s domain under **Club and school senders**. A domain includes its subdomains. Add the domain once and turn on checks. Older originals are available under **Review emails**. Account-based households remember these sender choices on the connected device. Removing a sender stops this access. Google asks for read-only access to the entire selected mailbox. Keep the family calendar owner link private. Everyone who forwards mail only needs the address from **Copy address**, including its plus tag.

1. In a private family, the owner adds each member’s sending address under **Settings → Family & clubs → Family members → Forwarding email (optional)**. Original account households use current members’ owner or editor account emails. When on-device checks are enabled, a new clear forward from a recognized sender goes onto the calendar. Other notices are available under **Review forwarded mail**.
2. To forward future notices from a particular sender, use Gmail on a computer. In the account where those notices arrive, open **Settings → See all settings → Forwarding and POP/IMAP → Add a forwarding address**. Enter the copied address. Verify it from the receiving inbox and refresh the sending account.
3. In the sending account, open the search options, enter the club or school sender under **From**, and choose **Create filter → Forward it to** with that verified address. Leave whole-inbox forwarding off. Each adult who wants this automation sets up a filter in their own account. [Google’s forwarding guide](https://support.google.com/mail/answer/10957?hl=en)
4. Gmail receives messages while Samdag is closed. Review takes place when the owner opens Samdag. For one email or the offline Android edition, use **Settings → Email & calendars → Add from email** to paste the message or open an `.eml` file.

**Check Gmail on the phone.** A family can choose **On this device** at creation and keep its calendar on the phone. In the web app, use **Settings → Email & calendars → Email forwarding → Connect family Gmail → Turn on checks**. Forward a new notice to the address shown. Samdag checks the tagged mail when you return to the app with internet access and about every five minutes while visible. Clear events and deadlines from the owner and recognized family senders are saved automatically. The device checks the exact family recipient and Gmail’s authentication of a member’s sending domain. Private profile forwarding addresses stay out of portable schedule exports. Use **Review forwarded mail** for corrections or uncertain notices. For a correction, choose **Update an existing event**, select the original and confirm the fields to apply. **Check now** runs an immediate check. The phone remembers the last completed search locally. Turn on **Remember Gmail on this device** to resume after a refresh. When Google access expires, tap **Reconnect Gmail** to catch up. The offline-only Android APK supports file and text import.

**Optional checks with every device closed.** This requires a published Google worker. On an installation offering it, open a privately synced family in the web edition. In **Settings → Email & calendars → Email forwarding**, connect the Gmail account you already use. Copy the full tagged address once so everyone can forward to it. Tap **Turn on automatic sync**, choose that same Google account and approve the timer. Close the Google tab and check the status in Samdag. If Google sign-in discarded the setup link, return to Samdag and retry. Google checks roughly every five minutes while all devices are closed. It acknowledges installation, each delivery, and hourly when idle. [Google’s installable triggers](https://developers.google.com/apps-script/guides/triggers/installable)

- Forward a fresh notice from the receiving account to the tagged address to test. Include a clear date and event time. Ordinary inbox messages are excluded.
- To include another adult’s forwards or notices sent directly to the tagged address, create the Gmail label `Samdag/Auto` in the receiving account. Create a Gmail filter with the specific sender under **From**, the family address under **To**, and **Apply the label → Samdag/Auto**. Both the exact tagged recipient and approval are checked on each message before the script requests its body. If the sending and receiving inbox are the same, manually forward the message or give the sender the tagged address directly.
- Clear new events and standalone deadlines can appear automatically. Corrections, cancellations, ambiguous descriptions and attachment-only messages need review. The script sends encrypted calendar fields. Gmail retains the original. The timer has permission to submit new items and report its status. The family’s decryption key stays with its devices. A viewer can see a delivery immediately on opening Samdag. An editor’s device moves it into the main schedule transactionally and preserves any edits already made to the same item.
- Use **Turn off automatic sync** to revoke delivery. The Google worker verifies its grant before reading Gmail on each check and retires revoked families. Previously installed individual scripts can still be stopped with their original `stopKinDay` command.

**Time a fresh family setup.** Open the web app in a separate browser profile or private window. Start your timer at the welcome screen. Choose **Create a private household → On this device**, enter a fictional family and keep this window open. Record when Today first opens, when you finish **Settings → Email & calendars → Email forwarding → Connect family Gmail → Turn on checks**, and when the first event appears. To test it, copy the full family address and forward a fresh notice from the connected account with a title, date and time. Tap **Check now**. For a test with two phones, choose **Sync privately across phones** at creation, save the recovery link, then open an editor link from **Settings → Family & clubs → Private household access** on the second phone. Check that the event appears there. The receiving phone can check Gmail while Samdag is open. This trial can run alongside your existing family.

**Direct email delivery on the full-service backend.** On an installation configured with its own mail domain, choose **Settings → Email & calendars → Email forwarding → Create forwarding address**, then **Copy address**. For future messages, choose **Set up a Gmail filter**. Verify the address once from Gmail on a computer and choose the club or school senders to forward. The household owner can add a sender to **Trusted senders** to let clear notices update the schedule automatically. [Gmail forwarding](https://support.google.com/mail/answer/10957?hl=en) · [Sender filters](https://support.google.com/mail/answer/6579?hl=en)

### Develop and deploy the Spark edition

Local households use browser storage. Private sync uses anonymous Firebase device credentials and encrypted Firestore documents. Earlier Google and password accounts use the original Firestore model. Its security rules and build directory are separate from the Functions edition. The staging project is `phoneapp-bf45e` with its default Firestore database in `europe-west1`. A connected family Gmail inbox supports forwarding and on-device review. Widget pairing, push reminders, server-side email processing and continuously updating calendar subscriptions require the full-service backend. Account-based households can also use the separately deployable Samdag-funded import function described below. A one-time calendar file export is available for possible events.

From this directory, install dependencies with `npm ci` and `npm ci --prefix functions` (the migration test uses the Firebase Admin SDK). With Java 21 and Playwright Chromium installed, run:

```sh
npm test
npm run test:spark
```

The Spark suite starts isolated Auth and Firestore emulators, exercises the access rules with separate users, then builds the client and runs the two-phone browser journey. The test data is fictional. For an interactive session, run `npm run dev:spark` and open `http://localhost:15010`. It uses a separate build directory from staging.

Private sync needs the **Anonymous** sign-in provider enabled in Firebase Authentication. Each device opens a pseudonymous Firebase account for that household. The device-only schedule needs no authentication provider.

For the phone sync service, build Spark once and publish `build/spark/google-sync/Code.gs` and its manifest in one standalone Apps Script project linked to the installation’s Google Cloud project. Deploy a **Web app**, **Execute as user accessing the web app**, accessible to signed-in Google users. Grant view-only access to the publisher script to intended testers as required by Google for standalone triggers. It contains only public client configuration. Set `SAMDAG_GMAIL_DEPLOYMENT` to the resulting deployment ID when building the web app. The Gmail sync project must execute as the user accessing it. Confirm the consent audience includes your pilot accounts. Google can require verification for wider access. A staged install without a published worker offers on-device checks and manual review. [Google web app permissions](https://developers.google.com/apps-script/guides/web) · [Standalone trigger access](https://developers.google.com/apps-script/guides/triggers/installable#restrictions)

To offer **Connect family Gmail**, enable the Gmail API, register the Hosting origin under your OAuth web client’s **Authorized JavaScript origins**, and configure the app’s OAuth audience and the `gmail.readonly` scope. For an external app in testing, add the intended testers. Set `GMAIL_WEB_CLIENT_ID` to the public web client ID when building. The browser requests consent directly from Google. By default it keeps the access token in memory. An owner who enables **Remember Gmail on this device** can reuse the current grant after a refresh. Samdag encrypts it with a non-exportable device key in IndexedDB and checks the owner, household, receiving address and expiry before reuse. An operator can exercise the phone integration with fictional Google responses via `npm run test:spark`. [Google’s Gmail web setup](https://developers.google.com/workspace/gmail/api/quickstart/js) · [Google’s browser token flow](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

To deploy the Spark edition, enable **Anonymous** sign-in for private sync. For legacy login, enable Google and email/password in **Authentication → Sign-in method**, a default Firestore database and a registered web app. In the Google provider setup, use **Samdag** as the public app name and choose a support email you want sign-in users to see. Use the project’s registered Google OAuth web client and authorize the app’s hosting domain in Firebase Authentication. In Google Auth Platform → Branding, use **Samdag** and upload `web/icons/samdag-512.png` for the consent screen. Put its browser SDK configuration JSON in `FIREBASE_WEB_CONFIG`. For a same-tab Google sign-in on phones, register the hosting origin’s `/__/auth/handler` redirect URI on the Google OAuth web client and set the SDK’s `authDomain` to that hostname. Keep Firebase’s default handler registered. For an Android package, set `ANDROID_SHA256` to its signing certificate fingerprint.

### Connect samdag.com to the existing family app

1. Use the custom domain on the existing Firebase Hosting site `phoneapp-bf45e`. Copy the DNS records shown for `samdag.com` into the domain’s DNS settings. Keep the ownership TXT record for certificate renewal. Wait for **Connected** and verify that the homepage, `/privacy` and `/delete-account` open over HTTPS. [Firebase Hosting domain settings](https://console.firebase.google.com/project/phoneapp-bf45e/hosting/sites/phoneapp-bf45e)
2. Add `samdag.com` to Firebase Authentication’s authorized domains and `https://samdag.com` to the Google web clients’ authorized JavaScript origins. Register `https://samdag.com/__/auth/handler` under **Authorized redirect URIs** on the Google sign-in client. Keep the existing callback for older installations. Test Google sign-in, Gmail and Calendar individually from the new address. For Google’s unverified-app warning, verify domain ownership in Search Console and complete the applicable Google OAuth review. [Google OAuth verification](https://support.google.com/cloud/answer/13463073)
3. Keep the old URL accessible. Browser storage belongs to each website address. For a shared private household, copy the access code from the existing install and enter it under **Open a private household** at the new address. For a device-only household, use **Export schedule and logos** at the old address, then import the file on the new one. Check the calendar before switching shortcuts. Reconnect any Google integrations and re-enter any personal AI key on the new address.

Build the standalone Android download with `npm run android:local-only`. Publish the resulting APK as a repository release asset. Firebase Spark Hosting accepts the web app and disallows APK uploads.

Build and deploy the Spark rules and Hosting:

```sh
npm run build:spark
npx firebase deploy --project "$STAGING_PROJECT" --config firebase.spark.json --only firestore:rules
node tools/migrate/spark-member-counts.mjs --project "$STAGING_PROJECT"
node tools/migrate/spark-member-counts.mjs --project "$STAGING_PROJECT" --apply
npx firebase deploy --project "$STAGING_PROJECT" --config firebase.spark.json --only hosting
```

On an existing project, run the membership count migration with Application Default Credentials after the new rules are active. It counts sign-in accounts for each legacy household. Child and adult schedule profiles are separate. The first run previews the number of affected families and the second writes missing counts. A rerun verifies none remain. Keep these rules active during a Hosting rollback. Earlier membership rules allow counts to diverge and must be reconciled before using self-service deletion again.

**Delete an account.** Open **Settings → Family & clubs → Account and membership → Delete my account**, then confirm **Delete account**. The app removes the sign-in identity, signs out and clears its cached household data. A sole account holder’s family and schedule are deleted too. An owner with other members transfers ownership to another adult in **Settings → Family & clubs → Family members** first. An interrupted deletion can resume from sign-in. Older sessions may require identity verification. Previous administrator requests do not start a deletion automatically. The public entry point is `/delete-account`.

Deletion retains minimal ID and timestamp markers to prevent stale clients from recreating erased data. Households track departures for cleanup of edit receipts. For members who left before these rules were installed, old receipt metadata can remain under an absent member document. Administrators can remove these receipts under the known historical membership path, or identify retired household IDs from `accountClosures/{uid}/households` and recursively clean their remaining member subcollections while keeping the retirement markers.

## Transfer your current board

For a complete transfer, open **Up next** on the signed-in original board. Scroll below **7 days / 14 days / Month** and choose **Export for Samdag**. Tap **Download JSON** if prompted and save the file on your device. If the published Claude artifact has the older layout, open the original board conversation on your phone. Ask Claude to add a **Download full schedule (.json)** button to that same artifact, reading its live records and including the family profiles and logos in Family Team Sheet version 1 format. A developer can also update the HTML of the same artifact with the built `dist/index.html`. Its existing database supplies the export. For events from the current calendar view, the older board already offers **Export to calendar**.

In the destination household, open **Settings → Schedule files → Import schedule or logos**, choose the JSON, calendar file or original `logos.json`, then tap **Preview import**. Check the household, counts and warnings before choosing **Import**. The complete board export carries schedule profiles, events, weekly activities and their exceptions, tasks, clubs, timetables, breaks and the available logo library. The app matches existing profiles by name and role, keeps IDs for linked schedule items and adds missing records. The review counts existing and conflicting items so repeat imports preserve household edits. The owner’s device shares assigned club crests and matching team crests from the schedule with the household. Opening an existing import online also fills missing team crests on other devices. The complete searchable library stays on the importing device.

A calendar file transfers its dated events and supported weekly activities. Use the complete JSON to carry the other board data. Attachments and the old Google Calendar synchronization are separate from the shared agenda. The calendar reader uses [ICAL.js](https://github.com/kewisch/ical.js).

Use **Settings → Schedule files → Export schedule and logos** to make a portable backup of the current app schedule with the logo library on that device.

Copying a household on the same device also preserves its imported icon library. Private households encrypt that library under a device-held key. Unassigned icons stay on the importing device when you enable sync. Family members receive the crests attached to their schedule. For a device-only family, **Delete from this device** removes the calendar and its library. Leaving a synced family on a device clears that device’s library. Export first to keep a copy.

## Demo and full-service edition

**Shared households.** With the local Firebase emulators running, open the connected app, create an account and a household, then invite a second adult from **Settings → Family & clubs → Family members**. The invitation shows the account currently signed in. Choose **Use a different account** if it was sent to another address. For an Android phone, the connected test APK reaches the same backend over USB. [Open the connected app](http://localhost:15000) · [Android USB setup](android/README.md#try-the-connected-apk-over-usb)

**Offline demo.** Run `npm run android:demo` and install `build/artifacts/samdag-demo.apk` on Android 8 or later. Open **Samdag Demo** for the fictional Autumn Cup schedule. Edits stay on the phone.

- **Add to the calendar.** Tap **+** and choose **Describe an event**, **Enter details** or **Import an image**. For a description, write the event in your own words and tap **Fill in details**. Try “Tomorrow there is a party for Alva from 5pm to 8pm in Lönnvik.” Review the date, person, times, and place, then tap **Add event**. The description works offline. The demo clock starts on Saturday 17 October 2026, so tomorrow is Sunday 18 October. In the offline demo, select a photo and tap **Add event** to save it on that date. You can change the suggested name or add a time. Open the saved entry to see the image again. A connected household can extract entries from an image and review them before saving.
- **Add a weekly series.** Try “Handball training for Alva every Monday starting next week until the end of February, 16:00–18:30, club Northside HF.” Review the weekday, people, times, club and final session, then tap **Save series**. On the demo clock this adds 19 Mondays from 19 October 2026 through 22 February 2027.
- **Family member colors.** In **Settings → Family & clubs → Family members**, tap the colored circle beside a name and pick a swatch. The change saves immediately. For another shade, choose **Custom color**, then **Save custom color**. When adding or editing a profile, you can preview the color beside the name before saving. The next Google Calendar sync uses the closest Google color for that person's upcoming Samdag entries.
- **Household access.** To give someone access on a second phone, a connected household owner opens **Settings → Family & clubs → Family members → Invite an adult** and shares the invitation link.
- **Manage club symbols.** Open **Settings → Family & clubs → Club directory**. Add a club or choose an existing one to upload a crest or pick one from the symbol library. Owners can import the original board’s `logos.json`. Search by name or sport, save a single image, or use **Export all icons (.zip)** for every image and its manifest. **Export logos.json** creates a pack that another phone can import. In a connected household, assigned crests sync with the club. The complete imported library stays on the importing device. The demo includes six fictional symbols.
- **Review and export possible events.** Open **Calendar settings → Calendar subscriptions → Export possible events**. Select the dates you want in one `.ics` file. Open **Details → Confirm in household schedule** when an event becomes a commitment. Its link and attendance choices carry over. To add a tentative school trip, family outing, or game, choose **+ → Enter details**, then set its status to **Possible** under **More details**.
- **Subscribe to updates.** In a connected household, open **Settings → Email & calendars → Calendar subscriptions** and choose **Possible events** to follow tentative dates through confirmation, time changes and cancellation. Choose **Club and team matches** for a sports fixture list. Add the private link to your calendar app to receive changes on its next refresh. A downloaded `.ics` file is a snapshot.

On this Mac, double-click **Open Samdag.command** in Finder. It opens Today in your browser and starts the preview if needed. If it starts a server, keep its Terminal window open while you use the app. Double-click the launcher again after a restart.

Choose **School-day slot** or **Individual lessons** under **School schedule** on Today, above the day agenda, or in Calendar settings. One choice applies to all three on this device. The slot runs from each child's first lesson to their last, including gaps and dated lessons. Tap it to open the breakdown. Bus rides have their own times in both views. The **Calendar legend** in settings explains the status symbols.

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

## Developer testing on Android

Before building, run `npm run test:descriptions` from this directory. It exercises typed and pasted descriptions against the source in a phone-sized browser, including saves and calendar dates. Run `npx playwright install chromium` once if Playwright asks for a browser.

For the updated offline demo, run `npm run android:demo` and install `build/artifacts/samdag-demo.apk`. This builds v0.3.8-demo.

The local Android test package opens the live Firebase emulator app and can pair the native widget. It uses USB forwarding to this computer. Build it again with `npm run android:local` when needed. For the standard Play build, use the HTTPS deployment instructions below.

With the emulator suite running and USB debugging enabled on an Android phone:

```sh
adb reverse tcp:15000 tcp:15000
adb reverse tcp:19099 tcp:19099
adb reverse tcp:18080 tcp:18080
adb install -r build/artifacts/samdag-local.apk
```

Open **Samdag (local)** on the phone and create a fictional household. Long-press the home screen and choose **Widgets → Family agenda** to pair the widget. USB debugging requires approval on the phone. For this loopback test build the browser may display its toolbar. The Play build uses verified HTTPS links.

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

- **web/** contains Today, the shared calendar for sports, work, school and other activities, To-dos, import review, sign-in and household settings. The service worker caches versioned public assets. On a trusted device, the web adapter stores a household-scoped agenda and pending edits in IndexedDB. A rejected edit remains available for resolution. Operator AI keys and the mail relay secret stay on the backend. A parent can use a session-only personal API key or remember it encrypted on their device.
- **shared/** expands dated events, routine preferences and one-date exceptions in household wall time, derives practical meeting times, and generates reminder instants and stable calendar entries. Daylight-saving transitions and exclusive all-day end dates have regression fixtures.
- **functions/** implements the authenticated HTTP API, Firestore import processing and reminder planning and dispatch. All public client writes pass through role and field checks. Original model input is temporary. The database holds proposed and accepted changes, per-household monthly usage, and event-source metadata.
- **email-worker/** receives the actual mail envelope at Cloudflare, parses MIME, and signs the relay to the backend. Matching trusted authenticated sources can update the schedule automatically. Other imports go to review. Each household adult sees their own verification under **Settings → Email & calendars → Email forwarding**.
- **android/** supplies the Trusted Web Activity, Android share handling, notification delegation, and a native resizable Today widget. The credential for the widget is separately revocable and read-only.
- **tools/migrate/** reads the legacy export formats, checks the destination, preserves IDs and verifies a canonical digest of each imported collection.

## Read email and images

Open **Settings → Email & calendars → Import reader** or tap **Reader** while describing an event or choosing a screenshot. The setting lasts for this family’s open session.

| Choice | How it works | Who pays |
|---|---|---|
| On-device rules | English and Swedish text recognition runs on the device. Review a screenshot’s events, times, invitees, venues and reply links before saving. | Free |
| OpenAI or Anthropic with a personal key | The device sends the selected text or image and limited profile context directly to the provider. The key stays in memory by default. Remembering it encrypts a browser-local copy. | The parent’s API account |
| OpenAI or Anthropic paid by Samdag | The full-service backend checks household membership, meters the import and sends it to the configured provider. Full-service imports appear in the household inbox. On the account-based Spark site the adult reviews the suggestions immediately. | Samdag, capped at 40 imports per household per month |

On a phone, open **+ → Import an image** or share a screenshot to Samdag. Choose a chat, invitation, poster or timetable. **Description for the AI** is optional. For example, “Only add Alva’s Friday practice” narrows a chat with several activities. For a timetable, try “Only the Tuesday lessons for Theo.” The description travels with the image and stays out of the saved calendar notes. An offline AI draft keeps both on the device until you reopen it online.

In a funded household, invited adult editors inherit the first configured provider for descriptions, pasted emails and photos. The import form names the reader. Submit the content and review the suggestions before saving. In the free pilot, tap **Read on this device** to scan a notice without a key. The installed web app caches its reader and language files for offline use. To opt into AI, tap **Reader** and choose a personal OpenAI or Anthropic key. **Enter details myself** opens a manual form alongside the image. Review the suggested people, dates and times. When the source and guidance disagree, the review asks you to resolve the conflict. Choose the entries to save. In Settings → Email & calendars → Import reader, personal-key users can choose a model or enter an image- and tool-capable model ID. Choose **Remember API key on this device** to restore the encrypted key, model and Gmail reader preference when reopening the same household. Otherwise a reload clears the key. **Forget saved key** removes the saved and active key. Signing out and switching households remove the saved copy. Adults can override the funded default on their own device. To use Claude for incoming messages, select **Use Claude for Gmail checks** in **Settings → Email & calendars → Import reader**. Checks pause if that key needs re-entry. Open **Email forwarding → Connect Claude** to restore it. With checks enabled, the reader compares existing email invitations with scheduled activities at the same time. For a club meeting, it can recognise one invitation filed under a parent or the household and the existing meeting filed under a child. It checks other possible matches before attaching the invitation. A confirmed match keeps the weekly practice or family event on the calendar. Open **Email forwarding → Matched invitations** to see a match or restore its email copy. The scheduled activity retains access to the saved invitation and its reply link. Pasted mail and imported .eml files use the reader on submission. The optional Google Apps Script uses its own rules.

#### Enable Samdag-funded AI on the account-based site

The operator enables this once per household. An owner or invited adult editor can then submit imports on a new device without entering a provider key. Viewers and encrypted private households have no access to this endpoint. Automatic Gmail checks retain their separate setup.

**Free Firebase Spark with Google Apps Script**

1. Using the production public Firebase web configuration, run `npm run build:spark`. Create a separate standalone Google Apps Script project for the Samdag Claude reader. Copy `build/spark/google-reader/Code.gs` and `appsscript.json` into that project. Keep script editing access with the Samdag operator. The reader needs permission to make external HTTPS requests. It has no Gmail or Calendar scopes.
2. In **Project Settings → Script properties**, set `FUNDED_HOUSEHOLDS` to the existing Firestore household document ID (comma-separated for multiple families), `ANTHROPIC_API_KEY` to the Samdag operator’s Claude API key, and `ANTHROPIC_MODEL` to a tool-capable model available to that API account. Keep the key in the script properties.
3. Deploy the reader as a **Web app**, executing as the deploying operator, accessible to **Anyone**. Samdag authenticates each import with its Firebase ID token and verifies the adult’s current household role through Firestore security rules. The reader stores the usage counter in script properties under a script lock. Removing a household from the list disables access.
4. Set `SAMDAG_CLAUDE_DEPLOYMENT` to the web app deployment ID in the existing Spark Hosting build environment. Rebuild and deploy the existing Hosting site. Accept an adult invitation on a second device and verify that **Claude · paid by Samdag** returns an import for review. Anthropic bills Samdag’s Claude API account and Google Apps Script enforces its service quotas. Firebase stays on Spark. [Google Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)

**Firebase Functions on Blaze**

1. Enable billing on the Firebase project and configure Samdag’s Anthropic identity using the federation or Secret Manager setup in the deployment instructions below. Set `SAMDAG_AI_PROVIDERS=anthropic` and select a model that the operator’s provider account can access.
2. Build the server with `npm run build` and deploy only `functions:householdReader` with `firebase deploy --config firebase.json --only functions:householdReader --project PROJECT_ID`. Provide the runtime identity and model configuration to the deployed function.
3. In the project’s Firestore database, create `samdagAiHouseholds/HOUSEHOLD_ID` using the existing account household’s document ID. Set the boolean field `enabled` to `true`. Only the operator can grant funding. Set it to `false` to stop further funded requests.
4. Build the existing Hosting release with its normal configuration plus `SAMDAG_FUNDED_IMPORTS=1` and deploy Hosting. In the app, open **Settings → Email & calendars → Import reader** as an invited adult. The selected reader shows **Claude · paid by Samdag**. Each submitted request reserves one of the household’s 40 monthly imports.

The defaults are OpenAI `gpt-4.1-mini` through the Responses API and Anthropic `claude-haiku-5-5` through Messages. Personal-key users can also choose Claude Sonnet 5.5, Claude Opus 5.5 or enter a custom model ID. [Anthropic model IDs](https://platform.claude.com/docs/en/models/overview) The Spark build offers the funded reader to eligible account households when the operator enables it. The build command `npm run android:local-ai` produces `build/artifacts/samdag-local-ai.apk` as a separate local-calendar Android app with network access to the two provider endpoints. The offline package uses `npm run android:local-only`. [OpenAI image inputs](https://developers.openai.com/api/docs/guides/images-vision) · [Anthropic vision](https://platform.claude.com/docs/en/build-with-claude/vision)

## Deploy a test or public instance

1. Provision a Firebase project on a billing-enabled plan. Enable Firestore, a default Storage bucket, Firebase Hosting, Authentication (Google and email/password), Cloud Messaging, Cloud Functions, and scheduled functions. Choose Firestore and Storage locations before creating them. Functions are configured for `europe-west1`. Add the public hostname to Firebase Auth’s authorized domains.
2. Obtain the public Firebase web-app configuration and Web Push VAPID public key. Set `FIREBASE_WEB_CONFIG` to the JSON object and `WEB_PUSH_VAPID_KEY` to the public key in the build environment. Set `PRIVACY_CONTACT` to the operator’s public contact address for the privacy notice at `/privacy`. Set `APP_ORIGIN` to the app’s HTTPS origin, `FORWARD_DOMAIN` to the inbound mail subdomain and `SAMDAG_AI_PROVIDERS` to `openai`, `anthropic` or a comma-separated list. The first provider reads incoming server mail. The default is Anthropic. Override `OPENAI_MODEL` or `ANTHROPIC_MODEL` when needed. Set `ANDROID_SHA256` to the comma-separated SHA-256 certificate fingerprints for the Android build(s) this origin should trust.
3. Store the mail relay’s `INBOUND_HMAC_SECRET` in Firebase Secret Manager. To run funded imports with short-lived credentials, set `SAMDAG_AI_AUTH=federation` and `SAMDAG_AI_SERVICE_ACCOUNT` to the Google service account attached to the import worker. Grant that worker access to its Firebase import jobs and temporary Storage objects. Bind the provider’s trust rule to that service account’s numeric subject, the Google issuer and the intended audience. For OpenAI set `OPENAI_IDENTITY_PROVIDER_ID` and `OPENAI_SERVICE_ACCOUNT_ID`. For Anthropic set `ANTHROPIC_ORGANIZATION_ID`, `ANTHROPIC_FEDERATION_RULE_ID` and, for a multi-workspace rule, `ANTHROPIC_WORKSPACE_ID`. Use `OPENAI_WIF_AUDIENCE` or `ANTHROPIC_WIF_AUDIENCE` if the trust rule uses a custom audience. Each import exchanges a Google ID token for a short-lived provider token in the worker. Deployments using `SAMDAG_AI_AUTH=api-key` instead bind the selected providers’ Secret Manager keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`). Set an AI spending limit and alerts on the provider account. The application also enforces a monthly input cap of 40 per household. [OpenAI Google Cloud setup](https://developers.openai.com/api/docs/guides/workload-identity-federation/google-cloud) · [Anthropic federation setup](https://platform.claude.com/docs/en/manage-claude/wif-providers/gcp)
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
