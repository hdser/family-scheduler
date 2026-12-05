import { applyRecordEdit, collections, complete, id, label, mergePatch, Problem, scheduleFields } from '../shared/records.js';
import { applyScheduleRecords, importCounts, scheduleChunkSize, validateScheduleRecords } from '../shared/schedule-persistence.js';
import { possibleEvent } from '../shared/schedule.js';

export function privateLink(access, origin = location.origin) {
  const packed = btoa(JSON.stringify([access.householdId, access.key, access.capability]))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return origin + '/#family=' + packed;
}

export function readPrivateLink(input) {
  const value = typeof input === 'string' ? input.trim() : '';
  try {
    const raw = value.includes('#family=') ? value.slice(value.lastIndexOf('#family=') + 8) : value;
    if (!raw || raw.length > 1500 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw Error();
    const [householdId, key, capability, ...extra] = JSON.parse(atob(raw.replaceAll('-', '+').replaceAll('_', '/')));
    if (extra.length || !/^[A-Za-z0-9_-]{16,128}$/.test(householdId) ||
        !/^[A-Za-z0-9_-]{43}$/.test(key) || !/^[A-Za-z0-9_-]{20,128}$/.test(capability)) throw Error();
    return { householdId, key, capability };
  } catch { throw Error('Paste the complete private family link or recovery code.'); }
}

export function privateData(rows, householdId, includeMemberEmails = false) {
  const data = Object.fromEntries(collections.map(name => [name, []]));
  for (const row of rows) {
    if (row.collection === 'household' && row.id === 'settings') {
      data.household = { id: householdId, name: row.data.name, timezone: row.data.timezone };
    } else if (collections.includes(row.collection)) {
      const { mutations, forwardingEmail, ...record } = row.data;
      if (includeMemberEmails && row.collection === 'people' && forwardingEmail) record.forwardingEmail = forwardingEmail;
      data[row.collection].push({ ...record, id: row.id });
    }
  }
  if (!data.household) throw Error('The private household could not be opened.');
  return data;
}

export function familyMetadata(name, timezone) {
  const clean = label(timezone, 80);
  try { new Intl.DateTimeFormat('en', { timeZone: clean }); }
  catch { throw Error('Choose a valid household time zone.'); }
  return { name: label(name), timezone: clean };
}

export async function privateRecord(session, collection, recordId, request, method) {
  if (!collections.includes(collection)) throw new Problem(400, 'Unknown schedule collection.');
  id(recordId);
  await session.write(collection, recordId, current => {
    const revision = current?.revision || 0;
    if (request.idempotencyKey && current?.mutations?.includes(request.idempotencyKey)) return current;
    if (request.revision != null && request.revision !== revision) throw new Problem(409, 'This item changed on another device.');
    if (method === 'DELETE') {
      if (!current) throw new Problem(404, 'This item has already been removed.');
      return null;
    }
    if (request.create === Boolean(current)) throw new Problem(409,
      current ? 'This item already exists.' : 'Another family member removed this item.');
    let profile = current || {}, fields = request.fields;
    if (collection === 'people' && Object.hasOwn(fields, 'forwardingEmail')) {
      if (session.role !== 'owner') throw new Problem(403, 'Only the owner can change a family forwarding email.');
      const {forwardingEmail, ...rest} = fields;
      const email = String(forwardingEmail || '').trim().toLowerCase();
      if (email && (email.length > 254 || !/^[^\s<>,;@"()]+@(?:[a-z0-9-]+\.)+[a-z0-9-]+$/u.test(email)))
        throw new Problem(400, 'Enter one email address for this family member.');
      profile = mergePatch(profile, {forwardingEmail:email || null}, request.base);
      if (!email) delete profile.forwardingEmail;
      fields = rest;
    }
    const merged = complete(collection, applyRecordEdit(collection, profile, fields, request.base));
    return { ...merged, source: current?.source || 'manual', revision: revision + 1,
      ...(collection === 'events' && possibleEvent(current || {}) ? { wasPossible: true } : {}),
      updatedAt: new Date().toISOString(),
      mutations: [...(current?.mutations || []).slice(-15), ...(request.idempotencyKey ? [request.idempotencyKey] : [])] };
  });
  return { id: recordId };
}

export async function importPrivateSchedule(session, input, privateProfiles = []) {
  const rows = validateScheduleRecords(input), total = importCounts();
  // Only a verified copy of an existing private family supplies these contacts.
  // Portable schedule files can neither grant mail access nor overwrite it.
  const contacts = new Map(privateProfiles.filter(p => p.forwardingEmail).map(p => [p.id, p.forwardingEmail]));
  for (let start = 0; start < rows.length; start += scheduleChunkSize) {
    const counts = [];
    await session.writeBatch(rows.slice(start, start + scheduleChunkSize).map((row, i) => ({
      collection: row.collection, id: row.id, edit: current => {
        let next = current;
        counts[i] = applyScheduleRecords([row], () => current, (_row, _index, value, patch) => {
          next = patch ? { ...current, ...value } : value;
          if (!current && row.collection === 'people' && contacts.has(row.id)) next.forwardingEmail = contacts.get(row.id);
        });
        return next;
      },
    })));
    for (const result of counts) for (const key of Object.keys(total)) total[key] += result[key];
  }
  return total;
}

export function initialPrivateRows(metadata, records) {
  const rows = [{ collection: 'household', id: 'settings', data: metadata }];
  applyScheduleRecords(records, () => null, (record, _i, data) => {
    rows.push({ collection: record.collection, id: record.id, data });
  });
  return rows;
}

export function scheduleForMigration(data) {
  return collections.flatMap(collection => (data[collection] || []).map(record => ({
    collection, id: record.id, fields: scheduleFields(collection, record),
  })));
}
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}
export function migrationMatches(before, after) {
  const comparable = data => scheduleForMigration(data).sort((a,b) => a.collection.localeCompare(b.collection) || a.id.localeCompare(b.id));
  const contacts = data => canonical(Object.fromEntries((data.people || []).filter(p => p.forwardingEmail).map(p => [p.id,p.forwardingEmail])));
  return before.household.name === after.household.name && before.household.timezone === after.household.timezone &&
    JSON.stringify(contacts(before)) === JSON.stringify(contacts(after)) &&
    JSON.stringify(canonical(comparable(before))) === JSON.stringify(canonical(comparable(after)));
}
