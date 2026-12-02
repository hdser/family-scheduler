// Build-time settings (Vite reads them from .env files; see .env.example).
const env = import.meta.env;

export const firebaseConfig = env.VITE_FIREBASE_PROJECT_ID
  ? {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || `${env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    }
  : null;

export const useEmulators = env.VITE_USE_EMULATORS === "1";
export const vapidKey = env.VITE_FIREBASE_VAPID_KEY || "";
export const appCheckSiteKey = env.VITE_APPCHECK_SITE_KEY || "";
export const androidPackage = env.VITE_ANDROID_PACKAGE || "";
export const functionsRegion = "europe-west1";

/** The demo Android app (android/, "demo" build): the page is bundled in the app, which offers
 *  `window.TeamSheetNative` (widget data, saved edits). */
export const native = typeof window.TeamSheetNative === "object" && window.TeamSheetNative ? window.TeamSheetNative : null;

/** "demo" runs the sample board (no account); "firebase" is the real app. */
export const mode = firebaseConfig && !native && !new URLSearchParams(location.search).has("demo") ? "firebase" : "demo";

/** True inside the installed app (home-screen web app or the Android wrapper). */
export const installed =
  Boolean(native) || matchMedia("(display-mode: standalone)").matches || document.referrer.startsWith("android-app://");
