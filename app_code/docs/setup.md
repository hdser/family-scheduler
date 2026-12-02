# Setting up the real app

These need your accounts, so they are done by hand once. Use an EU location everywhere:
the household data includes children's schedules.

## 1. Firebase project

1. Create a project in the Firebase console and switch it to the pay-as-you-go plan
   (Cloud Functions need it). Then set budget alerts: Google Cloud console → Billing →
   Budgets & alerts → Create budget, scoped to this project. For example, use a monthly
   amount of 25 with alerts at 50%, 90% and 100%. Alerts only email you; they don't stop
   spending.
2. **Firestore**: create the database in `eur3` or `europe-west1`. The location can't be
   changed later.
3. **Authentication**: enable Google sign-in. Under Settings → Authorized domains, keep
   `<project-id>.web.app`.
4. **Hosting**: nothing to create; `firebase deploy` sets it up.
5. **Cloud Messaging**: Project settings → Cloud Messaging → Web Push certificates →
   Generate key pair. That's `VITE_FIREBASE_VAPID_KEY`.
6. **Web app**: Project settings → General → Add app → Web. Copy its config into
   `web/.env.production` (see `web/.env.example`). Use `<project-id>.web.app` as
   `VITE_FIREBASE_AUTH_DOMAIN`, so sign-in works inside the installed app.
7. In this folder: `cp .firebaserc.example .firebaserc` and put in the project id.
8. **Who runs it**: put your name (or company) and a contact address in
   `web/.env.production` as `VITE_LEGAL_NAME` and `VITE_LEGAL_EMAIL`. They appear on
   `/privacy.html` and `/terms.html`. Have both pages reviewed before sign-up opens to
   everyone. The board holds children's schedules, and Claude may read messages outside
   the EU.

## 2. Claude API key

1. Create a key in the Claude Console, in a workspace with a monthly spend limit
   (Settings → Limits). The limit is a hard stop: reading pauses until the next month, and
   adding things by hand keeps working.
2. Store it as a Firebase secret (it never reaches the phone):

   ```bash
   npx firebase functions:secrets:set ANTHROPIC_API_KEY
   ```

3. `cp functions/.env.example functions/.env`. Every signed-in parent can use "Fill in from
   a message" within the monthly cap (`AI_MONTHLY_LIMIT`, 40 reads per household); list
   addresses in `AI_ALLOWED_EMAILS` to keep it to a few people while you try it.

## 3. Email forwarding (optional, can come later)

Needs a domain on Cloudflare. Follow `email-worker/README.md`: Email Routing for a subdomain
such as `in.example.com`, the `INTAKE_SECRET` on both sides, the worker deployed, and a
catch-all rule sending mail to it. Then set `INBOUND_DOMAIN=in.example.com` in
`functions/.env`. Households get their address in Settings → Email.

## 4. Deploy

```bash
npm run deploy
```

Then open `https://<project-id>.web.app` on an Android phone in Chrome, sign in, and use
Chrome's menu → *Add to home screen*. That already gives offline, sharing into the app
and notifications. The widget needs the Android app.

To bring your family's existing board over, see `tools/migrate/README.md`.

## 5. App Check (before opening sign-up)

App Check makes the database and the functions answer only the Team Sheet page, not
scripts that copy its public config.

1. Google Cloud console → Security → reCAPTCHA → Create key: type Website, with the domain
   `<project-id>.web.app` (and your own domain, if any).
2. Firebase console → App Check → Apps → your web app → reCAPTCHA Enterprise. Paste the
   key's id there and as `VITE_APPCHECK_SITE_KEY` in `web/.env.production`. Deploy.
3. After a few days, App Check → APIs shows how many requests are verified. When nearly all
   of them are, turn on **Enforce** for Cloud Firestore and set `APP_CHECK=true` in
   `functions/.env`. Then deploy again.

The widget, calendar links and the Email Worker use `/api` with their own keys, so they
keep working.

## 6. Google Play

1. Create a Google Play developer account (one-off fee). Start early: identity
   verification takes time.
2. Create the app with the package name in `android/gradle.properties`
   (`teamsheet.applicationId`, also `VITE_ANDROID_PACKAGE`). It can't change later.
3. Build and upload the app bundle (see `android/README.md`) to **Internal testing**,
   which has no waiting period, and add your family's Google accounts as testers.
4. In Play Console → Setup → App signing, copy the **SHA-256 certificate fingerprint**
   of the app signing key. Rebuild and deploy the web app with:

   ```bash
   ANDROID_PACKAGE=app.familyteamsheet ANDROID_CERT_SHA256=<fingerprint> npm run deploy
   ```

   This publishes `/.well-known/assetlinks.json`, so the app opens without a browser bar.
5. Before a public release, a new personal developer account must run a **closed test
   with at least 12 testers opted in for 14 days in a row**. New apps must target API 36
   (`android/app/build.gradle.kts` already does).
6. In the store listing, the **privacy policy** is `https://<project-id>.web.app/privacy.html`.
   For the Data safety form's account deletion link, use
   `https://<project-id>.web.app/privacy.html#delete`.
