import { displayDateTime } from './ui.js';

const groups = ['events','todos','routine','timetable','breaks'];
const describe = row => {
  const title = row.title || row.label || 'Schedule item';
  return row.optional && !/^optional\b/i.test(title) ? 'Optional · ' + title : title;
};
const tracked = ['title','label','kind','status','optional','start','meet','end','dailyHours','place','due','day','date','from','to','person','personIds','who','kid','kids','attend','attendBy','done','rsvpBy','registrationOpens','eventId','notes','note','kit','hidden','cancelsRoutine','overrideRoutine'];
const index = rows => new Map(rows.map(row => [row.id, Object.fromEntries(tracked.filter(key=>row[key] != null).map(key=>[key,row[key]]))]));
function same(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b,key) && same(a[key],b[key]));
}
function when(value) { return value ? displayDateTime(value) : ''; }
function details(row,people) {
  const ids = row.personIds || row.who || row.kids || [row.person || row.kid];
  const names = (Array.isArray(ids) ? ids : [ids]).map(id=>people.find(p=>p.id===id)?.name).filter(Boolean);
  const multiDay = row.start?.includes('T') && row.end?.slice(0,10) > row.start.slice(0,10);
  const start = row.dailyHours ? when(row.start.slice(0,10)) + ' – ' + when(row.end.slice(0,10)) :
    when(row.start?.length === 5 && row.date ? row.date + 'T' + row.start : row.start || row.from || row.date);
  return [names.join(' & '), start,
    row.dailyHours ? when(row.start.slice(11,16)) + '–' + when(row.end.slice(11,16)) + ' each day' :
      row.end?.includes('T') ? 'until ' + when(multiDay ? row.end : row.end.slice(11,16)) : '',row.place,
    row.registrationOpens ? 'Registration opens ' + when(row.registrationOpens) : '',
    row.due ? 'Due ' + when(row.due) : row.rsvpBy ? 'Reply by ' + when(row.rsvpBy) : ''].filter(Boolean).join(' · ');
}

export function changeLines(group, before, after, people) {
  const lines = [];
  for (const [id,row] of after) {
    const old = before.get(id);
    if (old && same(old,row)) continue;
    const type = group === 'todos' ? 'to-do' : group === 'timetable' ? 'slot' : group === 'routine' ? 'weekly activity' : group === 'breaks' ? 'break' : 'event';
    const action = !old ? 'Added ' + type : row.status === 'cancelled' && old.status !== 'cancelled' ? 'Cancelled' :
      group === 'todos' && row.done && !old.done ? 'Completed' : 'Updated ' + type;
    const diff = [];
    if (old) for (const [key,label] of [['meet','Meeting'],['start','Start'],['end','End'],['due','Deadline'],['rsvpBy','Reply by'],['place','Venue']]) {
      if (row[key] === old[key]) continue;
      const fmt = v => key === 'place' ? v : when(v);
      diff.push(label + ' ' + (old[key] ? fmt(old[key]) : 'unset') + ' → ' + (row[key] ? fmt(row[key]) : 'unset'));
    }
    lines.push({group,id,title:action + ' · ' + describe(row),detail:[details(row,people),...diff].filter(Boolean).join(' · ')});
  }
  for (const [id,row] of before) if (!after.has(id))
    lines.push({group,id,title:'Removed · ' + describe(row),detail:details(row,people)});
  return lines;
}

// A successful write comes back through the same listener as other family edits.
// Ignore only the response fields this browser wrote. Compare every other field
// against the original snapshot, including another person's RSVP on the same event.
function withoutLocalResponses(group, before, after, responses) {
  const compared = new Map(before), pending = new Map();
  for (const [token,response] of responses) {
    if (response.until < Date.now()) { responses.delete(token); continue; }
    if (response.group !== group) continue;
    const old = compared.get(response.id), next = after.get(response.id);
    if (!old || !next) continue;
    const field = JSON.stringify([response.id,response.person]);
    const tokens = pending.get(field) || [];
    tokens.push(token);
    pending.set(field,tokens);
    if (group === 'todos') {
      if (next.done !== response.value) continue;
      compared.set(response.id,{...old,done:next.done});
    } else {
      const key = response.person;
      if (next.attendBy?.[key] !== response.value) continue;
      compared.set(response.id,{...old,attendBy:{...old.attendBy,[key]:response.value}});
    }
    // A listener can jump straight to the last of several quick answers.
    for (const acknowledged of tokens) responses.delete(acknowledged);
    pending.delete(field);
  }
  return compared;
}

// Take the initial snapshot silently and group related edits from subsequent snapshots.
export function updateTracker(publish) {
  const snapshots = new Map(), changed = new Map(), responses = new Map();
  let timer;
  function flush() {
    const lines = [];
    for (const [group, entry] of changed) {
      const after = snapshots.get(group);
      lines.push(...changeLines(group,withoutLocalResponses(group,entry.before,after,responses),after,entry.people));
    }
    changed.clear();
    if (lines.length) publish({at:Date.now(),count:lines.length,lines:lines.slice(0,20)});
  }
  return {
    response(token, answer) {
      if (answer) responses.set(token,{...answer,until:Date.now()+120000});
      else responses.delete(token);
    },
    observe(group,rows,people) {
      if (!groups.includes(group)) return;
      const prev = snapshots.get(group);
      snapshots.set(group,index(rows));
      if (!prev) return;
      if (!changed.has(group)) changed.set(group,{before:prev,people});
      clearTimeout(timer);
      timer = setTimeout(flush,450);
    },
    reset() { clearTimeout(timer); changed.clear(); snapshots.clear(); responses.clear(); },
  };
}
