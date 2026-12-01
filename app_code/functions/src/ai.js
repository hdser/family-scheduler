// readMessage: Claude reads a message or screenshot for the board's add sheet
// ("Fill in from a message") or its timetable import, and returns JSON in the shape
// the board expects (schemas in ../shared/schemas.js).
//
// Step 1 of the plan: the board still writes the prompt, so this is open only to the
// accounts in AI_ALLOWED_EMAILS. Step 3 moves the prompts here, filled from the
// household's own people and clubs, before sign-up opens.
//
// Every household has a monthly cap (AI_MONTHLY_LIMIT, 40 by default). A read counts when
// it is attempted; it is given back if no answer came back. Token counts (never
// content) are added up per household and month, to measure the real cost per import.

import Anthropic from "@anthropic-ai/sdk";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/https";
import * as logger from "firebase-functions/logger";
import { defineInt, defineSecret, defineString } from "firebase-functions/params";
import { callerHousehold } from "./households.js";
import { SCHEMAS } from "./shared/schemas.js";

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const AI_MODEL = defineString("AI_MODEL", { default: "claude-opus-5-5" });
const AI_MONTHLY_LIMIT = defineInt("AI_MONTHLY_LIMIT", { default: 40 });
const AI_ALLOWED_EMAILS = defineString("AI_ALLOWED_EMAILS", { default: "" });

const MEDIA_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGES = 4;
const MAX_IMAGE_BASE64 = 7_000_000; // about 5 MB per image
const MAX_PROMPT = 12_000;

export const readMessage = onCall({ secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 120, memory: "512MiB" }, async (req) => {
  const { prompt, kind, images = [] } = req.data || {};
  validate(prompt, kind, images);
  if (!allowed(req.auth?.token?.email, req.auth?.token?.email_verified)) {
    throw new HttpsError("permission-denied", "Reading messages isn't switched on for this account.");
  }
  const { fid } = await callerHousehold(req.auth, { write: true });
  const usage = getFirestore().doc(`usage/${fid}_${new Date().toISOString().slice(0, 7).replace("-", "")}`);
  const remaining = await take(usage, AI_MONTHLY_LIMIT.value());

  const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value(), maxRetries: 1 });
  const model = AI_MODEL.value();
  const params = {
    model,
    max_tokens: 8000,
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMAS[kind] } },
    messages: [
      {
        role: "user",
        content: [
          ...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mediaType, data: i.data } })),
          { type: "text", text: prompt },
        ],
      },
    ],
  };

  let res;
  try {
    // If the model declines, the server retries on the fallback Anthropic recommends.
    // (Haiku models have no server-side fallback.)
    res = model.startsWith("claude-haiku")
      ? await client.messages.create(params)
      : await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
  } catch (e) {
    await give(usage); // no answer came back, so it doesn't count
    if (e instanceof Anthropic.BadRequestError) {
      logger.warn("readMessage: request refused", { fid, status: e.status, message: e.message });
      throw new HttpsError("invalid-argument", "That image couldn't be read.", { code: "image_rejected" });
    }
    if (e instanceof Anthropic.RateLimitError) throw new HttpsError("unavailable", "Busy.", { code: "rate_limited" });
    if (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError) {
      throw new HttpsError("unavailable", "Couldn't reach Claude.", { code: "rate_limited" });
    }
    logger.error("readMessage: API error", { fid, status: e?.status, message: e?.message });
    throw new HttpsError("internal", "Couldn't read that.");
  }

  await usage.set(
    {
      inputTokens: FieldValue.increment(res.usage?.input_tokens || 0),
      outputTokens: FieldValue.increment(res.usage?.output_tokens || 0),
      images: FieldValue.increment(images.length),
    },
    { merge: true },
  );
  if (res.stop_reason === "refusal") {
    throw new HttpsError("failed-precondition", "Claude declined to read this.", { code: "not_granted" });
  }
  if (res.stop_reason === "max_tokens") throw new HttpsError("internal", "The answer was too long.");
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return { result: JSON.parse(text), remaining };
  } catch {
    logger.error("readMessage: not JSON", { fid, stop: res.stop_reason });
    throw new HttpsError("internal", "Couldn't read that.");
  }
});

function validate(prompt, kind, images) {
  if (typeof prompt !== "string" || !prompt.trim() || prompt.length > MAX_PROMPT) throw new HttpsError("invalid-argument", "Bad prompt.");
  if (!(kind in SCHEMAS)) throw new HttpsError("invalid-argument", "Bad kind.");
  if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new HttpsError("invalid-argument", "Too many images.");
  for (const i of images) {
    if (!MEDIA_TYPES.has(i?.mediaType) || typeof i.data !== "string" || i.data.length > MAX_IMAGE_BASE64) {
      throw new HttpsError("invalid-argument", "That image can't be read.", { code: "image_rejected" });
    }
  }
}

/** AI_ALLOWED_EMAILS: comma-separated addresses, "*" for every signed-in account, empty for nobody. */
export function allowed(email, verified, list = AI_ALLOWED_EMAILS.value()) {
  const entries = String(list || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (entries.includes("*")) return true;
  return Boolean(email && verified && entries.includes(String(email).toLowerCase()));
}

/** Counts one read against the month, or refuses when the cap is reached. Returns what is left. */
async function take(ref, limit) {
  return getFirestore().runTransaction(async (tx) => {
    const used = (await tx.get(ref)).get("reads") || 0;
    if (used >= limit) throw new HttpsError("resource-exhausted", "Monthly limit reached.", { limit });
    tx.set(ref, { reads: used + 1, limit, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return limit - used - 1;
  });
}

function give(ref) {
  return ref.set({ reads: FieldValue.increment(-1) }, { merge: true }).catch(() => {});
}
