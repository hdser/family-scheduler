## Install on your Android phone

1. If an earlier **Team Sheet Demo** is on the phone, uninstall it first. Each test build has its own signature, so Android won't install one over another.
2. On a phone with Android 8 or later, download **team-sheet-demo.apk** from the assets below.
3. Open the downloaded file and choose **Install**. If asked, allow your browser or file manager to install apps.
4. Open **Team Sheet Demo**. It starts with a fictional sample family (Alva and Theo), needs no account, and works in airplane mode. Your changes stay on the phone.

## What to try

- **Today**: the next commitment and when to be there. Open the Autumn Cup and answer **Going**; close the app and open it again, and the answer is still there.
- **Sports & events**: Day, Week and Month; tap a session to skip or switch it.
- **Share into the app**: in WhatsApp, Messages or Photos, share a message or screenshot to **Team Sheet Demo**; it opens in the add sheet. (Reading it with AI needs the connected app and an account; in the demo you fill in the form.)
- **The Today widget**: touch and hold the home screen → Widgets → **Team Sheet · Today**. It shows the sample family's next commitment; tap an item to open it.
- **Settings** (the round button at the top): appearance, **Start over with the sample family**, and under **About** the privacy and terms pages (drafts; back returns to the board).
- **Back**: the back gesture closes an open sheet first.

## What the demo doesn't do

No account, invitations, notifications, email or calendar links: those need the connected app with a Firebase project (see `app_code/docs/setup.md`).

This is a debug-signed test build (package `app.familyteamsheet.demo`), built from `app_code/` by GitHub Actions. The SHA-256 of the APK is in the build's log and artifact.
