// Cloud Functions deploys only this folder, so the shared scheduling rules
// (../shared) are copied in before testing, emulating and deploying.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const from = path.resolve(here, "../../shared");
const to = path.resolve(here, "../src/shared");
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from).filter((f) => f.endsWith(".js"))) {
  fs.copyFileSync(path.join(from, f), path.join(to, f));
}
