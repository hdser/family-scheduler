export function editBase(record, fields) {
  return Object.fromEntries(Object.keys(fields).map((key) => {
    const value = record && Object.hasOwn(record, key)
      ? record[key]
      : key.split('.').reduce((data, part) => data?.[part], record);
    return [key, value ?? null];
  }));
}

export function reviewedEdit(conflict) {
  const fields = conflict.changes || conflict.fields || conflict.mine || {};
  const current = conflict.current || conflict.latest || conflict.theirs || {};
  return { fields, current, base: editBase(current, fields) };
}
