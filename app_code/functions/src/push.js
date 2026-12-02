// Notifications through Firebase Cloud Messaging. Messages are data only: the web app's
// service worker (web/public/sw.js) draws them, so they look the same everywhere and a
// tap opens the item in `url`.

import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { HttpsError, onCall } from "firebase-functions/https";

const GONE = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"]);

/** Sends to every phone of one person; forgets phones that no longer exist. */
export async function sendToUser(uid, { title, body, url = "/", tag = "", ttlSeconds = 3600 }) {
  const devices = await getFirestore().collection(`users/${uid}/devices`).get();
  const tokens = devices.docs.map((d) => d.get("token")).filter(Boolean);
  if (!tokens.length) return { sent: 0, failed: 0 };
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title, body, url, tag },
    webpush: { headers: { Urgency: "high", TTL: String(ttlSeconds) } },
    android: { priority: "high", ttl: ttlSeconds * 1000 },
  });
  await Promise.all(
    res.responses.map((r, i) => (!r.success && GONE.has(r.error?.code) ? devices.docs[i].ref.delete() : null)),
  );
  return { sent: res.successCount, failed: res.failureCount };
}

export const sendTestPush = onCall(async (req) => {
  if (!req.auth?.uid) throw new HttpsError("unauthenticated", "Sign in first.");
  return sendToUser(req.auth.uid, {
    title: "Team Sheet",
    body: "Notifications work on this phone. Reminders will look like this.",
    url: "/",
    tag: "test",
    ttlSeconds: 300,
  });
});
