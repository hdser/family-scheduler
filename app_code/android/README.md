# Team Sheet for Android

A thin package around the web app, plus a native widget:

- **The app** is the web app full screen in Chrome (a Trusted Web Activity, via
  `androidbrowserhelper`). Updates to the web app reach phones without a Play release.
- **Share → Team Sheet** from WhatsApp, Mail or Photos sends text and images to the web
  app's share target (`/share`), which opens them in the add sheet.
- **Notifications** from the web app appear as Team Sheet's own (`DelegationService`).
- **The Today widget** (`widget/TodayWidget.kt`, Jetpack Glance) shows the household's
  next commitment and when to be there, then what follows. It refreshes every 30 minutes
  and keeps the last agenda for when the phone is offline. Tapping an item opens it in the
  app. Connecting it is described in `../docs/decisions.md`.

## Two builds

- **connected** (`app.familyteamsheet`): the real app described above, for Google Play.
- **demo** (`app.familyteamsheet.demo`, "Team Sheet Demo"): the web app bundled inside the APK
  with the fictional sample family; no account, no server, works in airplane mode, edits stay
  on the phone. Sharing into the app and the Today widget work too (the page hands the widget
  its agenda). Built from `../web/dist`, so build the web app first.

GitHub Actions builds both on every push and keeps the demo APK as a download
(**team-sheet-demo-apk** on the run's page). Pushing a tag like `app-code-android-demo-v0.2.0`
also publishes it as a pre-release (`DEMO_RELEASE.md` is its description).

## Build

Needs Android Studio (or JDK 17 with the Android SDK, platform 36).

1. Set the web app's domain in `gradle.properties` (`teamsheet.host`), and the package
   name if you want a different one (`teamsheet.applicationId`).
2. Open this folder in Android Studio and let it sync. It creates the Gradle wrapper
   (`gradlew`); from a terminal with Gradle 8.14 installed, `gradle wrapper` does the same.
3. Debug builds: Run in Android Studio (pick the build variant), or `./gradlew assembleConnectedDebug` / `assembleDemoDebug`. The demo needs `npm run build` in `app_code/` first.
4. Release bundle for Play: create an upload key (Build → Generate Signed Bundle), describe
   it in `keystore.properties` (not committed):

   ```text
   storeFile=/path/to/upload.jks
   storePassword=…
   keyAlias=upload
   keyPassword=…
   ```

   then `./gradlew bundleConnectedRelease` and upload `app/build/outputs/bundle/connectedRelease/app-connected-release.aab`.

After the first upload, publish the Play app-signing key's fingerprint as
`/.well-known/assetlinks.json` on the web app (`../docs/setup.md`, step 4). Until then the
app shows a small browser bar at the top.

## Checks on real phones (step 1)

On a Pixel and a Samsung, from Play internal testing:

1. Install, open, sign in.
2. Add the widget, connect it, and tap an item: the app opens on that event.
3. Share a screenshot from another app to Team Sheet: it appears in the add sheet and is read.
4. Turn on notifications in Settings, close the app, send a test notification.
5. Airplane mode: the app opens with the last data, and the widget shows the last agenda.
