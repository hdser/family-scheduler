# Family Team Sheet architecture and release status

The **v0.3.0 Android demo is released**. It runs offline and saves the family schedule on the phone. The **connected household app is in testing**. Its core flows run against Firebase emulators. Public release still needs a production deployment, real-device acceptance, and the family migration trial. This summary covers the implementation at `1d4b520` on 2 December 2026. [Android demo release](https://github.com/hdser/family-scheduler/releases/tag/app-codex-android-demo-v0.3.0)

## How the pieces fit together

```mermaid
flowchart TB
    subgraph Front["Frontend · same web screens and scheduling rules"]
        Demo["Offline Android demo<br/>Bundled WebView"] -->|Reads and saves| Local[("Schedule on this phone")]
        App["Connected frontend<br/>Browser, installed web app, or Android TWA"]
    end

    Auth["Firebase Authentication"] -->|Signed-in identity| App
    App -->|Edits with ID token| API["Cloud Functions API<br/>Membership, roles and field checks"]
    API -->|Validated changes| DB[("Cloud Firestore<br/>Household schedule and review inbox")]
    DB -->|Live updates| App

    Mail["Forwarded email"] --> Relay["Cloudflare Email Worker"]
    Relay -->|Signed delivery| Import["Import processor<br/>AI extraction and server matching"]
    API -->|Shared text or images| Import
    Import -->|Accepted edits or review items| DB

    DB -->|Current schedule| Outputs["Cloud Functions<br/>Apply shared scheduling rules"]
    Outputs -->|On widget refresh| Widget["Paired Android Today widget"]
    Outputs -->|On calendar refresh| Feed["Private iCalendar feed"]
    Outputs -->|When a reminder is due| Push["Firebase Cloud Messaging<br/>Web push to a registered device"]
```

**What parents see.** Today, Calendar and To-dos use one web interface. Sports, work, school and other activities are filters over the same household records. The browser and the connected Android package load that interface from Firebase Hosting. The Android package uses a Trusted Web Activity (TWA) and adds the native widget. The demo APK bundles its own copy of the interface and fictional data. [Web screens](web/screens.js) · [Android demo build](android/demo/bundle.mjs) · [Connected Android launcher](android/app/src/main/java/app/family/teamsheet/BoardActivity.kt)

**How two phones stay in sync.** Firebase Auth establishes the adult’s identity. An account and a child’s schedule profile are separate records. A phone sends an edit to the API with an ID token, a request ID and the original values of the fields it changed. The API checks household membership, role and field permissions, then applies the edit in a Firestore transaction. Firestore listeners deliver the saved change to other authorized devices. Two adults can change the venue and attendance independently. Competing edits to the same field go to conflict resolution. [Web data adapter](web/adapter.js) · [Firebase client](web/cloud.js) · [Write transaction](functions/store.js) · [Read permissions](firestore.rules)

**What survives offline.** The connected web app caches its shell. Enabling trusted-device storage also saves the recent household agenda and pending edits in IndexedDB. The app replays them when it is open and connected. Shared screenshots or text can wait as local drafts. The standalone demo saves directly to its local database. [Service worker](web/sw.js) · [Device storage](web/local.js) · [Demo data adapter](web/demo.js)

**How the schedule leaves the app.** The connected Android widget pairs through the signed-in app and receives its own revocable, read-only credential. A calendar app can subscribe to a private family feed, one person’s work shifts, or a club or team’s matches. Both editions can export selected possible matches as a one-time calendar file. [Widget pairing and calendar feeds](functions/delivery.js) · [Match export tests](tests/match-calendars.test.js)

## A coach moves the cup meeting from 08:30 to 08:15

```mermaid
sequenceDiagram
    participant Mail as Email Worker
    participant In as Import Functions
    participant AI as Anthropic
    participant DB as Firestore
    participant App as Family app
    Mail->>In: Signed email and envelope recipient
    In->>DB: Deduplicate and reserve monthly allowance
    Note over In,DB: A new import job references temporary input in Cloud Storage
    In->>AI: Extract facts from notice and household context
    AI-->>In: Proposed meeting time and event details
    alt Trusted newer correction with one safe match
        In->>DB: Merge 08:15 into the existing event
    else Ambiguous match or uncertain source date
        In->>DB: Save proposal in review inbox
        DB-->>App: Show current and proposed values
        App->>In: Parent chooses the event and approves
        In->>DB: Recheck fields and apply approved change
    end
    DB-->>App: Both parents see 08:15 and the existing Going choice
```

The worker routes mail by its envelope recipient. The model proposes facts, and the server decides what can change. Automatic corrections require an authenticated, trusted sender, reliable source chronology, and a matching event that can safely be updated. A manually forwarded wrapper with an uncertain original date goes to review. Cancellations also require review. The import allowance is 40 unique inputs per household per month. Raw input is temporary. [Email relay](email-worker/index.js) · [Intake, extraction and review](functions/imports.js)

The game still starts at **09:00**. Today uses **08:15** as the practical arrival time. The widget gets that time on its next refresh. A subscribed calendar gets the revised event under the same ID when its client refreshes. If the correction arrives before **07:15**, the default one-hour alert moves from **07:30** to **07:15**. Dispatch checks the current schedule, membership and reminder preferences before sending, so the old **07:30** job is suppressed. [Shared scheduling rules](shared/schedule.js) · [Backend delivery](functions/delivery.js) · [Android widget refresh](android/app/src/main/java/app/family/teamsheet/AgendaWorker.kt)

## What is finished

| Area | Evidence and remaining work |
|---|---|
| Downloadable phone demo | Released on GitHub. Direct upgrades from v0.1.0 and v0.2.0 preserved edits on an Android 15 emulator. Offline navigation, attendance, club files and calendar exports passed. |
| Connected family schedule | Two browser sessions against Firebase emulators demonstrated invitations, shared edits, reconnecting after an offline conflict and isolation between households. |
| Email, AI and reminders | Relay authentication, import review, duplicate handling and reminder suppression have automated coverage. Emulator runs use predefined extraction results and synthetic push delivery. Live routing, model extraction and closed-app notification delivery still need an end-to-end trial. |
| Remaining product details | The original plan calls for distinct Today sections for all-day and in-progress activities. Today currently groups them in one daily list. Signing out with an unresolved offline edit conflict can also discard the local conflict draft. |
| Connected Android and family rollout | The TWA, widget pairing, revocation and private feeds have implementations. Remaining release gates include verified Play signing and app links, real share, push and widget journeys on a Pixel and Samsung, production configuration and a two-week comparison with the existing board before switching the family over. |

[Phone tests](tests/phone.spec.js) · [Two-caregiver journey](tests/household-phone.spec.js) · [Backend emulator tests](tests/backend-firebase.test.js) · [Android acceptance guide](android/README.md#internal-track-acceptance) · [Deployment and migration](README.md#deploy-a-test-or-public-instance)
