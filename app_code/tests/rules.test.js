// Security rules: households are private to their members, viewers can't change anything,
// and the server-only collections are closed to the app. Runs inside the Firestore emulator:
//   npm run test:emulator

import { after, before, beforeEach, test } from "node:test";
import fs from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, writeBatch, deleteDoc } from "firebase/firestore";

let env;
const FID = "fam1";

before(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8085").split(":");
  env = await initializeTestEnvironment({
    projectId: "demo-teamsheet",
    firestore: { rules: fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host, port: Number(port) },
  });
});
after(() => env?.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, `families/${FID}`), { name: "Lindqvist", ownerUid: "owner", timezone: "Europe/Stockholm" });
    await setDoc(doc(db, `families/${FID}/members/owner`), { role: "owner" });
    await setDoc(doc(db, `families/${FID}/members/parent`), { role: "adult" });
    await setDoc(doc(db, `families/${FID}/members/grandma`), { role: "viewer" });
    await setDoc(doc(db, `families/${FID}/events/ev1`), { title: "Cup", start: "2026-12-05T09:00" });
    await setDoc(doc(db, `families/${FID}/meta/sync`), { lastRun: "x" });
    await setDoc(doc(db, "widgetTokens/abc"), { fid: FID });
    await setDoc(doc(db, "usage/fam1_202612"), { reads: 3 });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();

test("anyone signed in can start their own household, with themself as owner", async () => {
  const db = as("newbie");
  const b = writeBatch(db);
  b.set(doc(db, "families/fam2"), { name: "New", ownerUid: "newbie" });
  b.set(doc(db, "families/fam2/members/newbie"), { role: "owner" });
  b.set(doc(db, "users/newbie"), { defaultFamilyId: "fam2" });
  await assertSucceeds(b.commit());
  await assertSucceeds(setDoc(doc(db, "families/fam2/events/e"), { title: "x" }));
});

test("nobody can make themself a member of someone else's household", async () => {
  const db = as("stranger");
  await assertFails(setDoc(doc(db, `families/${FID}/members/stranger`), { role: "owner" }));
  await assertFails(setDoc(doc(db, `families/${FID}/members/stranger`), { role: "adult" }));
  await assertFails(setDoc(doc(db, "families/fam3"), { name: "Fake", ownerUid: "owner" }));
});

test("people outside the household see nothing", async () => {
  const db = as("stranger");
  await assertFails(getDoc(doc(db, `families/${FID}`)));
  await assertFails(getDoc(doc(db, `families/${FID}/events/ev1`)));
  await assertFails(setDoc(doc(db, `families/${FID}/events/ev2`), { title: "x" }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), `families/${FID}/events/ev1`)));
});

test("a viewer can read the board but not change it", async () => {
  const db = as("grandma");
  await assertSucceeds(getDoc(doc(db, `families/${FID}/events/ev1`)));
  await assertFails(setDoc(doc(db, `families/${FID}/events/ev1`), { attend: "going" }, { merge: true }));
  await assertFails(deleteDoc(doc(db, `families/${FID}/events/ev1`)));
});

test("parents change the board, but not membership or server data", async () => {
  const db = as("parent");
  await assertSucceeds(setDoc(doc(db, `families/${FID}/events/ev1`), { attend: "going" }, { merge: true }));
  await assertSucceeds(setDoc(doc(db, `families/${FID}/timetable/t1`), { person: "alva" }));
  await assertSucceeds(getDoc(doc(db, `families/${FID}/meta/sync`)));
  await assertFails(setDoc(doc(db, `families/${FID}/meta/sync`), { lastRun: "y" }));
  await assertFails(setDoc(doc(db, `families/${FID}/members/grandma`), { role: "owner" }));
  await assertFails(setDoc(doc(db, `families/${FID}`), { name: "Mine", ownerUid: "parent" }, { merge: true }));
  await assertFails(setDoc(doc(db, `families/${FID}/secret/x`), { a: 1 }));
});

test("server-only collections and other people's profiles are closed", async () => {
  const db = as("owner");
  await assertFails(getDoc(doc(db, "widgetTokens/abc")));
  await assertFails(getDoc(doc(db, "usage/fam1_202612")));
  await assertFails(setDoc(doc(db, "usage/fam1_202612"), { reads: 0 }));
  await assertFails(getDoc(doc(db, "users/parent")));
  await assertSucceeds(setDoc(doc(db, "users/owner/devices/d1"), { token: "t" }));
});
