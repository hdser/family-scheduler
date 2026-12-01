// An in-memory stand-in for the database, for the sample board and for tests.
// Same surface as firestore-db.js; a port of the mock in scripts/preview.py.

export function memoryDb(initial) {
  const data = structuredClone(initial);
  const subs = {};
  const snap = (col) => {
    const docs = Object.entries(data[col] || {}).map(([id, v]) => ({ id, exists: true, data: () => v }));
    return { docs, size: docs.length, empty: !docs.length };
  };
  const emit = (col) => setTimeout(() => (subs[col] || []).forEach((fn) => fn(snap(col))), 0);
  const ref = (col, id) => ({
    set(x) {
      (data[col] ||= {})[id] = structuredClone(x);
      emit(col);
      return Promise.resolve();
    },
    update(x) {
      (data[col] ||= {})[id] = { ...(data[col][id] || {}), ...structuredClone(x) };
      emit(col);
      return Promise.resolve();
    },
    delete() {
      if (data[col]) delete data[col][id];
      emit(col);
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
  return db;
}
