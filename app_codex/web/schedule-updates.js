import { displayDateTime } from './ui.js';

const groups = ['events','todos','routine','timetable','breaks'];
const describe = row => {
  const title = row.title || row.label || 'Schedule item';
  return row.optional && !/^optional\b/i.test(title) ? 'Optional · ' + title : title;
};
const tracked = ['title','label','kind','status','optional','start','meet','end','place','due','day','date','from','to','person','personIds','who','kid','kids','attend','attendBy','done','rsvpBy','eventId','notes','note','kit','hidden','cancelsRoutine','overrideRoutine'];
const index = rows => new Map(rows.map(row => [row.id, Object.fromEntries(tracked.filter(key=>row[key] != null).map(key=>[key,row[key]]))]));
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function when(value) { return value ? displayDateTime(value) : ''; }
function details(row,people) {
  const ids = row.personIds || row.who || row.kids || [row.person || row.kid];
  const names = (Array.isArray(ids) ? ids : [ids]).map(id=>people.find(p=>p.id===id)?.name).filter(Boolean);
  return [names.join(' & '), when(row.start?.length === 5 && row.date ? row.date + 'T' + row.start : row.start || row.from || row.date),
    row.end?.includes('T') ? 'until ' + when(row.end.slice(11,16)) : '',row.place,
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

// Keep personally identifying summaries only in the open household session.
export function updateTracker(publish) {
  const snapshots = new Map(), changed = new Map();
  let timer;
  function flush() {
    const lines = [];
    for (const [group, entry] of changed) lines.push(...changeLines(group,entry.before,snapshots.get(group),entry.people));
    changed.clear();
    if (lines.length) publish({at:Date.now(),count:lines.length,lines:lines.slice(0,20)});
  }
  return {
    observe(group,rows,people) {
      if (!groups.includes(group)) return;
      const prev = snapshots.get(group);
      snapshots.set(group,index(rows));
      if (!prev) return;
      if (!changed.has(group)) changed.set(group,{before:prev,people});
      clearTimeout(timer);
      timer = setTimeout(flush,450);
    },
    reset() { clearTimeout(timer); changed.clear(); snapshots.clear(); },
  };
}
