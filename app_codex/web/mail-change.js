import { cleanFields, complete } from '../shared/records.js';
import { persons } from '../shared/schedule.js';
import { normalizeName } from '../shared/club-symbols.js';
import { H, btn, canEdit, displayDateTime, field, options, personName, selectField, submit } from './ui.js';

const labels = {meet:'Meeting time',start:'Start',end:'End',dailyHours:'Hours across these dates',place:'Venue',club:'Club',registrationOpens:'Registration opens',rsvpBy:'Reply deadline',rsvpUrl:'Reply link',status:'Status'};

export const isMailChange = row => row.collection === 'events' && ['update','cancel'].includes(row.intent);

export function changeAction(row, i) {
  return isMailChange(row)
    ? btn('Update an existing event','choose-mail-change',{id:String(i),cls:'button primary'}) : '';
}

export function changeTarget(s, proposal) {
  const events = s.events.filter(e => !e.hidden && e.title);
  const title = normalizeName(proposal.fields.title);
  const exact = events.filter(e => normalizeName(e.title) === title);
  if (exact.length > 1) {
    const dated = exact.filter(e => proposal.previousDate && e.start?.slice(0,10) === proposal.previousDate);
    return dated.length === 1 ? dated[0] : undefined;
  }
  const matched = events.find(e => e.id === proposal.matchedId);
  if (matched && (!exact.length || exact.includes(matched))) return matched;
  if (exact.length === 1) return exact[0];
}

export function changeSheet(s, review, row) {
  const original = changeTarget(s,row);
  return {name:'mail-change',proposal:row,original:original && structuredClone(original),
    household:review.household,user:review.user,forwardedId:review.forwardedId,onlyRow:review.rows.length === 1};
}

export function changeFields(original, proposal, clubs, people = []) {
  const values = proposal.intent === 'cancel' || proposal.fields.status === 'cancelled'
    ? {status:'cancelled'} : proposal.fields;
  const changes = {};
  for (const key of Object.keys(labels)) {
    const value = values[key];
    if (!value || original[key] === value ||
        (key === 'status' && value !== 'cancelled') ||
        (key === 'club' && !clubs.some(club => club.id === value))) continue;
    changes[key] = value;
  }
  if (changes.registrationOpens && original.rsvpBy === changes.registrationOpens && !values.rsvpBy) changes.rsvpBy = null;
  const ids = values.personIds;
  if (Array.isArray(ids) && proposal.changeParticipants && !proposal.unresolvedPerson &&
      ids.every(id => people.some(p => p.id === id)) &&
      JSON.stringify([...ids].sort()) !== JSON.stringify([...persons(original)].sort())) changes.personIds = ids;
  return cleanFields('events',changes,true);
}

export function mailChangeOptions(s,m) {
  const title = normalizeName(m.proposal.fields.title);
  const titleWords = title.split(' ').filter(w=>w.length > 2);
  const query = normalizeName(m.search).split(' ').filter(Boolean);
  const choices = [];
  for (const e of s.events) {
    if (!e.title || e.hidden) continue;
    const label = [e.title,displayDateTime(e.start),persons(e).map(id=>personName(s,id)).join(' & ') || 'Everyone'].join(' · ');
    const name = normalizeName(e.title);
    const haystack = normalizeName(label+' '+(e.start || '').slice(0,10));
    const selected = e.id === m.original?.id;
    const score = (name === title ? 100 : 0) + titleWords.filter(w=>name.split(' ').includes(w)).length;
    if (selected || (query.length ? query.every(w=>haystack.includes(w)) : score || s.events.length <= 8))
      choices.push({id:e.id,label,score,selected});
  }
  choices.sort((a,b)=>Number(b.selected)-Number(a.selected) || b.score-a.score || a.label.localeCompare(b.label));
  return options([['',query.length && !choices.length ? 'No matching events' : 'Choose the event'],...choices.slice(0,8).map(e=>[e.id,e.label])],m.original?.id || '');
}

export function mailChangeView(s, m) {
  if (!m.proposal || !canEdit(s) || s.household?.id !== m.household || s.user?.uid !== m.user)
    return ['Review change', '<p>Reopen the email in its family.</p>'];
  const names = ids => ids.length ? ids.map(id => personName(s,id)).join(' & ') : 'Everyone';
  const original = m.original;
  const show = (key,value) => H(key === 'personIds' ? names(value) : key === 'dailyHours' ? (value ? 'Same hours each day' : 'Continuous') : !value ? 'Unset' : key === 'club' ? s.clubs.find(c => c.id === value)?.name || value : displayDateTime(value));
  const changes = original ? Object.entries(changeFields(original,m.proposal,s.clubs,s.people)) : [];
  return ['Review change', '<form data-form="mail-change"><p>' + H(m.proposal.fields.title || 'Event update') + '</p>' +
    (s.events.length > 8 ? field('Find an event','mailChangeSearch',{type:'search',value:m.search || '',attrs:'placeholder="Name, person or date"'}) : '') +
    selectField('Existing event','mailChangeTarget',mailChangeOptions(s,m)) +
    (original ? (changes.length ? '<fieldset><legend>Changes to apply</legend>' +
      changes.map(([key,value]) => '<label class="check-row"><input type="checkbox" name="apply" value="' + key +
        '" checked><span><strong>' + (key === 'personIds' ? 'Who' : labels[key]) + '</strong><br>' + show(key,key === 'personIds' ? persons(original) : original[key]) + ' → ' + show(key,value) + '</span></label>').join('') +
      '</fieldset>' + submit('Apply to this event') :
      '<p>No changes to apply.</p>' + btn('Change people','event-people',{id:original.id}) + btn('Edit event details','edit',{id:original.id,value:'events'})) : '') +
    '</form>'];
}

export async function saveMailChange({s,m,store,open,notify}, form) {
  if (!m.proposal || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid ||
      !m.original || form.get('mailChangeTarget') !== m.original.id) throw Error('Choose the event again.');
  const available = changeFields(m.original,m.proposal,s.clubs,s.people);
  const fields = Object.fromEntries(form.getAll('apply').filter(key => Object.hasOwn(available,key)).map(key => [key,available[key]]));
  if (!Object.keys(fields).length) throw Error('Choose a change to apply.');
  if (fields.status === 'cancelled') fields.statusByHand = true;
  complete('events',{...m.original,...fields});
  const base = Object.fromEntries(Object.keys(fields).map(k => [k,m.original[k] ?? null]));
  const id = m.original.id;
  const date = (fields.start || m.original.start).slice(0,10);
  if (m.forwardedId) await store.patchFromMail(m.forwardedId,id,fields,base,m.onlyRow);
  else await store.patch('events',id,fields,base);
  if (s.household?.id !== m.household || s.user?.uid !== m.user) return;
  m.proposal.saved = true;
  m.proposal.selected = false;
  notify('Event updated.');
  open({name:'event',id,value:date},true);
}
