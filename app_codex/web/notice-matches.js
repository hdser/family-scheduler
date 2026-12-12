import { addDays, agenda, isSchoolNotice, persons } from '../shared/schedule.js';
import { emailDates } from '../shared/email-dates.js';
import { groupMeetingNotices, mentionsAdults, preferredKeeper, sameOrganizer } from '../shared/meeting-notices.js';
import { normalizeName } from '../shared/club-symbols.js';
import { schoolAudience } from '../shared/school-audience.js';

const samePeople = (a,b) => [...(a || [])].sort().join('|') === [...(b || [])].sort().join('|');
const name = value => normalizeName(value || '');
export function eventsNamedInDescription(s,text) {
  const words = ' ' + name(text) + ' ';
  return (s.events || []).filter(e => !e.hidden && name(e.title).length >= 3 && words.includes(' ' + name(e.title) + ' '))
    .sort((a,b) => b.title.length - a.title.length).slice(0,16).map(e => ({
      id:e.id,source:'family calendar event',title:e.title,start:e.start,end:e.end,dailyHours:e.dailyHours,place:e.place,
      club:s.clubs?.find(c => c.id === e.club)?.name,personIds:persons(e)
    }));
}
const same = (a,b) => Boolean(a && b && name(a) === name(b));
const isTraining = f => f.kind === 'training' || /\b(training|practice|traning)\b/u.test(name(f.title || f.label));
const mailCandidate = row => ['events','routine'].includes(row.collection) || isSchoolNotice(row);
const eventRows = (s,d) => agenda(s,d,d,'all',{groupMeetings:false}).filter(mailCandidate);
const imported = id => /^email-[a-f0-9]{64}$/.test(id);
const mailEntry = row => imported(row.id) || row.source === 'email' || row.source === 'forward' || /^fw-[a-f0-9]{12,}$/i.test(row.id);
// Old board imports kept their record IDs even when they lost the source field.
const boardNoticeId = row => /^ev-\d{8}-[\w-]+$/u.test(row.id);
function origin(row) {
  if (row.collection === 'routine') return 'weekly practice';
  if (row.collection === 'timetable') return 'dated school notice';
  return mailEntry(row) ? 'email invitation' : 'family calendar event';
}

function clubMeetingCandidate(s,fields,row) {
  return row.collection === 'events' && row.start === fields.start && !row.allDay && sameOrganizer(s,fields,row);
}

export function mayShareMeeting(s, {copy, original}) {
  return clubMeetingCandidate(s, copy, original) && (mentionsAdults(copy.title) || mentionsAdults(original.title));
}

export { pairKey } from '../shared/meeting-notices.js';

export function schoolTimetableForNotice(s,text,reference,audience) {
  if (!audience?.personIds.length) return [];
  const notice = text.replace(/^(?:Date|Datum|Sent|Skickat):[^\n]*$/gimu,'');
  const dates = emailDates(notice,reference,undefined,true,s.household.timezone).dates.filter(Boolean);
  return [...new Set(dates)].slice(0,8).flatMap(date => agenda(s,date,date)
    .filter(r => r.collection === 'timetable' && r.kind === 'school' && r.eligible &&
      r.personIds.some(id => audience.personIds.includes(id)))
    .map(r => ({title:r.title,start:r.start,end:r.estimatedEnd ? undefined : r.end,
      personIds:r.personIds.filter(id => audience.personIds.includes(id))}))).slice(0,48);
}

export function nearbyMailEvents(s,text,reference,sender) {
  const notice = text.replace(/^(?:Date|Datum|Sent|Skickat):[^\n]*$/gimu,'');
  const words = ' ' + name(notice + ' ' + (sender || '')) + ' ';
  const audience = schoolAudience(text,s.people,s.clubs);
  const mentions = value => Boolean(value && name(value).length > 1 && words.includes(' ' + name(value) + ' '));
  const dates = emailDates(notice,reference,undefined,/(?:träning|kallad|tors|mån|plats|december den)/iu.test(notice),s.household.timezone).dates;
  const days = dates.filter(Boolean).slice(0,8);
  const candidates = days.length ? days.flatMap(date => eventRows(s,date)) :
    agenda(s,reference,addDays(reference,14),'all',{groupMeetings:false}).filter(mailCandidate);
  const matches = new Map();
  for (const event of candidates) {
    const club = (s.clubs || []).find(c => c.id === event.club);
    const titleWords = name(event.title).split(' ');
    const clubWords = name(club?.name).split(' ');
    // Club abbreviations often occur inside a translated or hyphenated subject.
    const activity = [event.title,club?.short,club?.name].some(mentions) ||
      clubWords.some(word => word.length >= 3 && titleWords.includes(word) && mentions(word));
    const venue = mentions(event.place);
    const person = (s.people || []).some(p => event.personIds.includes(p.id) && mentions(p.name.split(' ')[0]));
    const time = event.start.includes('T') && mentions(event.start.slice(11));
    const school = days.length && isSchoolNotice(event) && event.personIds.some(id => audience?.personIds.includes(id));
    const score = Number(activity) + Number(venue) + Number(person) + Number(time) + Number(Boolean(school));
    if (!score || (!days.length && !(activity || venue))) continue;
    matches.set(event.occurrenceId,{score,item:{id:event.occurrenceId,source:origin(event),title:event.title,start:event.start,end:event.estimatedEnd ? undefined : event.end,
      meet:event.meet,place:event.place,club:club?.name,personIds:event.personIds,optional:event.optional,status:event.status}});
  }
  return [...matches.values()].sort((a,b) => b.score - a.score).slice(0,16).map(entry => entry.item);
}

// A unique time slot can match across languages. Conflicting evidence stays in review.
export function matchNoticeEvent(s,event) {
  const f = event.fields, date = f.start?.slice(0,10);
  if (!date) return;
  const visible = eventRows(s,date);
  const known = s.events?.find(e => e.id === event.id && !e.hidden);
  // The same calendar evidence is available when Gmail has no model or
  // occurrence ID. A changed time, place, or deadline still goes to review.
  let existingBriefing;
  if (!known && !event.matchedId && (!event.intent || event.intent === 'confirm') && mentionsAdults(f.title)) {
    const probe = {...f,id:event.id,occurrenceId:event.id,collection:'events',status:f.status || 'confirmed',
      allDay:!f.start.includes('T'),eligible:true,estimatedEnd:!f.end};
    const group = groupMeetingNotices(s,[...visible,probe]).find(row => row.meetingNotices?.includes(probe));
    existingBriefing = group?.meetingNotices.find(row => row !== probe);
  }
  const matches = visible.filter(row => {
    if (event.matchedId) return event.matchedId === row.occurrenceId;
    if (known) return row.collection === 'events' && row.id === known.id;
    if (row.collection === 'timetable') return same(row.title,f.title) && samePeople(row.personIds,f.personIds);
    if (existingBriefing) return row === existingBriefing;
    if (event.sharedClubMeeting && clubMeetingCandidate(s,f,row)) return true;
    if (!known && !samePeople(row.personIds,f.personIds) && clubMeetingCandidate(s,f,row) &&
        mentionsAdults(f.title) && mentionsAdults(row.title)) return true;
    if (row.club && f.club && row.club !== f.club) return false;
    if (!samePeople(row.personIds,f.personIds)) return (!row.personIds.length || !f.personIds?.length ||
      row.personIds.some(p => f.personIds.includes(p))) &&
      row.start === f.start && (same(row.place,f.place) || same(row.title,f.title) || (f.club && row.club === f.club));
    if (same(row.title,f.title)) return true;
    if (!f.personIds?.length || row.allDay) return false;
    if (row.start === f.start)
      return !row.place || !f.place || same(row.place,f.place) || (f.club && row.club === f.club);
    return f.club && row.club === f.club && same(row.place,f.place) &&
      row.practical <= f.start && f.start < row.end;
  });
  const [r] = matches;
  if (!r) {
    if (known || event.matchedId) return null;
    // A translated or abbreviated date-only notice can miss both the stored title and start time.
    // These clues can hold a possible duplicate for review, but cannot confirm the match.
    const possibleCopy = visible.some(other => {
      if (other.allDay === (f.start.length === 10) || (f.club && other.club && f.club !== other.club)) return false;
      const people = persons(f);
      if (people.length && other.personIds.length && !people.some(id => other.personIds.includes(id))) return false;
      if (same(f.title,other.title)) return true;
      const similarActivity = (isTraining(f) && isTraining(other)) ||
        (f.kind && f.kind !== 'other' && f.kind === other.kind);
      return similarActivity && (sameOrganizer(s,f,other) || same(f.place,other.place) || same(f.team,other.team));
    });
    return possibleCopy ? null : undefined;
  }
  const series = r.dailyHours ? s.events.find(e => e.id === r.id) : null;
  if (f.dailyHours && (!series || series.start !== f.start || series.end !== f.end)) return null;
  const sameClub = Boolean(f.club && r.club === f.club);
  const sameSlot = sameClub && (same(r.place,f.place) || (isTraining(f) && (r.collection === 'routine' || isTraining(r))));
  const modelMatch = event.matchedId === r.occurrenceId;
  const ambiguous = modelMatch && !imported(r.id) && visible.some(other => other.occurrenceId !== r.occurrenceId &&
    !imported(other.id) && other.start === r.start && other.collection === r.collection && same(other.title,r.title) &&
    other.club === r.club && other.place === r.place && samePeople(other.personIds,r.personIds));
  const confirmedMeeting = r === existingBriefing || (modelMatch && event.intent === 'confirm' && event.sharedClubMeeting && clubMeetingCandidate(s,f,r));
  if (ambiguous || matches.length !== 1 || r.status !== 'confirmed' || (!samePeople(r.personIds,f.personIds) && !confirmedMeeting) ||
      (event.matchedId && event.matchedId !== r.occurrenceId) ||
      !(known || same(r.title,f.title) || sameSlot || modelMatch || confirmedMeeting) ||
      r.start !== f.start || (f.club && r.club && f.club !== r.club) || (f.team && r.team && !same(f.team,r.team) && !modelMatch) ||
      (f.team && !f.club && r.club && !same(f.team,r.team) && !modelMatch) ||
      (f.end && !f.dailyHours && r.end !== (r.allDay && f.end.length === 10 ? addDays(f.end,1) : f.end)) || (f.place && !same(r.place,f.place)) ||
      (f.optional === true && !r.optional) || (f.meet && (r.meet || r.start.slice(11)) !== f.meet) ||
      (f.rsvpBy && r.rsvpBy && r.rsvpBy !== f.rsvpBy)) return null;
  return r;
}

// Only propose hiding an imported copy. An existing family record or weekly occurrence is the keeper.
export function emailCopies(s, onlyId, dayFilter, includeUnattributed = false) {
  const copies = [], days = new Map();
  for (const copy of s.events || []) {
    if ((onlyId && onlyId !== copy.id) || (dayFilter && copy.start?.slice(0,10) !== dayFilter) || !copy.start?.includes('T')) continue;
    const unattributed = !mailEntry(copy);
    if (unattributed && !copy.mailDuplicateOf && !mentionsAdults(copy.title)) continue;
    const date = copy.start.slice(0,10);
    if (!days.has(date)) days.set(date,eventRows(s,date));
    if (copy.hidden && copy.mailDuplicateOf) {
      const keeper = s.events.find(e => e.id === copy.mailDuplicateOf && !e.hidden);
      const day = keeper?.start?.slice(0,10) || date;
      if (!days.has(day)) days.set(day,eventRows(s,day));
      copies.push({copy,original:days.get(day).find(r => r.occurrenceId === copy.mailDuplicateOf)});
      continue;
    }
    const participants = persons(copy);
    const candidates = days.get(date).filter(original => {
      if (original.id === copy.id || original.start !== copy.start || (copy.club && original.club && copy.club !== original.club)) return false;
      if (unattributed) return (includeUnattributed || boardNoticeId(copy) || boardNoticeId(original)) && !mailEntry(original) && !copy.attend &&
        !Object.keys(copy.attendBy || {}).length && !copy.statusByHand && !copy.games?.length &&
        clubMeetingCandidate(s,copy,original) && mentionsAdults(original.title) && preferredKeeper(original,copy);
      const sameProfiles = samePeople(original.personIds,participants);
      if (original.collection === 'timetable') return sameProfiles && same(copy.title,original.title);
      const comparableSlot = sameProfiles && participants.length > 0 &&
        (same(copy.place,original.place) || sameOrganizer(s,copy,original) || !copy.place || !original.place);
      return comparableSlot || clubMeetingCandidate(s,copy,original);
    });
    for (const original of candidates) {
      const emailPeer = original.collection === 'events' && mailEntry(original);
      if (emailPeer && !preferredKeeper(original,copy)) continue;
      copies.push({copy,original,unattributed,emailPeer});
    }
  }
  return copies;
}

// Profile roles help distinguish a shared parent meeting from two simultaneous practices.
export function invitationPair(s,{copy,original}) {
  const describe = row => {
    const club = (s.clubs || []).find(c => c.id === row.club);
    return {source:origin(row),title:row.title,start:row.start,end:row.estimatedEnd ? undefined : row.end,
      venue:row.place,club:club?.short || club?.name,sport:club?.sport,team:row.team,kind:row.kind,
      meeting:row.meet,optional:row.optional,status:row.status || 'confirmed'};
  };
  const pair = {invitation:describe(copy),scheduled:describe(original)};
  for (const [summary,record] of [[pair.invitation,copy],[pair.scheduled,original]]) {
    if (record.short && record.short !== record.title) summary.shortTitle = record.short;
  }
  if (!samePeople(persons(copy),original.personIds)) {
    const roles = ids => ids.length ? ids.map(id => {
      const kind = s.people?.find(p => p.id === id)?.kind;
      if (['adult','caregiver'].includes(kind)) return 'adult';
      if (['child','kid'].includes(kind)) return 'child';
      return 'unspecified';
    }) : ['whole household'];
    pair.differentProfiles = true;
    pair.invitation.profileRoles = roles(persons(copy));
    pair.scheduled.profileRoles = roles(original.personIds);
  }
  return pair;
}
