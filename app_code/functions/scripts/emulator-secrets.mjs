// The functions emulator wants a value for every secret. Without a real one in
// functions/.secret.local, give it a placeholder (reading messages then fails, as it should).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.secret.local");
if (!fs.existsSync(file)) fs.writeFileSync(file, "ANTHROPIC_API_KEY=not-a-real-key\nINTAKE_SECRET=emulator-intake-secret\n");
else if (!fs.readFileSync(file, "utf8").includes("INTAKE_SECRET=")) fs.appendFileSync(file, "INTAKE_SECRET=emulator-intake-secret\n");
