// /api/** (Hosting forwards it here). Used by the Android widget, which has no Firebase sign-in.
//   POST   /api/widget/token   {code, device}  -> {key}
//   GET    /api/widget/agenda?days=7           -> the widget feed     (Authorization: Bearer <key>)
//   DELETE /api/widget/token                   -> disconnect          (Authorization: Bearer <key>)
//   GET    /api/ics/<fid>.<secret>.ics          -> a private calendar feed (feeds.js)
//   POST   /api/intake  {to, from, raw}         -> email from the Email Worker (intake.js), signed

import { onRequest } from "firebase-functions/https";
import * as logger from "firebase-functions/logger";
import { defineSecret } from "firebase-functions/params";
import { AI_MODEL, AI_MONTHLY_LIMIT, ANTHROPIC_API_KEY } from "./ai.js";
import { newClient } from "./claude.js";
import { feedCalendar } from "./feeds.js";
import { receiveEmail, verifySignature } from "./intake.js";
import { redeemCode, widgetAgenda, widgetHousehold } from "./widget.js";

const INTAKE_SECRET = defineSecret("INTAKE_SECRET");
const bearer = (req) => /^Bearer\s+(.+)$/i.exec(req.get("authorization") || "")?.[1]?.trim() || "";

export const api = onRequest({ cors: false, invoker: "public", secrets: [ANTHROPIC_API_KEY, INTAKE_SECRET], timeoutSeconds: 180, memory: "512MiB" }, async (req, res) => {
  res.set("Cache-Control", "no-store");
  const path = req.path.replace(/^\/api/, "");
  try {
    if (path === "/widget/token" && req.method === "POST") {
      const key = await redeemCode(req.body?.code, req.body?.device);
      if (!key) return void res.status(400).json({ error: "That code is unknown or has expired. Get a new one." });
      return void res.json({ key });
    }
    if (path === "/widget/token" && req.method === "DELETE") {
      const hh = await widgetHousehold(bearer(req));
      if (hh) await hh.ref.delete();
      return void res.status(204).end();
    }
    if (path === "/widget/agenda" && req.method === "GET") {
      const hh = await widgetHousehold(bearer(req));
      if (!hh) return void res.status(401).json({ error: "Not connected." });
      const feed = await widgetAgenda(hh.fid, Number(req.query.days) || 7);
      if (!feed) return void res.status(410).json({ error: "This household no longer exists." });
      return void res.json(feed);
    }
    if (path === "/intake" && req.method === "POST") {
      if (!verifySignature(req.rawBody, req.get("x-teamsheet-signature"), INTAKE_SECRET.value())) {
        return void res.status(401).json({ error: "Bad signature." });
      }
      const { to, raw } = req.body || {};
      const result = await receiveEmail(
        { to, raw: Buffer.from(String(raw || ""), "base64") },
        { client: await newClient(ANTHROPIC_API_KEY.value()), model: AI_MODEL.value(), limit: AI_MONTHLY_LIMIT.value() },
      );
      return void res.status(result.status).json(result);
    }
    const ics = /^\/ics\/([^/]+)$/.exec(path);
    if (ics && req.method === "GET") {
      const origin = `https://${req.get("x-forwarded-host") || req.get("host")}`;
      const body = await feedCalendar(ics[1], origin);
      if (!body) return void res.status(404).type("text/plain").send("This calendar link has been stopped or doesn't exist.");
      res.set("Cache-Control", "private, max-age=900");
      return void res.type("text/calendar; charset=utf-8").send(body);
    }
    res.status(404).json({ error: "Not found." });
  } catch (e) {
    logger.error("api", { path, error: e?.message });
    res.status(500).json({ error: "Something went wrong." });
  }
});
