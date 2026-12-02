// The worker signs what it posts the way the app checks it, refuses addresses no household
// uses, and reports other failures as errors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import worker from "../src/index.js";
import { sign, toBase64 } from "../src/sign.js";

test("the signature matches the app's check (HMAC-SHA256, hex)", async () => {
  const body = JSON.stringify({ to: "a@b", raw: "x" });
  assert.equal(await sign(body, "s3cret"), createHmac("sha256", "s3cret").update(body).digest("hex"));
  assert.equal(toBase64(new TextEncoder().encode("Hej då").buffer), Buffer.from("Hej då").toString("base64"));
});

function message(raw = "From: a@b\r\n\r\nhi") {
  const m = { to: "lindqvists-abc234@in.example.com", from: "coach@club.example", raw: new Blob([raw]).stream(), rejected: null };
  m.setReject = (why) => (m.rejected = why);
  return m;
}

test("posts the message, signed, to the intake", async () => {
  let seen;
  globalThis.fetch = async (url, init) => ((seen = { url, init }), new Response("{}", { status: 200 }));
  const m = message();
  await worker.email(m, { INTAKE_URL: "https://app.example/api/intake", INTAKE_SECRET: "s3cret" });
  assert.equal(seen.url, "https://app.example/api/intake");
  const body = JSON.parse(seen.init.body);
  assert.equal(body.to, "lindqvists-abc234@in.example.com");
  assert.equal(Buffer.from(body.raw, "base64").toString(), "From: a@b\r\n\r\nhi");
  assert.equal(seen.init.headers["x-teamsheet-signature"], createHmac("sha256", "s3cret").update(seen.init.body).digest("hex"));
  assert.equal(m.rejected, null);
});

test("an address no household uses is refused; other failures are errors", async () => {
  globalThis.fetch = async () => new Response("{}", { status: 404 });
  const m = message();
  await worker.email(m, { INTAKE_URL: "https://x", INTAKE_SECRET: "s" });
  assert.match(m.rejected, /No Team Sheet household/);
  globalThis.fetch = async () => new Response("{}", { status: 500 });
  await assert.rejects(worker.email(message(), { INTAKE_URL: "https://x", INTAKE_SECRET: "s" }), /answered 500/);
});
