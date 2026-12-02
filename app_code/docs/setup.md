# Setting up the real app

These need your accounts, so they are done by hand once. Use an EU location everywhere:
the household data includes children's schedules.

## 1. Firebase project

1. Create a project in the Firebase console and switch it to the pay-as-you-go plan
   (Cloud Functions need it). Set a budget alert in Google Cloud Billing.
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

## 2. Claude API key

1. Create a key in the Claude Console, in a workspace with a monthly spend limit.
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

## 5. Google Play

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
