// A stand-in for the database, for the sample board and for tests: in memory, and (in the
// demo Android app) kept in the phone's storage under `persistKey` so edits survive.
// Same surface as firestore-db.js; a port of the mock in scripts/preview.py.

export function memoryDb(initial, { persistKey = null, onChange = null } = {}) {
  let saved = null;
  try {
    saved = persistKey ? JSON.parse(localStorage.getItem(persistKey) || "null") : null;
  } catch {}
  const data = structuredClone(saved || initial);
  const subs = {};
  let timer = null;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (persistKey) {
        try {
          localStorage.setItem(persistKey, JSON.stringify(data));
        } catch {}
      }
      onChange?.(data);
    }, 200);
  };
  const snap = (col) => {
    const docs = Object.entries(data[col] || {}).map(([id, v]) => ({ id, exists: true, data: () => v }));
    return { docs, size: docs.length, empty: !docs.length };
  };
  const emit = (col) => setTimeout(() => (subs[col] || []).forEach((fn) => fn(snap(col))), 0);
  const ref = (col, id) => ({
    set(x) {
      (data[col] ||= {})[id] = structuredClone(x);
      emit(col);
      changed();
      return Promise.resolve();
    },
    update(x) {
      (data[col] ||= {})[id] = { ...(data[col][id] || {}), ...structuredClone(x) };
      emit(col);
      changed();
      return Promise.resolve();
    },
    delete() {
      if (data[col]) delete data[col][id];
      emit(col);
      changed();
      return Promise.resolve();
    },
  });
  const db = {
    collection: (col) => ({
      onSnapshot(next) {
        (subs[col] ||= []).push(next);
        setTimeout(() => next(snap(col)), 10);
        return () => (subs[col] = subs[col].filter((f) => f !== next));
      },
      doc: (id) => ref(col, id),
    }),
    doc(path, id) {
      if (id === undefined) {
        const parts = String(path).split("/");
        id = parts.pop();
        path = parts.join("/");
      }
      return ref(path, id);
    },
  };
  window.__memoryDb = data; // for tests
  if (persistKey && !saved) changed(); // keep the first version too
  onChange?.(data);
  return db;
}
