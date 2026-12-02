// Cloudflare Email Worker for Team Sheet. Email Routing sends every message for the inbound
// domain (a catch-all rule) to this worker, which posts it, signed, to the app's intake
// (functions/src/intake.js). Nothing is kept here.
//
// Settings (wrangler.toml and `wrangler secret put INTAKE_SECRET`):
//   INTAKE_URL     https://<your-project-id>.web.app/api/intake
//   INTAKE_SECRET  the same value as the Firebase secret INTAKE_SECRET

import { sign, toBase64 } from "./sign.js";

const MAX_BYTES = 10 * 1024 * 1024;

export default {
  async email(message, env) {
    const raw = await new Response(message.raw).arrayBuffer();
    if (raw.byteLength > MAX_BYTES) {
      message.setReject("This message is too large for Team Sheet (10 MB at most).");
      return;
    }
    const body = JSON.stringify({ to: message.to, from: message.from, raw: toBase64(raw) });
    const res = await fetch(env.INTAKE_URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-teamsheet-signature": await sign(body, env.INTAKE_SECRET) },
      body,
    });
    if (res.status === 404) {
      message.setReject("No Team Sheet household uses this address. Check the address in the app's Settings.");
      return;
    }
    // Anything else that went wrong is an error, so Cloudflare doesn't accept the message as delivered.
    if (!res.ok) throw new Error(`Team Sheet intake answered ${res.status}`);
  },
};
