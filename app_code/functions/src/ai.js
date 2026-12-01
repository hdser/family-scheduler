// readMessage: Claude reads a message or screenshot for the board's add sheet
// ("Fill in from a message") or its timetable import, and returns JSON in the shape the
// board expects (schemas in ../shared/schemas.js).
//
// The app sends only {kind, text, person?, slotKind?} and the images; the instructions are
// written here from the household's own people and clubs (prompts.js), so the function
// can't be used for anything else. Every household has a monthly cap (usage.js).

import { getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import * as logger from "firebase-functions/logger";
import { defineInt, defineSecret, defineString } from "firebase-functions/params";
import { askClaude, ClaudeError, newClient } from "./claude.js";
import { callerHousehold } from "./households.js";
import { eventsPrompt, householdContext, slotsPrompt } from "./prompts.js";
import { SCHEMAS } from "./shared/schemas.js";
import { give, record, take, usageRef } from "./usage.js";

export const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
export const AI_MODEL = defineString("AI_MODEL", { default: "claude-opus-5-5" });
export const AI_MONTHLY_LIMIT = defineInt("AI_MONTHLY_LIMIT", { default: 40 });
const AI_ALLOWED_EMAILS = defineString("AI_ALLOWED_EMAILS", { default: "*" });

const MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGES = 4;
const MAX_IMAGE_BASE64 = 7_000_000; // about 5 MB per image
const MAX_TEXT = 8_000;

export const readMessage = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: "512MiB" }, async (req) => {
  const { input = {}, images = [] } = req.data || {};
  validate(input, images);
  if (!allowed(req.auth?.token?.email, req.auth?.token?.email_verified)) {
    throw new HttpsError("permission-denied", "Reading messages isn't switched on for this account.");
  }
  const { fid } = await callerHousehold(req.auth, { write: true });
  const ctx = await loadContext(fid);
  const usage = usageRef(fid);
  const remaining = await take(usage, AI_MONTHLY_LIMIT.value());
  try {
    const result = await readWith(await newClient(ANTHROPIC_API_KEY.value()), AI_MODEL.value(), ctx, input, images);
    await record(usage, result.usage, images.length);
    return { result: result.data, remaining };
  } catch (e) {
    if (!(e instanceof ClaudeError)) throw e;
    if (e.billed) await record(usage, e.usage, images.length);
    else await give(usage);
    logger.warn("readMessage", { fid, kind: e.kind, message: e.message });
    throw toHttps(e);
  }
});

/** The prompt for this household and input, sent to Claude. */
export async function readWith(client, model, ctx, input, images = []) {
  const prompt = input.kind === "slots" ? slotsPrompt(ctx, input) : eventsPrompt(ctx, input, images.length);
  return askClaude(client, { model, schema: SCHEMAS[input.kind], prompt, images });
}

export async function loadContext(fid) {
  const db = getFirestore();
  const [family, people, clubs] = await Promise.all([
    db.doc(`families/${fid}`).get(),
    db.collection(`families/${fid}/people`).get(),
    db.collection(`families/${fid}/clubs`).get(),
  ]);
  const list = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return householdContext(family.data() || {}, list(people), list(clubs));
}

// Error codes the board already has messages for.
function toHttps(e) {
  if (e.kind === "refused") return new HttpsError("failed-precondition", "Claude declined to read this.", { code: "not_granted" });
  if (e.kind === "rejected") return new HttpsError("invalid-argument", "That image couldn't be read.", { code: "image_rejected" });
  if (e.kind === "busy") return new HttpsError("unavailable", "Busy.", { code: "rate_limited" });
  return new HttpsError("internal", "Couldn't read that.");
}

function validate(input, images) {
  if (!input || !(input.kind in SCHEMAS)) throw new HttpsError("invalid-argument", "Bad kind.");
  if (typeof (input.text ?? "") !== "string" || (input.text || "").length > MAX_TEXT) throw new HttpsError("invalid-argument", "Text too long.");
  if (input.kind === "slots" && typeof input.person !== "string") throw new HttpsError("invalid-argument", "Whose schedule?");
  if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new HttpsError("invalid-argument", "Too many images.");
  if (!images.length && !(input.text || "").trim()) throw new HttpsError("invalid-argument", "Nothing to read.");
  for (const i of images) {
    if (!MEDIA_TYPES.has(i?.mediaType) || typeof i.data !== "string" || i.data.length > MAX_IMAGE_BASE64) {
      throw new HttpsError("invalid-argument", "That image can't be read.", { code: "image_rejected" });
    }
  }
}

/** AI_ALLOWED_EMAILS: comma-separated addresses, "*" (the default) for every signed-in account, empty for nobody. */
export function allowed(email, verified, list = AI_ALLOWED_EMAILS.value()) {
  const entries = String(list || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (entries.includes("*")) return true;
  return Boolean(email && verified && entries.includes(String(email).toLowerCase()));
}
