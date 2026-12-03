# Family Team Sheet architecture and release status

The **Spark shared agenda** is live for phone testing. Firebase Hosting serves the app. Each phone signs in with Firebase Authentication and submits edits directly to Firestore. Security rules check membership and permissions, transactions detect conflicting changes, and snapshot listeners deliver the saved result to the other phone. [Open staging](https://phoneapp-bf45e.web.app/) · [Spark setup and tests](README.md#test-the-free-shared-agenda-on-android)

The **v0.3.7 Android demo** saves its fictional schedule on the phone. The **full-service edition** adds the server features shown below. Its integration tests run against Firebase emulators. Public release still needs physical-device acceptance and the family migration trial. [Android demo release](https://github.com/hdser/family-scheduler/releases/tag/app-codex-android-demo-v0.3.7)

## How the demo and full-service edition fit together

![How the offline and connected apps store the schedule, process imports, and deliver updates](docs/diagrams/system.png)

[View full-size image](docs/diagrams/system.png) · [Mermaid source](docs/diagrams/system.mmd)

**What parents see.** Today, Calendar and To-dos use one web interface. Calendar settings controls the week layout, timeline hours, category filters and visibility of possible, skipped and cancelled occurrences. The **+** button lets a parent describe an event, enter details or import an image. Sports, work, school and other activities share the same household schedule. The browser and the connected Android package load that interface from Firebase Hosting. The Android package uses a Trusted Web Activity (TWA) and adds the native widget. The demo APK bundles its own copy of the interface and fictional data. [Web screens](web/screens.js) · [Android demo build](android/demo/bundle.mjs) · [Connected Android launcher](android/app/src/main/java/app/family/teamsheet/BoardActivity.kt)

**How two phones stay in sync.** Firebase Auth establishes the adult’s identity. An account and a child’s schedule profile are separate records. A phone sends an edit to the API with an ID token, a request ID and the original values of the fields it changed. The API checks household membership, role and field permissions, then applies the edit in a Firestore transaction. Firestore listeners deliver the saved change to other authorized devices. Two adults can change the venue and attendance independently. Competing edits to the same field go to conflict resolution. [Web data adapter](web/adapter.js) · [Firebase client](web/cloud.js) · [Write transaction](functions/store.js) · [Read permissions](firestore.rules)

**What survives offline.** The connected web app caches its shell. Enabling trusted-device storage also saves the recent household agenda and pending edits in IndexedDB. The app replays them when it is open and connected. Shared screenshots or text can wait as local drafts. The standalone demo stores calendar entries and their original photos together in IndexedDB. Its JSON export includes the schedule fields and omits the local photo files. [Service worker](web/sw.js) · [Device storage](web/local.js) · [Demo data adapter](web/demo.js)

**How the schedule leaves the app.** The connected Android widget pairs through the signed-in app and receives its own revocable, read-only credential. A calendar app can subscribe to family activities, one person’s work shifts, possible events, or a club or team’s matches. A possible-events subscription follows a proposed event through confirmation, rescheduling and cancellation under the same calendar ID. Both app editions can also export selected possible events as a one-time calendar file. [Widget pairing and calendar feeds](functions/delivery.js) · [Calendar export tests](tests/match-calendars.test.js)

## A coach moves the cup meeting from 08:30 to 08:15

![How a coach’s corrected meeting time reaches the shared schedule through automatic matching or parent review](docs/diagrams/correction.png)

[View full-size image](docs/diagrams/correction.png) · [Mermaid source](docs/diagrams/correction.mmd)

The worker routes mail by its envelope recipient. The model proposes facts, and the server decides what can change. Automatic corrections require an authenticated, trusted sender, reliable source chronology, and a matching event that can safely be updated. A manually forwarded wrapper with an uncertain original date goes to review. Cancellations also require review. The import allowance is 40 unique inputs per household per month. Raw input is temporary. [Email relay](email-worker/index.js) · [Intake, extraction and review](functions/imports.js)

The game still starts at **09:00**. Today uses **08:15** as the practical arrival time. The widget gets that time on its next refresh. A subscribed calendar gets the revised event under the same ID when its client refreshes. If the correction arrives before **07:15**, the default one-hour alert moves from **07:30** to **07:15**. Dispatch checks the current schedule, membership and reminder preferences before sending, so the old **07:30** job is suppressed. [Shared scheduling rules](shared/schedule.js) · [Backend delivery](functions/delivery.js) · [Android widget refresh](android/app/src/main/java/app/family/teamsheet/AgendaWorker.kt)

## What is finished

| Area | Evidence and remaining work |
|---|---|
| Spark shared agenda | One caregiver invited a second on the hosted site, and independent edits to the venue and attendance survived a reload on both accounts. Emulator tests also cover competing offline edits, read-only access, household switching and clearing trusted data on sign-out. The staging APK opened a verified event link on Android 15. Physical Pixel and Samsung testing remains open. |
| Downloadable phone demo | The Android 15 emulator upgraded from v0.3.6 to v0.3.7 and kept the selected person, venue edit and attendance. In airplane mode it opened all three ways to add an event and used Android Back to return to the menu. The calendar reopened with the chosen first weekday, timeline hours and event visibility. Physical-device testing remains open. |
| Connected family schedule | Two phone-sized browser sessions against Firebase emulators covered a copied invitation, switching to the invited account, shared edits, offline conflicts and household isolation. The installed USB test APK on an Android 15 emulator created a household and event, accepted the invitation as a second caregiver, then reopened the event from a cold start with its attendance intact. |
| Email, AI and reminders | Relay authentication, import review, duplicate handling and reminder suppression have automated coverage. Emulator runs use predefined extraction results and synthetic push delivery. Live routing, model extraction and closed-app notification delivery still need an end-to-end trial. |
| Today and offline edits | Today groups all-day, in-progress, and later activities using the household clock. A timed commitment moves into **In progress** at its meeting time when one is set. The phone journey checks that a parent can reopen the exact event. A separate two-caregiver test checks that a conflicting offline venue edit survives a sign-out attempt, a household-switch attempt and a reload until the caregiver resolves it. |
| Connected Android and family rollout | The TWA, widget pairing, revocation and private feeds have implementations. Remaining release gates include verified Play signing and app links, real share, push and widget journeys on a Pixel and Samsung, production configuration and a two-week comparison with the existing board before switching the family over. |

[Phone tests](tests/phone.spec.js) · [Two-caregiver journey](tests/household-phone.spec.js) · [Backend emulator tests](tests/backend-firebase.test.js) · [Android acceptance guide](android/README.md#internal-track-acceptance) · [Deployment and migration](README.md#deploy-a-test-or-public-instance)
