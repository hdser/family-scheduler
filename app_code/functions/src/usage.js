// The monthly cap on Claude reads per household (messages, screenshots and forwarded email
// all count), and the token totals used to measure the real cost per import.
// usage/{fid}_{YYYYMM}: reads, limit, inputTokens, outputTokens, images.

import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/https";

export function usageRef(fid, at = new Date()) {
  return getFirestore().doc(`usage/${fid}_${at.toISOString().slice(0, 7).replace("-", "")}`);
}

/** Counts one read against the month, or refuses when the cap is reached. Returns what is left. */
export async function take(ref, limit) {
  return getFirestore().runTransaction(async (tx) => {
    const used = (await tx.get(ref)).get("reads") || 0;
    if (used >= limit) throw new HttpsError("resource-exhausted", "Monthly limit reached.", { limit });
    tx.set(ref, { reads: used + 1, limit, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return limit - used - 1;
  });
}

/** Gives a read back (no answer came back, so it didn't cost anything). */
export function give(ref) {
  return ref.set({ reads: FieldValue.increment(-1) }, { merge: true }).catch(() => {});
}

export function record(ref, usage = {}, images = 0) {
  return ref.set(
    {
      inputTokens: FieldValue.increment(usage.input_tokens || 0),
      outputTokens: FieldValue.increment(usage.output_tokens || 0),
      images: FieldValue.increment(images),
    },
    { merge: true },
  );
}
