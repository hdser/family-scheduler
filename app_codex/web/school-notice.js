import { emailItemId } from '../shared/mail-import.js';
import { validDate } from '../shared/records.js';
import { matchNoticeEvent } from './notice-matches.js';
import { canEdit } from './ui.js';

// Keep shared notice text in the URL fragment. Opening the link only previews it.
export function schoolNoticeDraft(hash, state) {
  const p = new URLSearchParams(hash.slice(1));
  const start = p.get('start') || '', title = (p.get('title') || '').trim(), notes = p.get('notes') || '';
  if (!title || title.length > 160 || notes.length > 3000 || !validDate(start.slice(0,10)) ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/u.test(start)) return;
  const name = (p.get('student') || '').trim().toLowerCase();
  const matches = state.people.filter(p => p.kind !== 'adult' && name &&
    [p.name.toLowerCase(), p.name.toLowerCase().split(/\s/u)[0]].includes(name));
  return {name:'school-notice',household:state.household.id,user:state.user.uid,title,start,notes,
    student:matches.length === 1 ? matches[0].id : ''};
}

export async function saveSchoolNotice(store, state, draft, student) {
  const active = () => draft.household === state.household?.id && draft.user === state.user?.uid && canEdit(state);
  if (!active()) throw Error('Open the notice in a household you can edit.');
  if (!state.people.some(p => p.id === student && p.kind !== 'adult')) throw Error('Choose the student for this notice.');
  const fields = {title:draft.title,kind:'school',start:draft.start,notes:draft.notes,personIds:[student]};
  const id = await emailItemId({collection:'events',fields});
  if (!active()) throw Error('The active household changed.');
  const existing = matchNoticeEvent(state,{id,fields});
  if (existing === null || state.events.some(e => e.id === id && e.hidden))
    throw Error('A calendar entry may already cover this notice. Check the entries on this date before adding it.');
  if (existing) return existing.occurrenceId;
  await store.addEmailItem('events',id,fields);
  return id;
}
