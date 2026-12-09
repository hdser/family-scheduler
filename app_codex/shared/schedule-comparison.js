import { sameValue } from './schedule-persistence.js';

export function comparisonFields(group, fields, children) {
  const {who, person, personId, kid, attendAt, doneAt, hiddenAt, ...data} = fields;
  const people = data.personIds ?? who ?? [kid || person || personId];
  const ids = people.flatMap(p => p === 'both' && children.length === 2 ? children : [p]);
  data.personIds = [...new Set(ids.filter(Boolean))].sort();
  if (group === 'events') {
    data.status ||= 'confirmed';
    data.optional ??= false;
    data.hidden ??= false;
    // The board used one answer as a fallback for each named participant.
    const answers = {...data.attendBy};
    if (data.attend && data.personIds.length) {
      for (const id of data.personIds) answers[id] ||= data.attend;
      delete data.attend;
    }
    if (Object.keys(answers).length) data.attendBy = answers;
    else delete data.attendBy;
  }
  if (group === 'todos') data.done ??= false;
  return Object.fromEntries(Object.entries(data).filter(([,v]) => v != null && v !== ''));
}

function identity(group,row) {
  const name = row.title || row.label;
  const when = row.date || row.from || row.due || row.start || row.day;
  if (!name || !when) return null;
  const slot = group === 'routine' || group === 'timetable' ? [row.date || row.day,row.start] : String(when).slice(0,10);
  return JSON.stringify([name.trim().toLowerCase(),row.personIds,slot,group === 'todos' ? row.eventId : null]);
}

function indexUnique(rows, keyOf) {
  const index = new Map();
  for (const [id,row] of rows) {
    const key = keyOf(row);
    if (key) index.set(key,index.has(key) ? null : id);
  }
  return index;
}

const words = s => String(s || '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || [];
const generic = new Set('the a an at of vs versus match game fixture training practice träning matchen against mot'.split(' '));
function titleKey(title) {
  return [...new Set(words(title).filter(w => !generic.has(w)))].sort().join(' ');
}
function suggestionKeys(group,row) {
  if (group === 'todos') {
    if (!row.eventId || !row.due || !words(row.title).some(w => ['rsvp','reply','respond','svara','osa'].includes(w))) return [];
    return [[JSON.stringify([row.eventId,row.due,row.personIds]),'Same linked event, reply action and deadline']];
  }
  if (group !== 'events' || !row.start?.includes('T') || !row.personIds.length || row.personIds.includes('both')) return [];
  const slot = [row.start,row.personIds];
  const title = titleKey(row.title);
  const keys = [];
  if (title) keys.push([JSON.stringify([...slot,'title',title]),'Same people, start time and words in the title']);
  const team = titleKey(row.team);
  if (team && row.place?.trim()) keys.push([JSON.stringify([...slot,'team',team,row.place.trim().toLowerCase()]),
    'Same people, start time, team and venue']);
  return keys;
}

// Consider only reciprocal, unique candidates. Indexes keep large exports linear.
// Ambiguous evidence blocks a suggestion even if another key appears unique.
function suggest(group,file,family) {
  const indexes = [file,family].map(rows => {
    const index = new Map();
    for (const [id,row] of rows) for (const [key] of suggestionKeys(group,row))
      index.set(key,index.has(key) ? null : id);
    return index;
  });
  function candidates(rows,otherIndex) {
    const found = new Map();
    for (const [id,row] of rows) {
      const hits = suggestionKeys(group,row).filter(([key]) => otherIndex.has(key));
      const ids = new Set(hits.map(([key]) => otherIndex.get(key)));
      if (ids.size === 1 && !ids.has(null)) found.set(id,{id:[...ids][0],reason:hits[0][1]});
    }
    return found;
  }
  const left = candidates(file,indexes[1]), right = candidates(family,indexes[0]);
  const suggestions = [];
  for (const [fileId,{id:familyId,reason}] of left)
    if (right.get(familyId)?.id === fileId) suggestions.push({group,fileId,familyId,reason});
  return suggestions;
}

export function compareSchedules(snapshot, pairs = [], separated = []) {
  const report = {matched:0,changed:[],fileOnly:[],familyOnly:[],suggestions:[],pairs:[],warnings:snapshot.warnings};
  const matchedEventIds = new Map();
  const separate = new Set(separated.map(p => JSON.stringify([p.group,p.fileId,p.familyId])));
  for (const {group,file:source,family:target} of snapshot.records) {
    const file = new Map(source), family = new Map(target);
    if (group === 'todos') for (const [id,row] of file) {
      if (matchedEventIds.has(row.eventId)) file.set(id,{...row,eventId:matchedEventIds.get(row.eventId)});
    }
    function compare(fileId,familyId,reason) {
      const a = file.get(fileId), b = family.get(familyId);
      if (group === 'events') matchedEventIds.set(fileId,familyId);
      const fields = [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k => !sameValue(a[k],b[k]));
      const pair = {group,fileId,familyId};
      if (reason) report.pairs.push({...pair,file:a,family:b,reason});
      if (fields.length) report.changed.push({...pair,file:a,family:b,fields});
      else report.matched++;
      file.delete(fileId);
      family.delete(familyId);
    }
    for (const id of file.keys()) if (family.has(id)) compare(id,id);
    for (const pair of pairs) if (pair.group === group && file.has(pair.fileId) && family.has(pair.familyId))
      compare(pair.fileId,pair.familyId,'Paired by you');
    const other = indexUnique(family,row => identity(group,row));
    for (const [key,id] of indexUnique(file,row => identity(group,row))) {
      const candidate = other.get(key);
      if (id && candidate && !separate.has(JSON.stringify([group,id,candidate])))
        compare(id,candidate,'Same name, people and date or slot');
    }
    for (const p of suggest(group,file,family))
      if (!separate.has(JSON.stringify([group,p.fileId,p.familyId]))) report.suggestions.push(p);
    for (const [id,row] of file) report.fileOnly.push({group,id,row});
    for (const [id,row] of family) report.familyOnly.push({group,id,row});
  }
  return report;
}

// Downloadable counts deliberately exclude record IDs, titles, people, links and export warnings.
export function comparisonSummary(report) {
  const fields = {};
  for (const row of report.changed) for (const key of row.fields) fields[key] = (fields[key] || 0) + 1;
  return {format:'kinday-comparison-summary',version:1,identical:report.matched,
    different:report.changed.length,onlyInExport:report.fileOnly.length,onlyInKinDay:report.familyOnly.length,
    suggested:report.suggestions.length,pairedByParent:report.pairs.filter(p => p.reason === 'Paired by you').length,
    differingFields:fields};
}
