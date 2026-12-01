import { getFirestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/https";

/** The caller's household and role, or an error a callable can return as is. */
export async function callerHousehold(auth, { write = false } = {}) {
  if (!auth?.uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = getFirestore();
  const profile = await db.doc(`users/${auth.uid}`).get();
  const fid = profile.get("defaultFamilyId");
  if (!fid) throw new HttpsError("failed-precondition", "No household yet.");
  const member = await db.doc(`families/${fid}/members/${auth.uid}`).get();
  if (!member.exists) throw new HttpsError("permission-denied", "Not a member of this household.");
  const role = member.get("role");
  if (write && !["owner", "adult"].includes(role)) throw new HttpsError("permission-denied", "This household is view-only for you.");
  return { fid, role };
}
