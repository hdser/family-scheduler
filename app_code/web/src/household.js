// The signed-in person's household and what the board needs to know about it (settings
// and people); starting a new household (from onboarding.js) or a sample one.

import { collection, doc, getDoc, getDocs, serverTimestamp, writeBatch } from "firebase/firestore";
import { sampleShiftDays, shiftDates } from "@teamsheet/shared/sample";
import { nowIn } from "@teamsheet/shared/time";
import { personIdFor } from "@teamsheet/shared/people";
import sampleDb from "../.generated/sample-db.json";
import demo from "./demo/household.json";

/** Settings kept on families/{fid} that the board reads (see ../../docs/data-model.md). */
const SETTINGS = ["name", "timezone", "locale", "forwardAddress", "area", "fillContext", "examples", "league", "clubs"];
// (trustedSenders stays on the family record; only Settings uses it)

/** The person's household, or null if they have none yet. */
export async function findHousehold(db, user) {
  const userRef = doc(db, "users", user.uid);
  const profile = await getDoc(userRef);
  const fid = profile.exists() ? profile.data().defaultFamilyId : null;
  if (fid) {
    try {
      const [member, family] = await Promise.all([
        getDoc(doc(db, "families", fid, "members", user.uid)),
        getDoc(doc(db, "families", fid)),
      ]);
      if (member.exists() && family.exists()) return loadHouse(db, fid, member.data().role, family.data(), member.data().personId);
    } catch (e) {
      if (e.code !== "permission-denied") throw e; // no longer a member
    }
  }
  return null;
}

/** A new, empty household: the person as its owner, the kids, and the person as an adult. */
export async function createHousehold(db, user, { name, timezone, kids, myName }) {
  const famRef = doc(collection(db, "families"));
  const taken = [];
  const people = kids.map((kid, i) => {
    const id = personIdFor(kid, taken);
    taken.push(id);
    return { id, kind: "kid", name: kid, initial: kid[0].toUpperCase(), order: i + 1 };
  });
  const me = (myName || user.displayName || "").trim().split(" ")[0] || "Me";
  const myId = personIdFor(me, taken);
  people.push({ id: myId, kind: "adult", name: me, initial: me[0].toUpperCase(), order: 10 });
  const family = { name, timezone, locale: "en", ownerUid: user.uid, createdAt: serverTimestamp() };
  await startHousehold(db, user, famRef, family, myId);
  const batch = writeBatch(db);
  for (const { id, ...p } of people) batch.set(doc(famRef, "people", id), p);
  await batch.commit();
  return loadHouse(db, famRef.id, "owner", family, myId);
}

// The household, its owner and the owner's profile in one go; everything else needs the
// owner to exist first (the security rules check membership).
function startHousehold(db, user, famRef, family, personId) {
  const batch = writeBatch(db);
  batch.set(famRef, family);
  batch.set(doc(famRef, "members", user.uid), {
    uid: user.uid,
    role: "owner",
    personId,
    name: user.displayName || "",
    email: user.email || "",
    joinedAt: serverTimestamp(),
  });
  batch.set(doc(db, "users", user.uid), { defaultFamilyId: famRef.id, name: user.displayName || "" }, { merge: true });
  return batch.commit();
}

export async function loadHouse(db, fid, role, family, personId = null) {
  const people = await getDocs(collection(db, "families", fid, "people"));
  const house = { people: people.docs.map((d) => ({ id: d.id, ...d.data() })) };
  for (const k of SETTINGS) if (family[k] !== undefined) house[k] = family[k];
  return { fid, role, family, house, personId };
}

/** A household filled with the fictional sample family, moved onto the current week. */
export async function createSampleHousehold(db, user) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || demo.timezone;
  const famRef = doc(collection(db, "families"));
  const { people, forwardAddress, ...settings } = demo; // the sample's forwarding address is fictional
  const family = { ...settings, timezone, locale: "en", ownerUid: user.uid, sample: true, createdAt: serverTimestamp() };
  await startHousehold(db, user, famRef, family, null);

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
