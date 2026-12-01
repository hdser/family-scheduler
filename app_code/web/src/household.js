// Finds the signed-in person's household, or starts a sample one for them.
// (Step 2 replaces the sample with onboarding: name the household, add people, invite.)

import { collection, doc, getDoc, serverTimestamp, writeBatch } from "firebase/firestore";
import { sampleShiftDays, shiftDates } from "@teamsheet/shared/sample";
import { nowIn } from "@teamsheet/shared/time";
import sampleDb from "../.generated/sample-db.json";
import samplePeople from "../.generated/sample-people.json";
import sampleHousehold from "../.generated/sample-household.json";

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
      if (member.exists() && family.exists()) return { fid, role: member.data().role, family: family.data() };
    } catch (e) {
      if (e.code !== "permission-denied") throw e; // no longer a member: start a new one below
    }
  }
  onStatus?.("Setting up a sample household…");
  return createSampleHousehold(db, user, userRef);
}

async function createSampleHousehold(db, user, userRef) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || sampleHousehold.timezone;
  const famRef = doc(collection(db, "families"));
  const family = {
    name: sampleHousehold.name,
    timezone,
    locale: "en",
    ownerUid: user.uid,
    sample: true,
    createdAt: serverTimestamp(),
  };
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
  for (const p of samplePeople) seed.set(doc(famRef, "people", p.id), p);
  await seed.commit();
  return { fid: famRef.id, role: "owner", family };
}
