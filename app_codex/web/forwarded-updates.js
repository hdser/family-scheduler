import { emailItemId, requiresMailReview } from '../shared/mail-import.js';
import { assignNoticeClubs, parseClubNotice } from '../shared/club-notice.js';
import { cleanFields, complete } from '../shared/records.js';
import { matchNoticeEvent } from './notice-matches.js';

const name = text => String(text || '').trim().normalize('NFC').toLowerCase();
const peopleKey = ids => [...(ids || [])].sort().join('|');
const isReply = title => /\b(?:rsvp|reply|respond|answer|svara|osa)\b/iu.test(title || '');

// Plan the whole notice before writing anything. A correction or an uncertain link stays in review.
export async function planForward(text, context, schedule, aiRows) {
  if (aiRows) {
    if (aiRows.some(row => row.intent === 'update' || row.intent === 'cancel')) return null;
    if (aiRows.some(row => row.intent !== 'add') && requiresMailReview(text)) return null;
  } else if (requiresMailReview(text)) return null;
  const candidates = aiRows ? assignNoticeClubs(structuredClone(aiRows),schedule.clubs,text,context.sender,context.publicTeam) : parseClubNotice(text,{...context,clubs:schedule.clubs});
  if (!candidates.length) return [];
  if (candidates.some(row => (row.warnings || row.needsReview)?.length ||
      !['events','todos'].includes(row.collection) || (row.fields.status && row.fields.status !== 'confirmed'))) return null;
  const rows = [];
  for (const candidate of candidates) {
    let fields;
    try { fields = complete(candidate.collection,cleanFields(candidate.collection,candidate.fields,true)); }
    catch { return null; }
    if (!(candidate.collection === 'events' ? fields.start : fields.due)) return null;
    rows.push({collection:candidate.collection,fields,matchedId:candidate.matchedId,id:await emailItemId({collection:candidate.collection,fields})});
  }
  const events = rows.filter(row => row.collection === 'events');
  const proposedSchedule = {...schedule,events:[...(schedule.events || [])]};
  for (const event of events) {
    const existing = matchNoticeEvent(proposedSchedule,event);
    if (existing === null) return null;
    if (existing) {
      event.id = existing.occurrenceId;
      event.exists = true;
      event.newReplyLink = Boolean(event.fields.rsvpUrl && existing.rsvpUrl !== event.fields.rsvpUrl);
    } else proposedSchedule.events.push({...event.fields,id:event.id});
  }
  for (const [i,task] of rows.entries()) {
    if (task.collection !== 'todos') continue;
    const {relatedTitle,eventIndex} = candidates[i];
    if (!relatedTitle && eventIndex == null) continue;
    const matches = events.length === 1 ? events : events.filter(e => name(e.fields.title) === name(relatedTitle));
    const parent = eventIndex != null ? rows[eventIndex] : matches.length === 1 ? matches[0] : null;
    if (parent?.collection !== 'events') return null;
    task.fields.eventId = parent.id;
    if (parent.fields.club) task.fields.club = parent.fields.club;
    if (!task.fields.personIds?.length) task.fields.personIds = parent.fields.personIds || [];
    task.id = await emailItemId(task);
  }
  for (const e of events) {
    if ((!e.fields.rsvpBy && !e.newReplyLink) || rows.some(r => r.collection === 'todos' && r.fields.eventId === e.id && r.fields.due === e.fields.rsvpBy)) continue;
    const task = {collection:'todos', fields:{title:'Reply · ' + e.fields.title,...(e.fields.rsvpBy ? {due:e.fields.rsvpBy} : {}),
      personIds:e.fields.personIds || [],eventId:e.id,...(e.fields.rsvpUrl ? {url:e.fields.rsvpUrl} : {}),...(e.fields.club ? {club:e.fields.club} : {})}};
    task.id = await emailItemId({...task,source:e.id}); rows.push(task);
  }
  const tasks = rows.filter(row => row.collection === 'todos');
  for (const task of tasks) {
    const f = task.fields;
    const similar = (schedule.todos || []).filter(t => {
      if (t.id === task.id) return true;
      const sameEvent = f.eventId && t.eventId === f.eventId;
      if (sameEvent && f.url && t.url === f.url) return true;
      if (t.due !== f.due || peopleKey(t.personIds) !== peopleKey(f.personIds)) return false;
      if (sameEvent && f.due && isReply(t.title) && isReply(f.title)) return true;
      return name(t.title) === name(f.title) && (f.due || t.eventId === f.eventId);
    });
    if (!similar.length) continue;
    if (similar.length > 1 || similar[0].due !== f.due || (f.eventId && similar[0].eventId !== f.eventId)) return null;
    task.id = similar[0].id;
    task.exists = true;
  }
  return [...events,...tasks];
}
