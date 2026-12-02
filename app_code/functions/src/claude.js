// One call to Claude that must come back as JSON in a given shape (structured output).
// Used for reading messages and screenshots (ai.js) and forwarded email (intake.js).
// The caller passes the client, so tests can use a stand-in.

import Anthropic from "@anthropic-ai/sdk";

export class ClaudeError extends Error {
  /** @param {"refused"|"rejected"|"busy"|"failed"} kind  @param {boolean} billed whether an answer came back */
  constructor(kind, message, billed = false) {
    super(message);
    this.kind = kind;
    this.billed = billed;
  }
}

export async function newClient(apiKey) {
  // Only in the local emulators, never deployed: a stand-in so the app works without a key.
  if (process.env.FUNCTIONS_EMULATOR === "true" && process.env.CLAUDE_STAND_IN === "1") {
    return (await import("./claude-stand-in.js")).standInClient();
  }
  return new Anthropic({ apiKey, maxRetries: 1 });
}

/**
 * @returns {Promise<{data: object, usage: {input_tokens: number, output_tokens: number}}>}
 */
export async function askClaude(client, { model, schema, prompt, images = [], pdfs = [], effort = "low", maxTokens = 8000 }) {
  const params = {
    model,
    max_tokens: maxTokens,
    output_config: { effort, format: { type: "json_schema", schema } },
    messages: [
      {
        role: "user",
        content: [
          ...pdfs.map((d) => ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: d.data } })),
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
    if (e instanceof Anthropic.BadRequestError) throw new ClaudeError("rejected", e.message);
    if (e instanceof Anthropic.RateLimitError) throw new ClaudeError("busy", e.message);
    if (e instanceof Anthropic.APIConnectionError || e instanceof Anthropic.InternalServerError) throw new ClaudeError("busy", e.message);
    throw new ClaudeError("failed", e?.message || String(e));
  }
  const usage = res.usage || {};
  if (res.stop_reason === "refusal") throw Object.assign(new ClaudeError("refused", "Claude declined to read this.", true), { usage });
  if (res.stop_reason === "max_tokens") throw Object.assign(new ClaudeError("failed", "The answer was too long.", true), { usage });
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return { data: JSON.parse(text), usage };
  } catch {
    throw Object.assign(new ClaudeError("failed", "The answer wasn't JSON.", true), { usage });
  }
}
