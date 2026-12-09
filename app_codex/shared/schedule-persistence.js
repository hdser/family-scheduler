import { cleanFields, collections, complete, id, label, Problem, requireThat } from './records.js';

// Keep even four maximum-sized club images below one megabyte per request. A retry of
// any chunk makes the same decisions against the latest records at their stable IDs.
export const scheduleChunkSize = 4;
export const importCounts = () => ({ added: 0, assigned: 0, existing: 0, conflicts: 0 });

export function validateScheduleRecords(records, max = Infinity) {
  requireThat(Array.isArray(records) && records.length <= max, 400, 'Invalid schedule import size.');
  const keys = new Set();
  return records.map(row => {
    requireThat(row && collections.includes(row.collection), 400, 'Unknown schedule collection.');
    const key = row.collection + '/' + id(row.id);
    requireThat(!keys.has(key), 400, 'The same schedule ID appears twice in this import.');
    keys.add(key);
    const fields = cleanFields(row.collection, row.fields);
    if (row.fillSymbol === true) {
      requireThat(row.collection === 'clubs' && Object.keys(fields).length === 1 && fields.symbol,
        400, 'Choose a club and a valid symbol.');
      label(row.expectedName);
      return { collection: row.collection, id: row.id, fields, fillSymbol: true, expectedName: row.expectedName };
    }
    requireThat(row.fillSymbol == null || row.fillSymbol === false, 400, 'Unknown schedule import action.');
    complete(row.collection, fields);
    return { collection: row.collection, id: row.id, fields, fillSymbol: false };
  });
}

export function sameValue(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && sameValue(a[k], b[k]));
}

export function sameScheduleIdentity(collection, current, proposed) {
  const normalize = name => typeof name === 'string' && name.trim().normalize('NFKC').toLowerCase();
  const adult = person => ['adult', 'caregiver'].includes(person.kind);
  return normalize(current.name) === normalize(proposed.name) &&
    (collection !== 'people' || adult(current) === adult(proposed));
}

export function applyScheduleRecords(records, currentAt, save) {
  const result = importCounts(), updatedAt = new Date().toISOString();
  records.forEach((row, i) => {
    const current = currentAt(row, i);
    if (row.fillSymbol) {
      if (current?.name !== row.expectedName) result.conflicts++;
      else if (current.symbol == null) {
        save(row, i, { symbol: row.fields.symbol, revision: (current.revision || 0) + 1, updatedAt }, true);
        result.assigned++;
      } else if (current.symbol === row.fields.symbol) result.existing++;
      else result.conflicts++;
    } else if (!current) {
      save(row, i, { ...row.fields, revision: 1, source: 'manual', updatedAt }, false);
      result.added++;
    } else if (['people', 'clubs'].includes(row.collection) && !sameScheduleIdentity(row.collection, current, row.fields)) {
      // Subsequent events refer to this ID. Start a new preview before linking anything to the wrong household profile or club.
      throw new Problem(409, 'A family profile or club changed during import. Preview the file again before adding its schedule.');
    } else if (Object.entries(row.fields).every(([key, value]) => sameValue(current[key] ?? null, value))) {
      result.existing++;
    } else result.conflicts++;
  });
  return result;
}
