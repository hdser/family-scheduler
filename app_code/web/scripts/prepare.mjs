// Prepares everything the web app is built from, without touching the original board:
//
//  1. Renders board/index.src.html with the fictional example config (private.example/),
//     using the repo's own scripts/build_board.py, and turns it into a fragment the app
//     starts after sign-in (.generated/board-fragment.html).
//  2. Copies the sample board data and the example people (.generated/sample-*.json).
//  3. Draws the app icons (public/icons/).
//  4. Writes public/.well-known/assetlinks.json when the Android signing key is known.
//
// Step 2 of the plan replaces 1 with a module split of the board under src/.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeIcons } from "./icons.mjs";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(web, "../..");
const gen = path.join(web, ".generated");
fs.mkdirSync(gen, { recursive: true });

// 1. The board, rendered from the untouched source with the example (fictional) family.
const config = path.join(repo, "private.example/family.json");
execFileSync("python3", [path.join(repo, "scripts/build_board.py"), "--config", config, "--out", path.join(gen, "board"), "--no-logos"], {
  stdio: ["ignore", "ignore", "inherit"],
});
let page = fs.readFileSync(path.join(gen, "board/index.html"), "utf8");

const once = (needle, replacement, what) => {
  const n = page.split(needle).length - 1;
  if (n !== 1) throw new Error(`prepare: expected one ${what} in the board, found ${n}`);
  page = page.replace(needle, replacement);
};

page = page.replace(/<title>[\s\S]*?<\/title>\s*/, "");
// The board's own script waits until the app has signed in and chosen a household.
once("<script>\n(function(){", '<script type="text/x-board" id="board-script">\n(function(){', "board script");
// Hand the app a few of the board's functions (share into the add sheet, open an event from a link or the widget).
once(
  "window.__setLogos=function(j)",
  "window.__board={S:S,UI:UI,render:render,openEvent:openEvent,openRoutine:openRoutine,openAdd:openAdd,addPending:addPending,renderPend:renderPend,showDrawer:showDrawer,closeDrawer:closeDrawer,toast:toast,esc:esc};window.dispatchEvent(new Event(\"board-ready\"));\nwindow.__setLogos=function(j)",
  "logo hook",
);
fs.writeFileSync(path.join(gen, "board-fragment.html"), page);

// 2. Sample data for a new sample household, and the example family's people.
fs.copyFileSync(path.join(repo, "config/sample-db.json"), path.join(gen, "sample-db.json"));
const cfg = JSON.parse(fs.readFileSync(config, "utf8"));
const colours = ["#8A1C3F", "#23803F"];
const people = [
  ...cfg.kids.map((k, i) => ({ id: k.id, kind: "kid", name: k.name, initial: k.initial || k.name[0], colour: colours[i], order: i + 1 })),
  ...cfg.adults.map((a, i) => ({ id: a.id, kind: "adult", name: a.name, initial: a.name[0], colour: "#475467", order: 10 + i })),
];
fs.writeFileSync(path.join(gen, "sample-people.json"), JSON.stringify(people, null, 1));
fs.writeFileSync(path.join(gen, "sample-household.json"), JSON.stringify({ name: cfg.board.title, timezone: cfg.board.timezone }, null, 1));

// 3. Icons.
writeIcons(path.join(web, "public/icons"));

// 4. Digital Asset Links, so the Android app opens the site without a browser bar.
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
console.log(`prepare: board fragment ${Math.round(page.length / 1024)} KB`);
