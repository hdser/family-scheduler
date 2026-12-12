import { emailItemId, mailChangesSchedule, missingSessionDetails, requiresMailReview } from '../shared/mail-import.js';
import { assignNoticeClubs, parseClubNotice } from '../shared/club-notice.js';
import { cleanFields, complete } from '../shared/records.js';
import { matchNoticeEvent } from './notice-matches.js';
import { isReplyTask } from '../shared/task-status.js';
import { schoolAudience } from '../shared/school-audience.js';
import { emailDates } from '../shared/email-dates.js';

const name = text => String(text || '').trim().normalize('NFC').toLowerCase();
const peopleKey = ids => [...(ids || [])].sort().join('|');

// Plan the whole notice before writing anything. A correction or an uncertain link stays in review.
export async function planForward(text, context, schedule, aiRows) {
  if (aiRows) {
    if (aiRows.some(row => row.intent === 'update' || row.intent === 'cancel')) return null;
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
    rows.push({collection:candidate.collection,fields,matchedId:candidate.matchedId,intent:candidate.intent,sharedClubMeeting:candidate.sharedClubMeeting === true,id:await emailItemId({collection:candidate.collection,fields})});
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
    } else {
      const evidence = events.length === 1 ? text : candidates[rows.indexOf(event)].source || '';
      if (missingSessionDetails(event.fields,evidence)) return null;
      proposedSchedule.events.push({...event.fields,id:event.id});
    }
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
      if (sameEvent && f.due && isReplyTask(t.title) && isReplyTask(f.title)) return true;
      return name(t.title) === name(f.title) && (f.due || t.eventId === f.eventId);
    });
    if (!similar.length) continue;
    if (similar.length > 1 || similar[0].due !== f.due || (f.eventId && similar[0].eventId !== f.eventId)) return null;
    task.id = similar[0].id;
    task.exists = true;
  }
  return [...events,...tasks];
}

// Keep a mixed school bulletin available for review while saving independently
// dated announcements. Preserve links and let a possible correction take precedence.
export function schoolAnnouncements(text, context, schedule) {
  if (!schoolAudience(text,context.people,schedule.clubs)?.personIds.length) return [];
  // Keep an unrelated reply footer or an everyday classroom custom from
  // holding a dated announcement. An actual change to an activity needs review.
  const cautions = text.split(/\n+|(?<=[.!?])\s+/u).filter(sentence => {
    if (/(?:e-?mail address|e-postadress)/iu.test(sentence) &&
        /(?:instead|i\s?stället)\s*[:.)]?\s*(?:[\w.%+-]+@[\w.-]+)?\s*[.)]?$/iu.test(sentence)) return false;
    return mailChangesSchedule(sentence) || /\b(?:not happening|no celebration|inget firande|inte fira|firar inte)\b/iu.test(sentence);
  });
  return parseClubNotice(text,{...context,clubs:schedule.clubs}).filter(row =>
    row.fields.kind === 'school' && row.fields.start?.includes('T') && !row.needsReview.length &&
    !requiresMailReview(row.source) && /\b(?:celebrat(?:e|ion)|firar|firande|luciafirande)\b/iu.test(row.source) &&
    cautions.every(sentence => {
      const {dates} = emailDates(sentence,context.today,undefined,true,context.timezone);
      return dates.length > 0 && dates.every(date => date && date !== row.fields.start.slice(0,10));
    }))
    .map(row => ({...row,intent:'add'}));
}

function sameSchoolSlot(a,b) {
  if (!sameSchoolStart(a,b)) return false;
  // An ordinary school-day start at the same time does not account for a special occasion.
  return sameOccasion(a.fields.title,b.fields.title);
}

function sameOccasion(first,second) {
  const aTitle = name(first), bTitle = name(second);
  if (aTitle === bTitle) return true;
  return [/lucia/iu,/\b(?:assembly|samling)\b/iu,/\b(?:concert|konsert)\b/iu,/\b(?:celebration|ceremony|firande)\b/iu]
    .some(occasion => occasion.test(aTitle) && occasion.test(bTitle));
}

function sameSchoolStart(a,b) {
  return b.collection === 'events' && b.fields.kind === 'school' && b.fields.start === a.fields.start &&
    peopleKey(b.fields.personIds) === peopleKey(a.fields.personIds);
}

function ordinarySchoolStart(row) {
  return row.fields.kind === 'school' && (!row.intent || row.intent === 'add') && !row.matchedId &&
    /^(?:school(?: day| hours)?(?: starts?)?|skolan?|skoldag(?:en)?|skolstart)$/iu.test(row.fields.title || '');
}

export function conflictsWithSchoolAnnouncement(source,row) {
  if (row.collection !== 'events' || ordinarySchoolStart(row) || sameSchoolSlot(source,row)) return false;
  const a = source.fields, b = row.fields;
  const sameDate = b.start?.slice(0,10) === a.start.slice(0,10);
  if (sameOccasion(a.title,b.title) && (sameDate || peopleKey(a.personIds) === peopleKey(b.personIds))) return true;
  return b.start === a.start && (!b.personIds?.length || b.personIds.some(id => a.personIds.includes(id)));
}

export function missingSchoolAnnouncements(evidence, candidates) {
  return evidence.filter(item => !candidates.some(row => sameSchoolSlot(item,row)));
}

async function planSchoolBulletin(text, context, schedule, candidates) {
  const rows = [];
  candidates ??= schoolAnnouncements(text,context,schedule);
  const changes = candidates.filter(row => ['update','cancel'].includes(row.intent));
  for (const [index, item] of candidates.entries()) {
    const fields = item.fields;
    if (item.collection !== 'events' || fields.kind !== 'school' || !fields.personIds?.length ||
        !fields.start || !['add','confirm'].includes(item.intent || 'add') || item.warnings?.length) continue;
    if (candidates.some(other => other.eventIndex === index || (other !== item &&
        ((item.matchedId && item.matchedId === other.matchedId) ||
        (other.collection === 'events' && other.fields.start?.slice(0,10) === fields.start.slice(0,10) &&
          other.fields.start !== fields.start && name(other.fields.title) === name(fields.title) &&
          peopleKey(other.fields.personIds) === peopleKey(fields.personIds)))))) continue;
    if (changes.some(change => {
      const target = schedule.events?.find(event => event.id === change.matchedId);
      const affected = target?.personIds || change.fields.personIds;
      if (affected?.length && affected.every(id => !fields.personIds.includes(id))) return false;
      const dates = [target?.start,change.fields.start].filter(Boolean).map(start => start.slice(0,10));
      const lesson = target?.title || change.fields.title || '';
      if (change.intent === 'cancel' && dates.includes(fields.start.slice(0,10)) &&
          /^(?:PE(?:\s*\(IDH\))?|physical education|idrott(?: och hälsa)?)$/iu.test(lesson) &&
          /(?:^|[.!?]\s+)No PE\.(?:\s|$)/u.test(fields.notes || '') &&
          name(fields.title) !== name(lesson)) return false;
      // An unmatched move may have started on this date, even if its proposed date differs.
      if (change.intent === 'update' && !target) return true;
      return !dates.length || dates.includes(fields.start.slice(0,10));
    })) continue;
    const planned = await planForward(text,context,schedule,[item]);
    if (planned?.length) rows.push(...planned.filter(row => !rows.some(saved => saved.id === row.id)));
  }
  return rows;
}

export async function planGmailRows(text, context, schedule, proposed, evidence) {
  let recovered = false;
  if (proposed) {
    evidence ??= schoolAnnouncements(text,context,schedule);
    proposed = proposed.map(item => {
      if (ordinarySchoolStart(item) && evidence.some(source => sameSchoolStart(source,item)))
        return {...item,warnings:[...(item.warnings || []),'Check this change to regular school hours.']};
      const facts = evidence.find(source => sameSchoolSlot(source,item))?.fields.notes;
      if (!facts || !['add','confirm'].includes(item.intent || 'add')) return item;
      const notes = item.fields.notes || '';
      const extra = facts.split(/(?<=\.)\s+/u).filter(fact => !notes.includes(fact));
      return {...item,fields:{...item.fields,notes:[notes,...extra].filter(Boolean).join(' ')}};
    });
    const missing = missingSchoolAnnouncements(evidence,proposed);
    if (missing.length) {
      // A successful model reading can omit one announcement from a newsletter.
      // Use the independently dated, class-addressed text only when the two
      // readings do not disagree about that occasion. Keep task indices intact.
      if (missing.some(source => proposed.some(row => conflictsWithSchoolAnnouncement(source,row))))
        return {reason:'details'};
      proposed = [...proposed,...missing];
      recovered = true;
    }
  }
  const rows = await planForward(text,context,schedule,proposed);
  if (rows) {
    if (recovered) return {rows,reason:'otherDetails'};
    return {rows};
  }
  const change = proposed ? proposed.some(row => ['cancel','update'].includes(row.intent)) : mailChangesSchedule(text);
  const reason = change ? 'change' : 'details';
  const partial = !proposed || proposed.length > 1 ? await planSchoolBulletin(text,context,schedule,proposed) : [];
  return partial.length ? {rows:partial,reason:'otherDetails'} : {reason};
}
