# Family Team Sheet for Android

The Play package opens the scheduler’s HTTPS site in a Trusted Web Activity, handles shared text and PNG, JPEG or WebP images, and provides a Jetpack Glance home-screen widget. The widget shows one household per device. Its compact size shows the next activity, person and practical time. Resizing adds the venue and later commitments.

## Open the offline demo on your phone

On Android 8 or newer, tap the downloaded APK in **Downloads**, choose **Install** or **Update**, then open **Family Team Sheet Demo**. Today opens to Alva’s Autumn Cup. Tap **+** and describe an event in your own words. Tap **Fill in details**, review the suggested fields, then tap **Add event** for a one-off or **Save series** for a weekly activity. A weekly review shows the person, times, date range and final occurrence. **Enter details** and **Import an image** are available on the same screen. The offline demo can save the image itself on the selected calendar date. Tap **Add event** to keep it on this phone. The **Calendar tools** icon beside the Calendar heading also gives access to these actions, category filters and **Possible events**. Family profiles, club symbols and attendance edits stay on the phone. [Download family-team-sheet-demo.apk](https://github.com/hdser/family-scheduler/releases/download/app-codex-android-demo-v0.3.5/family-team-sheet-demo.apk)

The `demo` module bundles the fictional web interface inside the APK. Build it from `app_codex` with `npm run android:demo`. To test shared households or the home-screen widget, use the connected package below.

To exercise the Android Files picker, start a disposable Android emulator with the fictional demo and run `ANDROID_SERIAL=emulator-5554 node android/demo/exports-smoke.mjs` from `app_codex`, substituting the serial from `adb devices`. The test installs the built demo, saves files to Downloads, imports a club library and restores the emulator’s airplane-mode setting afterward.

## Try the connected APK over USB

The debug APK at `../build/artifacts/family-team-sheet-local.apk` connects to the Firebase emulators on your computer. It installs alongside the Play package as **Family Team Sheet (local)**. Use an Android 8 or newer phone with Chrome, enable USB debugging, connect the USB cable, and accept the debugging prompt on the phone.

Start the emulators from the app_codex directory with `npm run emulators` and keep that process running. In another terminal, from this Android directory, run the following:

```sh
adb devices
adb reverse tcp:15000 tcp:15000
adb reverse tcp:19099 tcp:19099
adb reverse tcp:18080 tcp:18080
adb install -r ../build/artifacts/family-team-sheet-local.apk
adb shell am start -n app.family.teamsheet.local/app.family.teamsheet.BoardActivity
```

The app opens `http://localhost:15000` in a browser tab with its address bar. With USB forwarding active, signing up, inviting a caregiver and pairing the widget use the computer’s emulated household data. For an emailed verification link, use the Auth emulator’s verification link printed in the computer’s terminal. Keep the phone connected for live updates. Reapply the forwarding commands after reconnecting it. Use `adb -s SERIAL` for each phone when connecting multiple devices. If the emulator creates a household invitation at `127.0.0.1:15000`, open it at `localhost:15000` with the same invitation query so Chrome uses the signed-in session.

Rebuild this APK from this directory with `./gradlew -PlocalEmulators=true :app:assembleDebug`. Only this debug variant permits HTTP to the exact hostname `localhost`. Use the Play internal-track build on a verified HTTPS origin for system share-target and delegated-notification acceptance.

## Build for a hosted scheduler

Use JDK 17 or newer, the Android API 36 platform, Android SDK Build Tools 35.0.0, and Android platform tools. Set `ANDROID_HOME` to the SDK location. From this directory, set the hostname to the deployed instance you intend to use.

```sh
export SCHEDULER_HOST=your-deployed-host.example
./gradlew :app:assembleDebug :app:testDebugUnitTest -PschedulerHost="$SCHEDULER_HOST"
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Set up the website’s `/.well-known/assetlinks.json` for `app.family.teamsheet`, relation `delegate_permission/common.handle_all_urls`, and the relevant SHA-256 certificate fingerprint. For an internal build installed through Google Play, obtain the fingerprint under **App integrity → App signing key certificate**. For a debug build on a staging site, get its fingerprint with `./gradlew :app:signingReport`. A package with an unverified origin opens with browser chrome.

Create the Play bundle with a unique, increasing version code. For a signed upload, provide the absolute upload keystore path in `SCHEDULER_UPLOAD_KEYSTORE`, plus `SCHEDULER_KEY_ALIAS`, `SCHEDULER_STORE_PASSWORD`, and `SCHEDULER_KEY_PASSWORD` through your local or CI secret store. Without upload credentials, Gradle emits an unsigned bundle that can be signed separately.

```sh
./gradlew :app:bundleRelease -PschedulerHost="$SCHEDULER_HOST" -PschedulerVersionCode=1 -PschedulerVersionName=1.0.0
```

The Play bundle is written to `app/build/outputs/bundle/release/app-release.aab`. The built-in debug hostname is reserved for compilation. Supply the real HTTPS hostname for use on a phone.

## Pair the widget

1. Long-press the home screen, choose **Widgets → Family agenda**, and place it.
2. Tap **Link your household**. Sign in, choose the household, and approve access on the web screen. Return to the home screen. Tap **Refresh** to request a refresh.
3. Tap an event to open its details. Tap **Family agenda** to manage the widget and unlink it. Removing the last widget also clears the local snapshot and queues revocation when online.

The browser holds the user session. Android obtains its own revocable, read-only widget credential through a short-lived pairing request. The Android Keystore protects the locally stored credential and agenda. The widget displays its last refresh and discards stale details at the next redraw after 12 hours. Periodic refresh follows Android’s background scheduling.

## Internal-track acceptance

Use the Play-signed build on a Pixel and a Samsung phone. Verify the app link with `adb shell pm get-app-links app.family.teamsheet`. Test opening an event while signed out, sending a link and an image through the system share sheet, notification grant and denial, and a reminder opening its intended event with the app closed. Test the Chrome-installed PWA and Play installation separately. The Android launcher widget is provided by the Play package.

Pair the widget with one household, resize it, try an offline refresh, reconnect, revoke access, and pair with a different household. Confirm no prior household details return. Repeat for an empty day, an earlier meeting time, an all-day activity and a day crossing a daylight-saving transition.
