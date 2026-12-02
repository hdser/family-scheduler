// Firebase for the real app: sign-in, the household database (kept offline on the phone)
// and the server functions. Loaded only when the app runs against Firebase.

import { initializeApp } from "firebase/app";
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  browserPopupRedirectResolver,
  connectAuthEmulator,
  getRedirectResult,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { appCheckSiteKey, firebaseConfig, functionsRegion, installed, useEmulators } from "./config.js";

export const app = initializeApp(firebaseConfig);
// App Check proves requests come from this page (reCAPTCHA Enterprise, invisible). Started
// before the database and functions, so their first requests carry a token too.
if (appCheckSiteKey && !useEmulators) {
  const { ReCaptchaEnterpriseProvider, initializeAppCheck } = await import("firebase/app-check");
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
}
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  ignoreUndefinedProperties: true,
});
export const functions = getFunctions(app, functionsRegion);

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8085); // ports: ../firebase.json
  connectFunctionsEmulator(functions, "127.0.0.1", 5001);
}

export const call = (name) => httpsCallable(functions, name, { timeout: 120000 });

/** The signed-in user once sign-in state (including a returning redirect) is known, or null. */
export async function currentUser() {
  await getRedirectResult(auth).catch(() => null);
  await auth.authStateReady();
  return auth.currentUser;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  // Inside the installed app a popup has nowhere to go, so use a full-page redirect.
  if (installed) return signInWithRedirect(auth, provider);
  try {
    return (await signInWithPopup(auth, provider)).user;
  } catch (e) {
    if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") {
      return signInWithRedirect(auth, provider);
    }
    throw e;
  }
}

/** Sign out and remove the household's data from this phone. */
export async function signOutAndForget() {
  await signOut(auth);
  await forgetHere();
}

/** Removes the household's data kept on this phone and starts again (still signed in). */
export async function forgetHere() {
  await terminate(db);
  await clearIndexedDbPersistence(db).catch(() => {});
  try {
    localStorage.removeItem("teamsheet-ui");
  } catch {}
  location.assign("/");
}
