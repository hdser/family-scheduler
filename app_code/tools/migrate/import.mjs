#!/usr/bin/env node
// Puts a family's board into Team Sheet: the old claude.ai board's data, or a Team Sheet
// export (a restore). Usage and how to get the data: README.md next to this file.
//
//   node tools/migrate/import.mjs --dump <folder or .json> [--family private/family.json]
//        --owner <email> [--me <person id>] [--into <household id>] [--project <id>] [--dry-run]

import fs from "node:fs";
import { parseArgs } from "node:util";
import { loadDump, normalize, problems, summary } from "./lib.js";

const { values: opt } = parseArgs({
  options: {
    dump: { type: "string" },
    family: { type: "string" },
    owner: { type: "string" },
    me: { type: "string" },
    into: { type: "string" },
    project: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (opt.help || !opt.dump) {
  console.log(fs.readFileSync(new URL("./README.md", import.meta.url), "utf8"));
  process.exit(opt.help ? 0 : 1);
}

const fail = (msg) => {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
};

let data;
try {
  const input = loadDump(opt.dump);
  const family = opt.family ? JSON.parse(fs.readFileSync(opt.family, "utf8")) : null;
  data = normalize(input, family);
} catch (e) {
  fail(e.message);
}
console.log(summary(data));
const wrong = problems(data);
if (wrong.length) fail(`Can't import this:\n  - ${wrong.join("\n  - ")}`);
if (opt["dry-run"]) {
  console.log("\nDry run: nothing written.");
  process.exit(0);
}
if (!opt.owner) fail("Say whose household it is: --owner <the Google address they sign in with>.");

const { initializeApp } = await import("firebase-admin/app");
const { getAuth } = await import("firebase-admin/auth");
const { getFirestore } = await import("firebase-admin/firestore");
const { ownerPerson, writeHousehold } = await import("./write.js");

const projectId = opt.project || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
if (!projectId) fail("Say which Firebase project: --project <id>.");
initializeApp({ projectId });
const where = process.env.FIRESTORE_EMULATOR_HOST ? `the emulator (${projectId})` : `project ${projectId}`;

let user;
try {
  user = await getAuth().getUserByEmail(opt.owner);
} catch (e) {
  if (e?.code === "auth/user-not-found") fail(`${opt.owner} hasn't signed in to Team Sheet yet. Sign in once in the app, then run this again.`);
  fail(e.message);
}
const owner = { uid: user.uid, name: user.displayName || "", email: user.email || opt.owner };

let personId;
try {
  personId = ownerPerson(data, { me: opt.me, ownerName: owner.name });
} catch (e) {
  fail(e.message);
}
console.log(`\nWriting to ${where} for ${owner.email}${personId ? ` (on the board as ${data.people[personId].name})` : ""}…`);

try {
  const res = await writeHousehold(getFirestore(), data, { owner, personId, into: opt.into || null });
  console.log(`✔ Household ${res.fid}: ${Object.entries(res.counts).map(([c, n]) => `${c} ${n}`).join(", ")}`);
  if (res.previous) console.log(`  ${owner.email} now opens this household. Their earlier one (${res.previous}) is still there; delete it in its Settings if it isn't needed.`);
  if (!personId) console.log("  The owner isn't anyone on the board. Use --into with --me <person id> to say who they are.");
  console.log("  Next: open Team Sheet as that person, check the board, then invite the other parent from Settings.");
} catch (e) {
  fail(e.message);
}
process.exit(0);
