// The board's database calls, answered by Firestore under families/{fid}/.
// The board calls db.collection(name).onSnapshot(...) and db.doc("events/<id>").set/update/delete.
// Firestore keeps a copy on the phone, so the board works offline and edits sync later.

import { collection, deleteDoc, doc, onSnapshot, setDoc } from "firebase/firestore";

const ONLINE_WAIT_MS = 4000;

// Edits the server hasn't confirmed yet (saved on the phone, waiting to sync).
let pending = 0;
const track = (delta) => {
  pending = Math.max(0, pending + delta);
  window.dispatchEvent(new CustomEvent("teamsheet:pending", { detail: pending }));
};

export function familyDb(firestore, fid, uid) {
  const ref = (col, id) => doc(firestore, "families", fid, col, id);
  const stamp = (x) => ({ ...x, updatedBy: uid });
  const docApi = (col, id) => ({
    set: (x) => settle(setDoc(ref(col, id), stamp(x))),
    // A merge, like the artifact database's update: it also creates the document if needed.
    update: (x) => settle(setDoc(ref(col, id), stamp(x), { merge: true })),
    delete: () => settle(deleteDoc(ref(col, id))),
  });
  return {
    collection: (col) => ({
      onSnapshot(next, onError) {
        return onSnapshot(
          collection(firestore, "families", fid, col),
          (s) => {
            const docs = s.docs.map((d) => ({ id: d.id, exists: true, data: () => d.data() }));
            next({ docs, size: docs.length, empty: !docs.length, metadata: s.metadata });
          },
          (e) => onError && onError(e.code === "permission-denied" ? { code: "revoked" } : e),
        );
      },
      doc: (id) => docApi(col, id),
    }),
    doc(path, id) {
      if (id === undefined) {
        const parts = String(path).split("/");
        id = parts.pop();
        path = parts.join("/");
      }
      return docApi(path, id);
    },
  };
}

/**
 * Firestore applies a write on the phone at once but only resolves when the server has it.
 * The board waits on that promise (to close a form, show "Saved"), so when offline or slow
 * we resolve early: the change is already on screen and will sync. A later server refusal
 * is reported through a "teamsheet:write-error" event.
 */
function settle(promise) {
  track(1);
  promise.then(
    () => track(-1),
    () => track(-1),
  );
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        resolve();
      }
    };
    promise.then(finish, (e) => {
      const err = e && e.code === "permission-denied" ? { code: "invalid_argument" } : { code: e?.code || "error" };
      if (!done) {
        done = true;
        reject(err);
      } else {
        window.dispatchEvent(new CustomEvent("teamsheet:write-error", { detail: err }));
      }
    });
    if (!navigator.onLine) finish();
    else setTimeout(finish, ONLINE_WAIT_MS);
  });
}
