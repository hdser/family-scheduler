// Every function must be in europe-west1: the web app calls that region and Hosting
// forwards /api there. (A region set in index.js's own code would come too late.)
import { test } from "node:test";
import assert from "node:assert/strict";

test("all functions are in europe-west1", async () => {
  process.env.GCLOUD_PROJECT ||= "demo-teamsheet";
  const fns = await import("../index.js");
  const names = Object.keys(fns);
  assert.ok(names.length >= 11, names.join(", "));
  for (const name of names) {
    assert.deepEqual(fns[name].__endpoint?.region, ["europe-west1"], name);
  }
});
