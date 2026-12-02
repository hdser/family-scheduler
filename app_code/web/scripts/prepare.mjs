// Prepares the files the web app is built from that don't live in src/:
//
//  1. Copies the fictional sample board data (../../config/sample-db.json) for the sample
//     board and for new sample households (.generated/sample-db.json).
//  2. Draws the app icons (public/icons/).
//  3. Writes public/.well-known/assetlinks.json when the Android signing key is known.
//
// The board itself is in src/board/ (moved from board/index.src.html).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeIcons } from "./icons.mjs";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(web, "../..");
const gen = path.join(web, ".generated");
fs.mkdirSync(gen, { recursive: true });

// 1. Sample data.
fs.copyFileSync(path.join(repo, "config/sample-db.json"), path.join(gen, "sample-db.json"));

// 2. Icons.
writeIcons(path.join(web, "public/icons"));

// 3. Digital Asset Links, so the Android app opens the site without a browser bar.
const pkg = process.env.ANDROID_PACKAGE;
const certs = (process.env.ANDROID_CERT_SHA256 || "").split(",").map((s) => s.trim()).filter(Boolean);
const wellKnown = path.join(web, "public/.well-known");
if (pkg && certs.length) {
  fs.mkdirSync(wellKnown, { recursive: true });
  const statement = [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: pkg, sha256_cert_fingerprints: certs },
    },
  ];
  fs.writeFileSync(path.join(wellKnown, "assetlinks.json"), JSON.stringify(statement, null, 2));
  console.log(`prepare: assetlinks.json for ${pkg} (${certs.length} key${certs.length > 1 ? "s" : ""})`);
} else {
  console.log("prepare: no ANDROID_PACKAGE / ANDROID_CERT_SHA256, so no assetlinks.json (the Android app will show a browser bar)");
}
