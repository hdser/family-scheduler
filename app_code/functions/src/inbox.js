// A household's private forwarding address: <name>-<random>@<INBOUND_DOMAIN>.
// rotateInbox gives it a new one (and the old one stops working), e.g. if it leaked.

import { randomInt } from "node:crypto";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import { defineString } from "firebase-functions/params";
import { callerHousehold } from "./households.js";

export const INBOUND_DOMAIN = defineString("INBOUND_DOMAIN", { default: "" });
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export const rotateInbox = onCall(async (req) => {
  const { fid } = await callerHousehold(req.auth, { write: true });
  const domain = INBOUND_DOMAIN.value();
  if (!domain) throw new HttpsError("failed-precondition", "Email forwarding isn't set up on this server yet.");
  return newInbox(fid, domain);
});

export async function newInbox(fid, domain) {
  const db = getFirestore();
  const family = await db.doc(`families/${fid}`).get();
  const name =
    String(family.get("name") || "family")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/^the\s+/, "")
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 16) || "family";
  const local = `${name}-${Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("")}`;
  const old = await db.collection("inboxes").where("fid", "==", fid).get();
  const batch = db.batch();
  old.docs.forEach((d) => batch.delete(d.ref));
  batch.set(db.doc(`inboxes/${local}`), { fid, createdAt: FieldValue.serverTimestamp() });
  batch.update(db.doc(`families/${fid}`), { forwardAddress: `${local}@${domain}` });
  await batch.commit();
  return { address: `${local}@${domain}` };
}
