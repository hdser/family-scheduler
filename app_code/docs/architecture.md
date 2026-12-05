# How Team Sheet works

This page maps what is built in `app_code/`: the pieces, the data, and the main
flows. Most boxes name the files that do the work, so you can also use it to find code.
GitHub draws the diagrams. To view them elsewhere, paste a block into https://mermaid.live.

## 1. The pieces

```mermaid
flowchart TB
  subgraph phone["Android phone"]
    share["Share sheet<br/>WhatsApp · Mail · Photos"]
    app["Team Sheet app<br/>the web app in Chrome, in a thin<br/>Android package · web/ · android/"]
    widget["Today widget<br/>Jetpack Glance · android/"]
  end

  subgraph firebase["Firebase · europe-west1"]
    hosting["Hosting<br/>web app files · /api/**"]
    auth["Auth<br/>Google sign-in"]
    store[("Firestore<br/>families/{fid}/…")]
    fns["Functions<br/>functions/"]
    fcm["Cloud Messaging"]
  end

  email["Club or school email"] --> worker["Cloudflare Email Worker<br/>email-worker/"]
  claude["Claude API"]
  cals["Calendar apps"]

  share -->|"text and images"| app
  widget -->|"tap opens the event"| app
  app -->|"loads, then works offline"| hosting
  app -->|"sign in"| auth
  app <-->|"board data, synced live"| store
  app -->|"callables"| fns
  widget -->|"agenda, read-only key"| hosting
  hosting -->|"/api/**"| fns
  fns <--> store
  fns -->|"reminders, change alerts"| fcm
  fcm -->|"push"| app
  worker -->|"POST /api/intake, signed"| hosting
  fns <-->|"reads messages and email"| claude
  cals -->|"subscribe to /api/ics/…"| hosting
```

- **One web app, three ways to run it.** It runs in Chrome as is. The connected Android app
  shows the same pages full screen in Chrome. The demo APK carries the built pages inside it.
- **One planner for everything.** `shared/` (plan, time, match, reminders, ics, widget-feed)
  runs in the browser and in Functions. So the app, widget, reminders and calendar feeds all
  agree on what is coming up.
- **The server holds the prompts and the rules.** The phone sends only the message and
  pictures. Functions write the prompt, call Claude, and decide what gets applied.

## 2. Inside the app on the phone

```mermaid
flowchart LR
  twa["Team Sheet app<br/>Chrome · Trusted Web Activity"] --> main
  demoapp["Team Sheet Demo<br/>WebView · pages inside the APK"] --> main
  main["main.js<br/>start-up"] --> board["board/board.js<br/>the original board"]
  main --> around["account.js · review.js<br/>push.js · banner.js"]
  board -->|"window.claude.use(…)"| shim["runtime/shim.js"]
  shim --> fsdb["firestore-db.js<br/>Firestore with a copy<br/>on the phone"]
  shim --> memdb["memory-db.js<br/>demo · saved on the phone"]
  shim --> ai["ai.js<br/>readMessage"]
  memdb -->|"TeamSheetNative.saveAgenda"| widget["Today widget"]
  sw["sw.js · service worker<br/>offline shell · share inbox<br/>notifications"] --> links["share.js · deeplink.js<br/>open the add sheet<br/>or an event"]
  links --> board
```

The board is the original artifact page and runs unchanged. It still calls
`window.claude.use("db")` and similar. `runtime/shim.js` answers those calls with
Firestore. In the demo, it answers them from memory that is saved on the phone, which also
feeds the demo's widget. The connected app's widget gets its agenda from the server instead
(section 7).

## 3. Opening the app

```mermaid
flowchart TD
  open(["App opens · main.js"]) --> link{"Page is /widget/link?"}
  link -->|yes| wl["widget-link.js<br/>gets a one-time code for the widget"]
  link -->|no| mode{"Demo build?"}
  mode -->|yes| demo["memory-db.js with the sample family<br/>dates moved to this week"]
  mode -->|no| signed{"Signed in?"}
  signed -->|no| gate["gate.js<br/>Sign in with Google"] --> signed
  signed -->|yes| invite{"Invite code<br/>in the link?"}
  invite -->|yes| accept["acceptInvite<br/>joins that household"] --> member
  invite -->|no| member{"Member of<br/>a household?"}
  member -->|no| onboard["onboarding.js<br/>name · time zone · people<br/>or try the sample"] --> create["household.js<br/>creates the household"] --> fsdb
  member -->|yes| fsdb["firestore-db.js<br/>reads families/{fid}"]
  fsdb --> boardstart
  demo --> boardstart["Board starts<br/>board-css.js gives each person a colour"]
  boardstart --> after["Around the board<br/>account.js settings · back.js · deeplink.js<br/>share.js · review.js · banner.js"]
```

## 4. The data

```mermaid
flowchart LR
  subgraph phones["Written from the board · firestore.rules: members read, owner and adults write"]
    direction TB
    family["families/{fid}<br/>name · time zone · trusted senders"]
    people["…/people/{pid}<br/>kid or adult · name · order"]
    boarddata["…/events · todos · routine<br/>clubs · timetable · breaks"]
    user["users/{uid}<br/>notification switches<br/>devices/{id}: push token"]
  end
  subgraph server["Written only by Functions"]
    direction TB
    members["…/members/{uid}<br/>owner · adult · viewer<br/>the owner's own is made with the household"]
    review["…/review/{id}<br/>Needs review"]
    feeds["…/feeds/{hash}<br/>calendar links"]
    intake["…/intake/{id} · …/meta<br/>emails already read · sync log"]
    invites["invites/{code} · inboxes/{address}"]
    widgettok["widgetCodes/{code} · widgetTokens/{hash}"]
    reminders["reminders/{id}<br/>fireAt in UTC · sentAt"]
    usage["usage/{fid}_{month}<br/>Claude reads this month"]
  end
```

Field by field: [data-model.md](data-model.md).

## 5. A coach's email becomes a corrected meeting time

This is the first release's goal: nobody has to type the change in again.

```mermaid
sequenceDiagram
  autonumber
  actor Coach
  participant Mail as Parent's mailbox<br/>Gmail filter
  participant CF as Cloudflare<br/>Email Worker
  participant Fn as Functions<br/>api /intake · intake.js
  participant Claude as Claude API
  participant DB as Firestore
  participant Rem as reminders.js
  participant Phones as Phones<br/>board · widget · calendar app

  Coach->>Mail: Meeting moved to 16:30
  Mail->>CF: forward to the household's private address
  CF->>Fn: POST to, from, raw email + HMAC signature
  Fn->>Fn: check the signature, find the household, skip a repeat
  Fn->>DB: read people, clubs, members and upcoming events
  Fn->>Claude: the email, its images and PDFs, and the household's upcoming events
  Claude-->>Fn: items: add, update an event, or cancel an event
  alt trusted sender, certain, clear date and child, add or update
    Fn->>DB: update the event, keep the family's answers, add a history line
  else cancellation, unsure, or another sender
    Fn->>DB: review/{id} for a parent
    Phones->>Fn: a parent taps Apply (applyReview) or Dismiss
    Fn->>DB: apply it
  end
  DB-->>Phones: the board updates live
  DB->>Rem: onBoardWrite: plan this household's reminders again
  Rem->>Phones: change alert to the other parents (FCM)
  Phones->>Fn: widget: GET /api/widget/agenda every 30 min
  Phones->>Fn: calendar app: GET /api/ics/… every few hours
```

## 6. Sharing a screenshot into the app

```mermaid
sequenceDiagram
  autonumber
  actor Parent
  participant Android as Android<br/>share sheet
  participant SW as Service worker<br/>sw.js
  participant Page as Web app<br/>share.js · add sheet
  participant Fn as readMessage<br/>ai.js · usage.js
  participant Claude as Claude API
  participant DB as Firestore

  Parent->>Android: Share → Team Sheet
  Android->>SW: POST /share with the text and images
  SW->>SW: keep it in the share inbox
  SW-->>Page: open /?share=id
  Page->>Page: put it in the add sheet
  alt online
    Page->>Fn: kind, text and images only
    Fn->>Fn: check the monthly cap, write the prompt from the household's people and clubs
    Fn->>Claude: request with a JSON schema (schemas.js)
    Claude-->>Fn: event fields
    Fn-->>Page: fill in the form
    Page->>Page: offer to update a matching event instead of adding one
  else offline
    Page->>Page: keep it in the inbox, the status line says so
  end
  Parent->>Page: check the details, tap Save
  Page->>DB: write (queued on the phone while offline)
  Note over Android,Page: In the demo app, DemoActivity passes the share to the page itself, and reading a message needs an account.
```

## 7. The Today widget

```mermaid
sequenceDiagram
  autonumber
  actor Parent
  participant W as Today widget<br/>TodayWidget.kt
  participant Pair as ConnectActivity<br/>PairActivity
  participant Tab as Chrome tab<br/>/widget/link
  participant Fn as Functions<br/>widget.js · api.js
  participant App as Team Sheet app

  Parent->>W: add the widget, tap it to connect
  W->>Pair: open ConnectActivity
  Pair->>Tab: Custom Tab, already signed in
  Tab->>Fn: createWidgetCode
  Fn-->>Tab: one-time code
  Tab->>Pair: teamsheet://widget-pair with the code
  Pair->>Fn: POST /api/widget/token
  Fn-->>Pair: read-only key for this household
  loop every 30 minutes, and when the refresh mark is tapped
    W->>Fn: GET /api/widget/agenda with the key
    Fn-->>W: the next 7 days (shared/widget-feed.js)
    W->>W: save it in AgendaStore, redraw
  end
  Parent->>W: tap an item
  W->>App: open the app at that event (deeplink.js)
  Note over W,App: The demo app needs no pairing: after each edit the page hands the widget its agenda (TeamSheetNative.saveAgenda).
```

## 8. Reminders and change alerts

```mermaid
flowchart LR
  write["A board change<br/>events · routine · people"] -->|"onBoardWrite"| plan
  six["Every 6 hours<br/>replanReminders"] --> plan
  plan["Plan the household's reminders<br/>shared/plan.js + shared/reminders.js<br/>a moved time moves its reminder<br/>a cancelled event loses it"] --> docs[("reminders/{id}<br/>fireAt in UTC · sentAt")]
  write -->|"an event changed or was cancelled"| alert["Change alert for the other parents<br/>held 21:00 to 07:00 unless the event is today"] --> docs
  docs -->|"due and not sent"| send["Every 5 minutes<br/>sendReminders"]
  send --> who["Each member's switches<br/>users/{uid}.notify"] --> fcm["Cloud Messaging<br/>to each of that person's phones"] --> sw["sw.js shows it<br/>a tap opens the event"]
```

## Status on 2 December 2026

| Build step | Done and tested here | Still to do |
|---|---|---|
| 1. Prove Android | Connected app, widget pairing, share target, test push. Demo APK published as a pre-release | Run the checks in [android/README.md](../android/README.md) on a Pixel and a Samsung from Play internal testing |
| 2. Private agenda | Households with any number of people, invites, security rules, offline edits, onboarding | Nothing in code |
| 3. Intake, alerts, feeds | Reading messages with a monthly cap, email intake with Needs review, reminders and change alerts, calendar feeds, widget on real data | Run against the real Claude API, Cloud Messaging and Cloudflare email |
| 4. Pilot, then sign-up | Import of the family's current board (`tools/migrate/`), with a test that restores a household from its export. Download, household deletion and account deletion in Settings. Privacy and terms pages. App Check, ready but off | Run the import on the real data, then two weeks alongside the old board. Have the privacy and terms pages reviewed. Turn on App Check, then Play's 12 testers for 14 days |

Everything in steps 1 to 3 runs in tests against the Firebase emulators. Nothing is deployed
yet. First, the accounts in [setup.md](setup.md) are needed: a domain, a Firebase project,
Cloudflare, an Anthropic API key and a Google Play developer account.
