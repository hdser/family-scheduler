// Push notifications through Firebase Cloud Messaging. The phone's token is stored under
// users/{uid}/devices so the server can reach every phone a person uses.

import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { getMessaging, getToken, isSupported } from "firebase/messaging";
import { useEmulators, vapidKey } from "./config.js";

export function pushPermission() {
  return "Notification" in window ? Notification.permission : "unsupported";
}

export async function enablePush(fb, user) {
  if (useEmulators) throw new Error("Notifications need a real Firebase project; the emulators can't send them.");
  if (!vapidKey) throw new Error("Notifications aren't set up for this build (VITE_FIREBASE_VAPID_KEY is missing).");
  if (!(await isSupported())) throw new Error("This browser can't receive notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in the phone's settings for Team Sheet.");
  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(fb.app), { vapidKey, serviceWorkerRegistration: registration });
  const id = await digest(token);
  await setDoc(
    doc(fb.db, "users", user.uid, "devices", id),
    { token, platform: "web", userAgent: navigator.userAgent.slice(0, 200), updatedAt: serverTimestamp() },
    { merge: true },
  );
  return token;
}

async function digest(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}
