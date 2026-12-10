import { addDays, agenda, persons } from '../shared/schedule.js';
import { emailDates } from '../shared/email-dates.js';
import { normalizeName } from '../shared/club-symbols.js';

const samePeople = (a,b) => [...(a || [])].sort().join('|') === [...(b || [])].sort().join('|');
const name = value => normalizeName(value || '');
const same = (a,b) => Boolean(a && b && name(a) === name(b));
const mentionsAdults = text => /\b(?:parent(?:s|al)?|volunteer\w*|foraldr\w*|funktionar\w*|volontar\w*)\b/u.test(name(text));
const isTraining = f => f.kind === 'training' || /\b(training|practice|traning)\b/u.test(name(f.title || f.label));
const eventRows = (s,d) => agenda(s,d,d).filter(r => ['events','routine'].includes(r.collection));
const imported = id => /^email-[a-f0-9]{64}$/.test(id);
function origin(row) {
  if (row.collection === 'routine') return 'weekly practice';
  return imported(row.id) ? 'email invitation' : 'family calendar event';
}

function mentionsClub(text,club) {
  const words = ' ' + name(text) + ' ';
  return [club.short,club.name].some(label => name(label).length > 1 && words.includes(' ' + name(label) + ' '));
}

// A parent can file a club-wide meeting under their own profile or the child's team.
function sameOrganizer(s,a,b) {
  if (a.club && b.club) return a.club === b.club;
  const linked = a.club || b.club;
  return (s.clubs || []).some(club => linked ? club.id === linked && mentionsClub(a.club ? b.title : a.title,club) :
    mentionsClub(a.title,club) && mentionsClub(b.title,club));
}
function clubMeetingCandidate(s,fields,row) {
  return row.collection === 'events' && row.start === fields.start && !row.allDay && sameOrganizer(s,fields,row);
}

export const pairKey = ({copy,original}) => JSON.stringify([copy.id,original?.occurrenceId]);

export function nearbyMailEvents(s,text,reference,sender) {
  const notice = text.replace(/^(?:Date|Datum|Sent|Skickat):[^\n]*$/gimu,'');
  const words = ' ' + name(notice + ' ' + (sender || '')) + ' ';
  const mentions = value => Boolean(value && name(value).length > 1 && words.includes(' ' + name(value) + ' '));
  const dates = emailDates(notice,reference,undefined,/(?:träning|kallad|tors|mån|plats|december den)/iu.test(notice),s.household.timezone).dates;
  const days = dates.filter(Boolean).slice(0,8);
  const candidates = days.length ? days.flatMap(date => eventRows(s,date)) :
    agenda(s,reference,addDays(reference,14)).filter(r => ['events','routine'].includes(r.collection));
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
    const score = Number(activity) + Number(venue) + Number(person) + Number(time);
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
  const matches = visible.filter(row => {
    if (event.matchedId) return event.matchedId === row.occurrenceId;
    if (event.sharedClubMeeting && clubMeetingCandidate(s,f,row)) return true;
    if (!known && !samePeople(row.personIds,f.personIds) && clubMeetingCandidate(s,f,row) &&
        mentionsAdults(f.title) && mentionsAdults(row.title)) return true;
    if (known) return row.collection === 'events' && row.id === known.id;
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
  if (!r) return known || event.matchedId ? null : undefined;
  const sameClub = Boolean(f.club && r.club === f.club);
  const sameSlot = sameClub && (same(r.place,f.place) || (isTraining(f) && (r.collection === 'routine' || isTraining(r))));
  const modelMatch = event.matchedId === r.occurrenceId;
  const ambiguous = modelMatch && !imported(r.id) && visible.some(other => other.occurrenceId !== r.occurrenceId &&
    !imported(other.id) && other.start === r.start && other.collection === r.collection && same(other.title,r.title) &&
    other.club === r.club && other.place === r.place && samePeople(other.personIds,r.personIds));
  const confirmedMeeting = modelMatch && event.intent === 'confirm' && event.sharedClubMeeting && clubMeetingCandidate(s,f,r);
  if (ambiguous || matches.length !== 1 || r.status !== 'confirmed' || (!samePeople(r.personIds,f.personIds) && !confirmedMeeting) ||
      (event.matchedId && event.matchedId !== r.occurrenceId) ||
      !(known || same(r.title,f.title) || sameSlot || modelMatch) ||
      r.start !== f.start || (f.club && r.club && f.club !== r.club) || (f.team && r.team && !same(f.team,r.team) && !modelMatch) ||
      (f.team && !f.club && r.club && !same(f.team,r.team) && !modelMatch) ||
      (f.end && r.end !== (r.allDay && f.end.length === 10 ? addDays(f.end,1) : f.end)) || (f.place && !same(r.place,f.place)) ||
      (f.optional === true && !r.optional) || (f.meet && (r.meet || r.start.slice(11)) !== f.meet) ||
      (f.rsvpBy && r.rsvpBy && r.rsvpBy !== f.rsvpBy)) return null;
  return r;
}

// Only propose hiding an imported copy. An existing family record or weekly occurrence is the keeper.
export function emailCopies(s, onlyId) {
  const copies = [], days = new Map();
  for (const copy of s.events || []) {
    if ((onlyId && onlyId !== copy.id) || !imported(copy.id) || !copy.start?.includes('T')) continue;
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
    for (const original of days.get(date)) {
      if (imported(original.id) || original.start !== copy.start || (copy.club && original.club && copy.club !== original.club)) continue;
      const sameProfiles = samePeople(original.personIds,participants);
      const comparableSlot = sameProfiles && participants.length > 0 &&
        (same(copy.place,original.place) || sameOrganizer(s,copy,original) || !copy.place || !original.place);
      if (comparableSlot || clubMeetingCandidate(s,copy,original)) copies.push({copy,original});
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
