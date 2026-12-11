import { cleanFields, collections, complete, id, scheduleFields } from './records.js';
import { symbolIndex } from './club-symbols.js';
import { instant, wallKey } from './schedule.js';
import { sameScheduleIdentity } from './schedule-persistence.js';
export { readCalendarSchedule } from './ical-import.js';

const format = 'family-team-sheet';
const groupOrder = ['people', 'clubs', 'routine', 'events', 'timetable', 'breaks', 'todos', 'teamSymbols'];
const plain = (value) => Boolean(value && typeof value === 'object' && !Array.isArray(value));

function rowsOf(group, input) {
  if (input === undefined) return [];
  if (!Array.isArray(input) && !plain(input)) throw Error('Invalid collection: ' + group);
  const items = Array.isArray(input) ? input.map((row) => [row?.id, row]) : Object.entries(input);
  const seen = new Set();
  return items.map(([key, row]) => {
    if (!plain(row)) throw Error('Invalid ' + group + ' entry.');
    id(key);
    if (seen.has(key))
      throw Error('Conflicting IDs in ' + group + ': ' + key);
    seen.add(key);
    return { ...row, id: key };
  });
}

export function scheduleExport(state, logos) {
  const zone = state.household?.timezone || 'UTC';
  const records = Object.fromEntries(
    collections.map((group) => [
      group,
      Object.fromEntries(rowsOf(group, state[group]).map((row) => [row.id, legacyFields(group, row, zone)])),
    ]),
  );
  return {
    format,
    version: 1,
    family: { board: { title: state.household?.name, timezone: state.household?.timezone } },
    records,
    ...(logos?.l?.length ? { logos } : {}),
  };
}

function remapPeople(fields, ids) {
  const match = (key) => ids.get(key) ?? key;
  for (const key of ['kid', 'person', 'personId']) if (fields[key]) fields[key] = match(fields[key]);
  for (const key of ['kids', 'personIds', 'who'])
    if (Array.isArray(fields[key])) fields[key] = fields[key].map(match);
  if (plain(fields.attendBy))
    fields.attendBy = Object.fromEntries(Object.entries(fields.attendBy).map(([k, v]) => [match(k), v]));
}

function peopleFrom(records, family, source, warnings) {
  const people = records.people;
  const profiles = new Map(people.map((person) => [person.id, person]));
  for (const [group, kind] of [
    ['kids', 'child'],
    ['adults', 'adult'],
  ]) {
    for (const p of rowsOf('family.' + group, family?.[group])) {
      const person = { ...p, kind },
        existing = profiles.get(p.id);
      if (existing && !sameScheduleIdentity('people', existing, person))
        throw Error('Profile ID ' + p.id + ' identifies two different people in the import file.');
      if (!existing) profiles.set(p.id, person);
    }
  }
  // Old flat board dumps have no family settings. The original IDs still connect their events and slots.
  if (!profiles.size && source.people === undefined) {
    for (const [group, rows] of Object.entries(records))
      for (const row of rows) {
        const explicit = [row.kid, row.person, row.personId, ...(row.kids || []), ...(row.who || [])];
        for (const key of explicit.filter((key) => key && key !== 'both')) {
          id(key);
          const kind = group === 'timetable' && row.kind === 'work' ? 'adult' : 'child';
          if (!profiles.has(key) || kind === 'adult')
            profiles.set(key, { id: key, name: key.charAt(0).toUpperCase() + key.slice(1), kind });
        }
      }
    if (profiles.size)
      warnings.add(
        'This older export uses profile IDs. Check the names and roles in Family members after importing.',
      );
  }
  return [...profiles.values()];
}

const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : plain(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
function unchanged(row, fields) {
  return Object.entries(fields).every(
    ([k, v]) => JSON.stringify(canonical(row[k] ?? null)) === JSON.stringify(canonical(v)),
  );
}

function legacyFields(group, row, zone) {
  const fields = scheduleFields(group, row);
  if (group === 'events' && plain(fields.attendBy)) {
    fields.attendBy = Object.fromEntries(Object.entries(fields.attendBy)
      .map(([person,answer]) => [person, plain(answer) && Object.hasOwn(answer,'v') ? answer.v : answer]));
  }
  if (
    (group === 'routine' || group === 'timetable') &&
    typeof fields.day === 'string' &&
    /^[1-7]$/.test(fields.day)
  )
    fields.day = Number(fields.day);
  if (group === 'routine' && !fields.end && /^([01]\d|2[0-3]):[0-5]\d$/.test(fields.start)) {
    // The artifact displays a 90-minute training when only its starting time was stored.
    const [hour, minute] = fields.start.split(':').map(Number);
    const end = (hour * 60 + minute + 90) % (24 * 60);
    fields.end = String(Math.floor(end / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0');
  }
  if (
    group === 'events' &&
    !fields.end &&
    row.durationMin &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(fields.start)
  ) {
    const duration = Number(row.durationMin);
    if (!Number.isSafeInteger(duration) || duration <= 0)
      throw Error('Invalid event duration for ' + row.id + '.');
    fields.end = wallKey(instant(fields.start, zone).getTime() + duration * 60_000, zone).slice(0, 16);
  }
  return fields;
}

const comparisonGroups = ['events', 'routine', 'timetable', 'breaks', 'todos'];

// Compare the fields Samdag imports. Source IDs take precedence over a unique
// title/person/date match for entries added independently after the first import.
export function compareScheduleExport(document, state) {
  const source = document?.format ? document.records : document;
  const groups = comparisonGroups.filter(group => source && Object.hasOwn(source, group));
  if (!groups.length) throw Error('Choose a board or Samdag JSON export containing schedule items.');
  const imported = previewHouseholdImport(document, {household:state.household, people:state.people});
  const report = {matched:0, changed:[], fileOnly:[], familyOnly:[], warnings:imported.warnings};
  const matchedEventIds = new Map();
  function comparable(group, fields) {
    const data = {...fields};
    const people = data.personIds ?? data.who ?? [data.kid || data.person || data.personId];
    for (const field of ['who','person','personId','kid','attendAt','doneAt','hiddenAt']) delete data[field];
    data.personIds = [...new Set(people.filter(p => p && p !== 'both'))].sort();
    if (group === 'events') {
      data.status ||= 'confirmed';
      data.optional ??= false;
      data.hidden ??= false;
    }
    if (group === 'todos') data.done ??= false;
    return Object.fromEntries(Object.entries(data).filter(([,v]) => v != null && v !== ''));
  }
  function identity(group, row) {
    const name = row.title || row.label;
    const when = row.date || row.from || row.due || row.start || row.day;
    if (!name || !when) return null;
    const slot = group === 'routine' || group === 'timetable' ? [row.date || row.day, row.start] : String(when).slice(0,10);
    return JSON.stringify([name.trim().toLowerCase(),row.personIds,slot]);
  }
  for (const group of groups) {
    const file = new Map(imported.records.filter(r => r.collection === group).map(r => [r.id, comparable(group,r.fields)]));
    const family = new Map(rowsOf(group, state[group]).map(r => [r.id, comparable(group,legacyFields(group,r,state.household.timezone))]));
    if (group === 'todos') for (const row of file.values()) {
      if (matchedEventIds.has(row.eventId)) row.eventId = matchedEventIds.get(row.eventId);
    }
    function compare(id, otherId) {
      const a = file.get(id), b = family.get(otherId);
      if (group === 'events') matchedEventIds.set(id,otherId);
      const fields = [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k =>
        JSON.stringify(canonical(a[k])) !== JSON.stringify(canonical(b[k])));
      if (fields.length) report.changed.push({group, file:a, family:b, fields});
      else report.matched++;
      file.delete(id);
      family.delete(otherId);
    }
    for (const id of file.keys()) if (family.has(id)) compare(id,id);
    function byIdentity(records) {
      const result = new Map();
      for (const [id,row] of records) {
        const key = identity(group,row);
        if (key) result.set(key,result.has(key) ? null : id);
      }
      return result;
    }
    const other = byIdentity(family);
    for (const [key,id] of byIdentity(file)) if (id && other.get(key)) compare(id,other.get(key));
    for (const row of file.values()) report.fileOnly.push({group,row});
    for (const row of family.values()) report.familyOnly.push({group,row});
  }
  return report;
}

function skipDependentRows(result, records, blocked, warnings) {
  if (!blocked.size) return;
  const dependents = new Map();
  for (const [collection, rows] of Object.entries(records))
    for (const row of rows) {
      for (const [field, group] of [
        ['club', 'clubs'],
        ['cancelsRoutine', 'routine'],
        ['overrideRoutine', 'routine'],
        ['yieldsTo', 'routine'],
        ['eventId', 'events'],
      ]) {
        const id = row[field];
        if (!id) continue;
        const key = group + '/' + id;
        if (!dependents.has(key)) dependents.set(key, []);
        dependents.get(key).push(collection + '/' + row.id);
      }
    }
  // Iterating the growing set follows transitive references, including cycles between routines.
  for (const key of blocked) for (const child of dependents.get(key) || []) blocked.add(child);
  let skipped = 0;
  result.records = result.records.filter((row) => {
    if (row.fillSymbol || !blocked.has(row.collection + '/' + row.id)) return true;
    result.counts[row.collection]--;
    skipped++;
    return false;
  });
  if (skipped) {
    warnings.add(
      skipped +
        (skipped === 1 ? ' linked item was' : ' linked items were') +
        ' skipped because a referenced club, activity or event could not be matched.',
    );
  }
}

export function previewHouseholdImport(document, currentState = {}, logoRows = []) {
  if (!plain(document)) throw Error('Choose a board export, calendar or logo library.');
  if (document.format !== undefined && (document.format !== format || document.version !== 1))
    throw Error('This export format or version is unsupported.');
  const packOnly = document.v === 2 && Array.isArray(document.l);
  const source = document.format ? document.records : document;
  if (!plain(source) || (!packOnly && !collections.some((c) => Object.hasOwn(source, c))))
    throw Error('The file has no recognized schedule collections.');
  const records = Object.fromEntries(groupOrder.map((group) => [group, rowsOf(group, source[group])]));
  const current = Object.fromEntries(
    groupOrder.map((group) => [
      group,
      new Map(rowsOf(group, currentState[group]).map((row) => [row.id, row])),
    ]),
  );
  const result = {
    records: [],
    counts: Object.fromEntries(groupOrder.map((c) => [c, 0])),
    existing: 0,
    conflicts: 0,
    assignments: 0,
    warnings: [],
  };
  const warnings = new Set(
    (Array.isArray(document.importWarnings) ? document.importWarnings : []).filter(
      (w) => typeof w === 'string',
    ),
  );
  const family = document.family;
  if (
    family?.board?.timezone &&
    currentState.household?.timezone &&
    family.board.timezone !== currentState.household.timezone
  )
    warnings.add(
      'The source uses ' +
        family.board.timezone +
        '. Board times will keep their clock times in ' +
        currentState.household.timezone +
        '.',
    );
  const exclusions = source.meta?.gcal;
  if (exclusions?.dismissed?.length || exclusions?.workDismissed?.length)
    warnings.add(
      'The old Google Calendar exclusions stay in the export. They apply to the original calendar sync.',
    );
  records.people = peopleFrom(records, family, source, warnings);
  const clubConfig = new Map(rowsOf('family.clubs', family?.clubs).map((c) => [c.id, c]));
  const logo = symbolIndex(logoRows);
  const people = new Map();
  const sourcePeople = new Set(records.people.map((row) => row.id)),
    claimedPeople = new Set();
  const blocked = new Set();
  const assigned = new Set();
  function assignClub(club, image) {
    if (image && club.symbol == null && !assigned.has(club.id)) {
      assigned.add(club.id);
      result.assignments++;
      result.records.push({
        collection: 'clubs',
        id: club.id,
        expectedName: club.name,
        fields: { symbol: image },
        fillSymbol: true,
      });
    }
  }
  const findImage = (c) =>
    [c.logoName, c.name, c.short]
      .filter(Boolean)
      .map((name) => logo(name, c.sport))
      .find(Boolean)?.image;
  for (const group of groupOrder) {
    for (const row of records[group]) {
      const fields = legacyFields(
        group,
        row,
        family?.board?.timezone || currentState.household?.timezone || 'UTC',
      );
      let existing = current[group].get(row.id);
      if (group === 'people') {
        if (typeof fields.name !== 'string') throw Error('Missing profile name for ' + row.id);
        const equivalent = (p) => sameScheduleIdentity('people', p, fields);
        if (existing && !equivalent(existing))
          throw Error(
            'Profile ID ' +
              row.id +
              ' already belongs to a different person. Resolve that profile before importing.',
          );
        if (!existing) {
          const matching = [...current.people.values()].filter(
            (p) => !sourcePeople.has(p.id) && equivalent(p),
          );
          if (matching.length > 1)
            throw Error(
              'More than one existing profile matches ' +
                row.name +
                '. Resolve the duplicate before importing.',
            );
          existing = matching[0];
        }
        if (existing) {
          if (claimedPeople.has(existing.id))
            throw Error(
              'Two imported profiles match ' +
                existing.name +
                '. Match their IDs or use distinct names before importing.',
            );
          people.set(row.id, existing.id);
          claimedPeople.add(existing.id);
          result.existing++;
          continue;
        }
      } else remapPeople(fields, people);
      if (group === 'clubs') {
        if (existing && !sameScheduleIdentity('clubs', existing, fields)) {
          result.conflicts++;
          blocked.add('clubs/' + row.id);
          continue;
        }
        const cfg = clubConfig.get(row.id);
        fields.logoName ??= row.logo_name || cfg?.logo_name;
        if (fields.logoName === undefined) delete fields.logoName;
        if (fields.symbol == null) {
          const image = findImage(fields);
          if (image) fields.symbol = image;
        }
      }
      if (row.attachments?.length || row.localPhotos?.length)
        warnings.add(
          'Original event attachments stay in the source. Save any photos or documents you need separately.',
        );
      if (row.wasPossible)
        warnings.add(
          'Previously confirmed possible events keep their current status. Their earlier feed history stays in the source.',
        );
      if (group === 'routine' && !fields.start && fields.note) {
        warnings.add(
          'Weekly note “' + (fields.label || row.id) + '” has no start time and stays in the board export.',
        );
        blocked.add('routine/' + row.id);
        continue;
      }
      try {
        complete(group, cleanFields(group, fields));
      } catch (err) {
        throw Error(group + ' / ' + row.id + ': ' + err.message);
      }
      if (existing) {
        if (group === 'clubs' && existing.symbol == null && fields.symbol) {
          const { symbol, ...rest } = fields;
          assignClub(existing, symbol);
          if (unchanged(existing, rest)) result.existing++;
          else result.conflicts++;
        } else if (unchanged(existing, fields)) result.existing++;
        else {
          result.conflicts++;
          if (group === 'events' || group === 'routine') blocked.add(group + '/' + row.id);
        }
      } else {
        result.counts[group]++;
        result.records.push({ collection: group, id: row.id, fields });
      }
    }
  }
  skipDependentRows(result, records, blocked, warnings);
  for (const club of current.clubs.values())
    if (club.symbol == null && !blocked.has('clubs/' + club.id)) assignClub(club, findImage(club));
  result.warnings = [...warnings];
  return result;
}
