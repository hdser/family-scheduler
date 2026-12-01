// Finds the signed-in person's household and what the board needs to know about it
// (settings and people), or starts a sample one for them.
// (Onboarding, which starts an empty household of their own, is in onboarding.js.)

import { collection, doc, getDoc, getDocs, serverTimestamp, writeBatch } from "firebase/firestore";
import { sampleShiftDays, shiftDates } from "@teamsheet/shared/sample";
import { nowIn } from "@teamsheet/shared/time";
import sampleDb from "../.generated/sample-db.json";
import demo from "./demo/household.json";

/** Settings kept on families/{fid} that the board reads (see ../../docs/data-model.md). */
const SETTINGS = ["name", "timezone", "locale", "forwardAddress", "area", "fillContext", "examples", "league", "clubs"];

export async function ensureHousehold(db, user, onStatus) {
  const userRef = doc(db, "users", user.uid);
  const profile = await getDoc(userRef);
  const fid = profile.exists() ? profile.data().defaultFamilyId : null;
  if (fid) {
    try {
      const [member, family] = await Promise.all([
        getDoc(doc(db, "families", fid, "members", user.uid)),
        getDoc(doc(db, "families", fid)),
      ]);
      if (member.exists() && family.exists()) return loadHouse(db, fid, member.data().role, family.data());
    } catch (e) {
      if (e.code !== "permission-denied") throw e; // no longer a member: start a new one below
    }
  }
  onStatus?.("Setting up a sample household…");
  return createSampleHousehold(db, user, userRef);
}

export async function loadHouse(db, fid, role, family) {
  const people = await getDocs(collection(db, "families", fid, "people"));
  const house = { people: people.docs.map((d) => ({ id: d.id, ...d.data() })) };
  for (const k of SETTINGS) if (family[k] !== undefined) house[k] = family[k];
  return { fid, role, family, house };
}

async function createSampleHousehold(db, user, userRef) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || demo.timezone;
  const famRef = doc(collection(db, "families"));
  const { people, forwardAddress, ...settings } = demo; // the sample's forwarding address is fictional
  const family = { ...settings, timezone, locale: "en", ownerUid: user.uid, sample: true, createdAt: serverTimestamp() };
  const first = writeBatch(db);
  first.set(famRef, family);
  first.set(doc(famRef, "members", user.uid), {
    role: "owner",
    personId: null,
    name: user.displayName || "",
    email: user.email || "",
    joinedAt: serverTimestamp(),
  });
  first.set(userRef, { defaultFamilyId: famRef.id, name: user.displayName || "" }, { merge: true });
  await first.commit();

  // The sample board, moved onto the current week. meta/ is written only by the server.
  const data = shiftDates(sampleDb, sampleShiftDays(nowIn(timezone).slice(0, 10)));
  const seed = writeBatch(db);
  for (const [col, docs] of Object.entries(data)) {
    if (col === "meta") continue;
    for (const [id, value] of Object.entries(docs)) seed.set(doc(famRef, col, id), value);
  }
  for (const { id, ...p } of people) seed.set(doc(famRef, "people", id), p);
  await seed.commit();
  return loadHouse(db, famRef.id, "owner", family);
}
