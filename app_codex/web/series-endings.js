import { readSeriesEndings } from '../shared/ai-extract.js';
import { endingCandidates, finalSession } from '../shared/series-endings.js';
import { addDays, dayKey } from '../shared/schedule.js';
import { H, canEdit, dateLabel, displayTime, field, submit } from './ui.js';
import { weekdays } from './weekly-event.js';

export async function reviewSeriesEndings(s,text,reader,request) {
  const today = dayKey(s.now || new Date(),s.household.timezone), household = s.household.id, user = s.user?.uid;
  const candidates = endingCandidates(s,text,today).filter(r => !(r.from && r.cutoff && r.from > r.cutoff) &&
    !(r.to && r.to < addDays(r.cutoff || today,-7)));
  const relevant = candidates.filter(r=>r.relevant);
  const known = id => relevant.some(r=>r.people.includes(id));
  // A sibling's matching label can be in another language. Include that sibling's
  // weekly activities in the reader context when the local text match misses them.
  const named = new Set(text.toLocaleLowerCase().match(/[\p{L}\d]+/gu) || []);
  const namedIds = s.people.filter(p=>named.has(p.name.split(/\s+/)[0].toLocaleLowerCase())).map(p=>p.id);
  const pool = reader.mode === 'personal' ? candidates.filter(r=>r.relevant || r.people.some(id=>namedIds.includes(id) && !known(id))) : relevant;
  if (pool.length > 60) throw Error('Include the person and activity in your description to narrow the weekly schedules.');
  const proposals = reader.mode === 'personal' && pool.length ? await readSeriesEndings(reader,text,today,pool,request) : [];
  const rows = pool.flatMap((r,i) => {
    const proposal = proposals.find(p=>p.series === i+1);
    if (!r.relevant && !proposal) return [];
    const through = r.cutoff || proposal?.through || '';
    const last = finalSession(r,through);
    const date = r.explicitLastDay && last !== through ? '' : last;
    const already = Boolean(through && r.to && r.to <= through);
    const siblings = relevant.filter(other=>other.people.some(id=>r.people.includes(id)));
    const certain = reader.mode === 'personal' ? proposal?.certain && (!r.cutoff || !proposal.through ||
      finalSession(r,r.cutoff) === finalSession(r,proposal.through)) : siblings.length <= 1;
    return [{original:r,date,already,selected:Boolean(date && certain && !already)}];
  });
  const missing = s.people.filter(p=>named.has(p.name.split(/\s+/)[0].toLocaleLowerCase()) &&
    !rows.some(row=>row.original.people.includes(p.id))).map(p=>p.name);
  return {name:'series-endings',household,user,rows,missing,deviceMatch:reader.mode === 'hosted'};
}

export function seriesEndingsView(s,m) {
  const cards = m.rows.map(({original:r,date,already,selected},i)=>{
    const description = [weekdays[r.day-1],displayTime(r.start),r.club].filter(Boolean).join(' · ');
    const title = [r.names.join(' & ') || 'Everyone',r.label].join(' · ');
    if (already) return '<section class="email-item"><strong>'+H(title)+'</strong><p>'+H(description)+'</p><p>Already ends by '+H(dateLabel(r.to))+'.</p></section>';
    return '<section class="email-item"><label class="check-row"><input type="checkbox" name="series" value="'+i+'"'+
      (selected?' checked':'')+'><span><strong>'+H(title)+'</strong><small>'+H(description)+'</small></span></label>'+
      field('Last session','last-'+i,{type:'date',value:date})+'</section>';
  }).join('');
  const missing = m.missing.map(name=>'<p>No matching weekly activity found for '+H(name)+'.</p>').join('');
  return ['End weekly activities','<form data-form="series-endings">'+
    (cards ? '<p>Keep the selected last sessions and stop their weekly repeats afterward.</p>' : '<p>No matching weekly activities found. Include the activity name from the calendar.</p>')+
    (m.deviceMatch ? '<p class="hint">Matched on this device.</p>' : '')+cards+missing+(m.rows.some(r=>!r.already)? submit('Save last sessions'):'')+'</form>'];
}

export async function saveSeriesEndings({s,m,store,close,notify},form) {
  const active = () => canEdit(s) && s.household?.id === m.household && s.user?.uid === m.user;
  if (!active()) throw Error('Open the weekly activities in the correct household.');
  const edits = form.getAll('series').map(value=>{
    const row = m.rows[value], to = form.get('last-'+value);
    if (!row || row.already || !to || finalSession(row.original,to) !== to || (row.original.to && to > row.original.to))
      throw Error('Choose a last session on its usual weekday within the existing series.');
    return {original:row.original,to};
  });
  if (!edits.length) throw Error('Select the weekly activities to change.');
  await store.endWeeklySeries(edits);
  if (active()) { close(); notify(edits.length === 1 ? 'Weekly activity updated.' : edits.length+' weekly activities updated.'); }
}
