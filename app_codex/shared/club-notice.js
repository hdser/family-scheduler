import { normalizeName } from './club-symbols.js';
import { parseImageNotice } from './image-notice.js';
import { schoolAudience } from './school-audience.js';

const sports = [
  /\b(?:basketball|basketboll|basket)\b/, /\b(?:handball|handboll)\b/,
  /\b(?:volleyball|volleyboll|volley)\b/, /\b(?:football|fotboll|soccer)\b/,
  /\b(?:swimming|swim|simning|simkurs)\b/, /\b(?:ice hockey|ishockey|hockey)\b/,
];
const sportOf = value => sports.find(sport => sport.test(normalizeName(value)));
function unique(clubs) { return clubs.length === 1 ? clubs[0].id : ''; }

const keyOf = value => normalizeName(value).replace(/\b([a-z]{1,6}) (\d+)\b/g,'$1$2');
const forwardMarker = /^(?:[-_ ]*(?:forwarded message|original message|vidarebefordrat meddelande|ursprungligt meddelande)[-_ ]*|begin forwarded message:)$/im;

export function noticeSender(text = '', outer = '') {
  function fromHeader(header) {
    for (const raw of header.slice(0,3500).trimStart().split(/\r?\n/)) {
      const line = raw.replace(/^\s*>\s?/, '').trim();
      const from = /^(?:from|från):\s*(.+)$/iu.exec(line);
      if (from) return from[1].slice(0,300);
      if (!/^(?:subject|ämne|to|till|cc|date|datum|skickat|sent|reply-to):/iu.test(line)) break;
    }
    return '';
  }
  if (outer && /^(?:subject|ämne):\s*(?:re|sv):/imu.test(text)) return outer;
  const split = forwardMarker.exec(text);
  return (split && fromHeader(text.slice(split.index + split[0].length))) || outer || fromHeader(text);
}

export function senderLabel(sender) {
  // Extract the display name for club identification. A mail platform can deliver
  // for many clubs using the same address.
  return sender.replace(/<[^>]*>|[^\s<>]+@[^\s<>]+/g,'').trim().replace(/^["']|["']$/g,'').trim();
}

function senderClubCode(sender) {
  const match = senderLabel(sender).match(/(?:^|\s)([A-Za-z]{2,5})\s?(\d{1,3})(?=\s|$|[-–—])/u);
  return match && !/^(?:team|boys|girls|age|fu|pu)$/i.test(match[1]) ? match[1] + match[2] : '';
}

function clubAliases(c) {
  return [c.name,c.short,c.team,c.logoName,c.id].map(keyOf).filter(key => key.length >= 2 &&
    !['team','club','other','school','sports','work'].includes(key) && !sports.some(s => s.test(key) && !key.includes(' ')));
}
function namedClubs(clubs,label) {
  const words = ' ' + keyOf(label) + ' ';
  return clubs.filter(c => clubAliases(c).some(alias => words.includes(' ' + alias + ' ')));
}

export function mentionedClubs(clubs, text, sender) {
  const mentioned = namedClubs(clubs || [], senderLabel(noticeSender(text,sender)) + ' ' + text);
  return mentioned.filter(club => club.personIds?.length || club.kids?.length).slice(0,8);
}

// Only use the household's own clubs. An opponent, quoted thread or a child's
// membership alone does not establish which club issued this notice.
export function noticeClub(fields, clubs = [], message = '', outer = '', publicTeam = '', issuingClub = '') {
  if (!clubs.length) return '';
  const subject = message.match(/^(?:subject|ämne):\s*([^\r\n]*)/imu)?.[1] || '';
  const heading = [subject,fields.title || fields.label,fields.team].filter(t => typeof t === 'string')
    .map(t => t.split(/\s+(?:vs\.?|versus|mot|against)\s+/iu)[0]).join(' ');
  const sender = noticeSender(message,outer);
  const mailbox = sender.match(/[a-z0-9._%+-]+@[a-z0-9.-]+/iu)?.[0]?.toLowerCase();
  const code = senderClubCode(sender);
  if (code) {
    const exact = namedClubs(clubs,code);
    return unique(exact.length ? exact : namedClubs(clubs,publicTeam));
  }
  const labels = namedClubs(clubs,senderLabel(sender));
  if (labels.length) return unique(labels);
  if (publicTeam) return unique(namedClubs(clubs,publicTeam));
  const byContact = mailbox && clubs.filter(c => String(c.contact || '').trim().toLowerCase() === mailbox);
  if (byContact?.length) return unique(byContact);
  const byModel = issuingClub && namedClubs(clubs,issuingClub);
  if (byModel?.length) return unique(byModel);
  if (issuingClub) return '';
  const sport = sportOf(fields.title || fields.label) || sportOf(subject);
  const people = fields.personIds || [];
  const members = c => c.personIds?.length ? c.personIds : c.kids || [];
  const eligible = clubs.filter(c => (!sport || !sportOf(c.sport) || sportOf(c.sport) === sport) &&
    (!people.length || !members(c).length || people.every(p => members(c).includes(p))));
  const named = namedClubs(eligible,heading);
  if (named.length) return unique(named);
  if (!sport || !people.length) return '';
  return unique(eligible.filter(c => sportOf(c.sport) === sport && people.every(p => members(c).includes(p))));
}

export function assignNoticeClubs(rows, clubs, text, sender = '', publicTeam = '') {
  const events = rows.filter(r => ['events','routine'].includes(r.collection));
  const originalSender = noticeSender(text,sender);
  for (const row of events) {
    const club = noticeClub(row.fields,clubs,events.length === 1 ? text : '',originalSender,publicTeam,row.issuingClub);
    if (club) row.fields.club = club;
    else if (row.collection === 'events' && !row.fields.team) {
      const team = publicTeam || senderClubCode(originalSender) || row.issuingClub;
      if (team && team.length <= 120 && !/[@<>/]/.test(team)) row.fields.team = team;
    }
  }
  for (const row of rows.filter(r => r.collection === 'todos')) {
    const parent = rows[row.eventIndex] || events.find(e => row.relatedTitle && e.fields.title === row.relatedTitle);
    if (parent?.fields.club) row.fields.club = parent.fields.club;
  }
  return rows;
}

export function parseClubNotice(text, context) {
  const rows = parseImageNotice(text,context);
  const audience = schoolAudience(text,context.people,context.clubs);
  if (audience) for (const row of rows) {
    if (row.fields.kind !== 'school' || row.fields.personIds?.length) continue;
    if (audience.personIds.length) row.fields.personIds = [...audience.personIds];
    else row.needsReview.push('Choose the child for the classes named in this notice.');
  }
  return assignNoticeClubs(rows,context.clubs,text,context.sender,context.publicTeam);
}
