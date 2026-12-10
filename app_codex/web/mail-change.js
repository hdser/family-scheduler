import { cleanFields, complete } from '../shared/records.js';
import { H, btn, canEdit, displayDateTime, options, selectField, submit } from './ui.js';

const labels = {meet:'Meeting time',start:'Start',end:'End',place:'Venue',club:'Club',rsvpBy:'Reply deadline',rsvpUrl:'Reply link',status:'Status'};

export const isMailChange = row => row.collection === 'events' && ['update','cancel'].includes(row.intent);

export function changeAction(row, i) {
  return isMailChange(row)
    ? btn('Update an existing event','choose-mail-change',{id:String(i),cls:'button primary'}) : '';
}

export function changeFields(original, proposal, clubs) {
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
  return cleanFields('events',changes,true);
}

export function mailChangeView(s, m) {
  if (!m.proposal || !canEdit(s) || s.household?.id !== m.household || s.user?.uid !== m.user)
    return ['Review change', '<p>Reopen the email in its family.</p>'];
  const sorted = [...s.events].filter(event => event.title).sort((a,b) => (a.start || '').localeCompare(b.start || ''));
  const choices = sorted.map(e => [e.id, [displayDateTime(e.start), e.title].filter(Boolean).join(' · ')]);
  const original = m.original;
  const show = (key,value) => H(!value ? 'Unset' : key === 'club' ? s.clubs.find(c => c.id === value)?.name || value : displayDateTime(value));
  const changes = original ? Object.entries(changeFields(original,m.proposal,s.clubs)) : [];
  return ['Review change', '<form data-form="mail-change"><p>' + H(m.proposal.fields.title || 'Event update') + '</p>' +
    selectField('Existing event','mailChangeTarget',options([['','Choose the event'],...choices], original?.id || '')) +
    (original ? (changes.length ? '<fieldset><legend>Changes to apply</legend>' +
      changes.map(([key,value]) => '<label class="check-row"><input type="checkbox" name="apply" value="' + key +
        '" checked><span><strong>' + labels[key] + '</strong><br>' + show(key,original[key]) + ' → ' + show(key,value) + '</span></label>').join('') +
      '</fieldset>' + submit('Apply to this event') :
      '<p>No differing times, venue, club or reply details were found.</p>' + btn('Edit event details','edit',{id:original.id,value:'events'})) : '') +
    '</form>'];
}

export async function saveMailChange({s,m,store,open,notify}, form) {
  if (!m.proposal || !canEdit(s) || m.household !== s.household?.id || m.user !== s.user?.uid ||
      !m.original || form.get('mailChangeTarget') !== m.original.id) throw Error('Choose the event again.');
  const available = changeFields(m.original,m.proposal,s.clubs);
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
