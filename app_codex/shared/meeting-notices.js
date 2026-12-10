import { normalizeName } from './club-symbols.js';

const name = normalizeName;
const same = (a,b) => Boolean(a && b && name(a) === name(b));
export const mentionsAdults = text => /\b(?:parent(?:s|al)?|volunteer\w*|foraldr\w*|funktionar\w*|volontar\w*)\b/u.test(name(text));
export const pairKey = ({copy,original}) => JSON.stringify([copy.id,original?.occurrenceId]);

function mentionsClub(text,club) {
  const words = ' ' + name(text) + ' ';
  return [club.short,club.name].some(label => name(label).length > 1 && words.includes(' ' + name(label) + ' '));
}

// A parent can file a club-wide meeting under their own profile or the child's team.
export function sameOrganizer(s,a,b) {
  if (a.club && b.club) return a.club === b.club;
  const linked = a.club || b.club;
  return (s.clubs || []).some(club => linked ? club.id === linked && mentionsClub(a.club ? b.title : a.title,club) :
    mentionsClub(a.title,club) && mentionsClub(b.title,club));
}
export function preferredKeeper(a, b) {
  // Keep the family's response, then the more complete schedule. IDs break ties consistently.
  const rank = r => [r.attend || Object.keys(r.attendBy || {}).length || r.games?.length ? 1 : 0,
    r.optional ? 1 : 0, r.end && !r.estimatedEnd ? 1 : 0, r.rsvpUrl ? 1 : 0, r.place ? 1 : 0].join('');
  return rank(a) > rank(b) || (rank(a) === rank(b) && a.id < b.id);
}

// A club can address one briefing to a parent and file the translated programme
// under their child. Group the notices for display without changing either record.
export function groupMeetingNotices(s, rows) {
  const slots = new Map(), partners = new Map();
  for (const row of rows) {
    if (row.collection !== 'events' || row.allDay || row.hidden || row.mailDuplicateOf ||
        row.status !== 'confirmed' || !mentionsAdults(row.title)) continue;
    const title = name(row.title);
    if (!/\b(?:utbildningsmot\w*|foraldramot\w*|training meeting|volunteer training|parent briefing|volunteer briefing)\b/u.test(title)) continue;
    if (!slots.has(row.start)) slots.set(row.start, []);
    slots.get(row.start).push(row);
  }
  for (const group of slots.values()) {
    for (const row of group) {
      const peers = group.filter(peer => peer !== row && sameOrganizer(s,row,peer) &&
        !(row.team && peer.team && !same(row.team,peer.team)) &&
        compatiblePlace(row.place,peer.place) &&
        !(row.rsvpUrl && peer.rsvpUrl && row.rsvpUrl !== peer.rsvpUrl) &&
        (same(row.title,peer.title) || (differentBriefingLanguages(row,peer) && sharedBriefingTopic(s,row,peer))) &&
        !conflictingAudience(row,peer));
      if (peers.length === 1) partners.set(row,peers[0]);
    }
  }
  return rows.flatMap(row => {
    const peer = partners.get(row);
    if (!peer || partners.get(peer) !== row) return [row];
    // Keep an actionable record as the entry point when only one notice is optional.
    if (row.eligible !== peer.eligible ? !row.eligible : !preferredKeeper(row,peer)) return [];
    return [{...row, meetingNotices:[row,peer], differentEnds:!row.estimatedEnd && !peer.estimatedEnd && row.end !== peer.end}];
  });
}
function conflictingAudience(a,b) {
  // A named squad or age group identifies a separate audience even if the
  // imported records left the structured team field empty.
  const groups = title => name(title).match(/\b(?:[fpu]\s?\d{1,2}|u\d{2})\b/gu) || [];
  const left = groups(a.title), right = groups(b.title);
  return left.length && right.length && !left.some(team => right.includes(team));
}
export function noticeEndTimes(row) {
  if (!row.differentEnds) return '';
  const times = row.meetingNotices.map(n => n.end.slice(11,16)).sort();
  return 'Notices list two end times: ' + times.join(' / ');
}
function compatiblePlace(a,b) {
  if (!a || !b || same(a,b)) return true;
  const teams = /^(?:microsoft )?teams(?: online| mote| meeting)?$/u;
  return teams.test(name(a)) && teams.test(name(b));
}
function differentBriefingLanguages(a,b) {
  return /\b(?:utbildningsmot|foraldramot)/u.test(name(a.title)) !== /\b(?:utbildningsmot|foraldramot)/u.test(name(b.title));
}
function sharedBriefingTopic(s,a,b) {
  const club = (s.clubs || []).find(c => c.id === (a.club || b.club) || (mentionsClub(a.title,c) && mentionsClub(b.title,c)));
  const generic = new Set(name([club?.id,club?.name,club?.short,'for the club parents parent volunteers volunteer training meeting briefing online digital inför utbildningsmotet utbildningsmote foraldrar foraldramote foraldramotet for infor online teams'].join(' ')).split(' '));
  const topic = r => name(r.title).split(' ').filter(word => word.length > 2 && !generic.has(word) && !/^\d{4}$/.test(word));
  const left = topic(a), right = topic(b);
  return !left.length || !right.length || left.some(word => right.includes(word));
}
